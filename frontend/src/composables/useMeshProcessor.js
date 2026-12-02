import { computed, markRaw, readonly, ref, shallowRef } from 'vue'
import * as THREE from 'three'
import { STLLoader } from 'three/addons/loaders/STLLoader.js'
import {
  applyConnectorsFromManifest,
  applyScale,
  computeConnectorPositions,
  computeProblemEdges,
  exportPackage,
  isWatertightAuthoritative,
  prepareExportChunks,
  repairMeshGeometryRobust,
  splitMeshManifold,
  splitMeshByPlane,
  orderPartsByConnectivity,
  validateConnectorPosition,
  validateManifold,
  yieldToMain,
} from '../mesh/meshProcessor'
import { allocatePreviewBudget, createPreviewGeometry, getGeometryFaceCount } from '../mesh/previewGeometry'
import { renderPartThumbnail, disposeThumbnailRenderer } from '../mesh/thumbnailRenderer'
import { runVoxelRepairInWorker } from '../mesh/voxelRepairWorkerClient'
import { importMeshFiles } from '../mesh/meshImport'
import { runBoundaryAnalysis } from '../mesh/boundaryAnalysisClient'
import { splitMeshAtBoundary } from '../mesh/boundarySplit'
import { sizeAlignmentPlug } from '../mesh/alignmentSizing'

import { PART_COLORS as COLORS } from '../mesh/partColors'

export function useMeshProcessor(options = {}) {
  const previewTargetFaces = Math.max(12, Number(options.previewTargetFaces || 1_000_000))
  const meshInfo = ref(null)
  const sourceGeometry = shallowRef(null)
  const meshGeometry = shallowRef(null)
  const previewMeshGeometry = shallowRef(null)
  const previewInfo = shallowRef(null)
  const splitChunks = shallowRef([])
  const cleanSplitChunks = shallowRef([])
  const undoCut = shallowRef(null)
  const canUndoCut = computed(() => !!undoCut.value)
  const chunks = shallowRef([])
  const previewChunks = shallowRef([])
  const connectorPositions = ref([])
  const normalizedMesh = shallowRef(null)
  const boundaryCandidates = shallowRef([])
  const selectedBoundaryId = ref(null)
  const boundaryMode = ref('build-volume')
  const resolvedAlignment = ref(null)
  const reapplyingConnectors = ref(false)
  let lastConnectorConfig = null
  let activeConnectorRebuild = null
  const loading = ref(false)
  const progressLabel = ref('')
  const progressLabels = ref({
    loading: 'Loading file…',
    checking: 'Checking mesh…',
    repairing: 'Repairing mesh…',
    splitting: 'Splitting mesh…',
    processing: 'Processing chunks…',
    analyzing: 'Analyzing connectors…',
    adding: 'Adding connectors…',
    updating: 'Updating connectors…',
  })
  const error = ref(null)
  const problemEdges = ref([])
  const repairPreview = ref(null)
  let pendingOriginalGeometry = null

  // Opt-in, last-resort voxel repair (see meshProcessor.attemptVoxelRepair):
  // only offered after the fast repair paths fail, and only run on explicit
  // user action — it can take from several seconds to a few minutes on a
  // badly non-manifold mesh. Runs in a Web Worker so the UI stays responsive
  // and progress can update live.
  const canAttemptVoxelRepair = ref(false)
  const voxelRepairRunning = ref(false)
  const voxelRepairProgress = ref(0)
  let voxelRepairSourceGeometry = null
  let voxelRepairSourceFilename = null
  let voxelRepairAbortController = null

  function setProgressLabels(labels) {
    Object.assign(progressLabels.value, { ...progressLabels.value, ...labels })
  }
  const scaleFactor = ref(1)
  let originalVolume = 0
  // Default to the Bambu Lab X1C printable envelope (256x256x250, the
  // Bambu-Studio default Z). BuildVolumeConfig auto-selects the matching preset.
  const buildVolume = ref([256, 256, 250])

  function setMeshState(geometry, filename, options = {}) {
    const info = validateManifold(geometry)
    geometry.computeBoundingBox()
    const box = geometry.boundingBox
    originalVolume = info.volume

    // The cheap validateManifold heuristic can false-flag a genuinely closed
    // mesh as non-watertight (it over-counts edges on dense meshes). When the
    // caller has an authoritative answer from the manifold kernel, it wins.
    const watertight = typeof options.watertight === 'boolean' ? options.watertight : info.watertight

    meshInfo.value = {
      filename,
      verts: info.vertCount,
      faces: info.faceCount,
      is_watertight: watertight,
      was_repaired: Boolean(options.wasRepaired),
      volume: info.volume,
      bounds: {
        min: { x: box.min.x, y: box.min.y, z: box.min.z },
        max: { x: box.max.x, y: box.max.y, z: box.max.z },
      },
    }
    undoCut.value = null
    reapplyingConnectors.value = false
    meshGeometry.value = markRaw(geometry)
    setPreviewMeshGeometry(geometry)
    splitChunks.value = []
    cleanSplitChunks.value = []
    connectorPositions.value = []
    resolvedAlignment.value = null
    lastConnectorConfig = null
    chunks.value = []
    disposePreviewChunks()
    previewChunks.value = []
    generateMeshThumbnail()
    return meshInfo.value
  }

  // A small rendered preview of the whole (pre-split) mesh, shown next to the
  // filename in the Mesh File panel. Rendered off the decimated preview geometry
  // and deferred so it never blocks the upload returning. Dropped if the mesh is
  // replaced before it finishes.
  function generateMeshThumbnail() {
    if (typeof window === 'undefined') return
    const targetInfo = meshInfo.value
    const geometry = previewMeshGeometry.value || meshGeometry.value
    if (!geometry) return
    setTimeout(() => {
      if (meshInfo.value !== targetInfo) return
      const thumbnail = renderPartThumbnail(geometry, 0x9fb8d6)
      if (thumbnail && meshInfo.value === targetInfo) {
        meshInfo.value = { ...meshInfo.value, thumbnail }
      }
    }, 0)
  }
  async function loadStl(file) {
    loading.value = true
    progressLabel.value = progressLabels.value.loading
    repairPreview.value = null
    pendingOriginalGeometry = null
    error.value = null
    problemEdges.value = []
    canAttemptVoxelRepair.value = false
    voxelRepairSourceGeometry = null
    voxelRepairSourceFilename = null
    try {
      const buffer = await file.arrayBuffer()
      progressLabel.value = progressLabels.value.checking
      await yieldToMain()
      // Quick content check before handing to STLLoader — avoids cryptic
      // RangeErrors when a non-STL file slips past the extension-only gate.
      const headerBytes = new Uint8Array(buffer, 0, Math.min(80, buffer.byteLength))
      const headerStr = Array.from(headerBytes, (b) => String.fromCodePoint(b)).join('').trim().toLowerCase()
      const looksLikeStl = headerStr.startsWith('solid') || buffer.byteLength >= 84
      if (!looksLikeStl) {
        throw new Error('This file does not appear to be a valid STL file. Only binary and ASCII STL files are supported.')
      }
      const loader = new STLLoader()
      const geometry = normalizeForPreview(loader.parse(buffer))
      geometry.computeBoundingBox()
      geometry.computeVertexNormals()
      await yieldToMain()
      let workingGeometry = geometry
      let wasRepaired = false
      const initialInfo = validateManifold(workingGeometry)

      progressLabel.value = progressLabels.value.repairing
      await yieldToMain()
      const repaired = await repairMeshGeometryRobust(workingGeometry)
      progressLabel.value = progressLabels.value.checking

      let watertight
      if (repaired == null) {
        watertight = initialInfo.watertight
        if (repaired === null) {
          problemEdges.value = computeProblemEdges(geometry)
          error.value = 'Mesh is non-manifold and could not be repaired automatically. Try repairing larger holes in your CAD or slicer before export.'
          // The fast paths gave up, but the slower opt-in voxel remesh (see
          // runAdvancedRepair) can still fix this — offer it instead of a
          // dead end. Keep the ORIGINAL (un-normalized-for-preview) geometry
          // reference so a successful advanced repair lines up with the same
          // before/after preview flow a fast repair would have produced.
          canAttemptVoxelRepair.value = true
          voxelRepairSourceGeometry = geometry
          voxelRepairSourceFilename = file.name
        }
      } else if (repaired !== workingGeometry) {
        const repairedInfo = validateManifold(repaired)
        await yieldToMain()
        pendingOriginalGeometry = geometry
        repairPreview.value = {
          beforeUrl: renderPartThumbnail(geometry),
          afterUrl: renderPartThumbnail(repaired),
          beforeGeometry: markRaw(geometry.clone()),
          afterGeometry: markRaw(repaired.clone()),
          beforeStats: { faces: initialInfo.faceCount, verts: initialInfo.vertCount },
          afterStats: { faces: repairedInfo.faceCount, verts: repairedInfo.vertCount },
          filename: file.name,
        }
        workingGeometry = repaired
        wasRepaired = true
        watertight = true
      } else {
        watertight = true
      }

      sourceGeometry.value = markRaw(workingGeometry)
      scaleFactor.value = 1
      await yieldToMain()
      return setMeshState(workingGeometry.clone(), file.name, { wasRepaired, watertight })
    } catch (e) {
      error.value = e.message
      throw e
    } finally {
      loading.value = false
    }
  }

  async function loadMesh(files) {
    const selected = Array.from(files || [])
    if (selected.length === 1 && selected[0].name.toLowerCase().endsWith('.stl')) {
      await loadStl(selected[0])
      normalizedMesh.value = { geometry: meshGeometry.value, triangleRegions: new Uint32Array(Math.floor(meshGeometry.value.attributes.position.count / 3)), regionColors: new Map(), hasColor: false, format: 'stl', warnings: [] }
      boundaryCandidates.value = []
      selectedBoundaryId.value = null
      return meshInfo.value
    }
    loading.value = true
    progressLabel.value = progressLabels.value.loading
    repairPreview.value = null
    pendingOriginalGeometry = null
    error.value = null
    problemEdges.value = []
    canAttemptVoxelRepair.value = false
    voxelRepairSourceGeometry = null
    voxelRepairSourceFilename = null
    try {
      const imported = await importMeshFiles(selected)
      const primaryFile = selected.find((file) => /\.(stl|3mf|obj)$/i.test(file.name))
      let geometry = normalizeForPreview(imported.geometry)
      progressLabel.value = progressLabels.value.checking
      const watertight = await (async () => {
        const info = validateManifold(geometry)
        if (info.watertight || await isWatertightAuthoritative(geometry)) return true
        const repaired = await repairMeshGeometryRobust(geometry)
        if (!repaired) {
          problemEdges.value = computeProblemEdges(geometry)
          error.value = 'Mesh is non-manifold and could not be repaired automatically. Try advanced repair, or repair larger holes in your CAD or slicer before export.'
          canAttemptVoxelRepair.value = true
          voxelRepairSourceGeometry = geometry
          voxelRepairSourceFilename = primaryFile?.name || 'model'
          return false
        }
        if (repaired !== geometry) {
          geometry.dispose()
          geometry = repaired
          imported.hasColor = false
          imported.triangleRegions = new Uint32Array(Math.floor(geometry.attributes.position.count / 3))
          imported.regionColors = new Map()
          imported.warnings.push('Color-boundary splitting was disabled because mesh repair changed triangle topology.')
        }
        return true
      })()
      sourceGeometry.value = markRaw(geometry)
      normalizedMesh.value = markRaw({ ...imported, geometry })
      const info = setMeshState(geometry, primaryFile?.name || 'model', { watertight })
      meshInfo.value = { ...info, format: imported.format, hasColor: imported.hasColor, importWarnings: imported.warnings }
      boundaryCandidates.value = []
      selectedBoundaryId.value = null
      return meshInfo.value
    } catch (e) {
      error.value = e.message
      throw e
    } finally {
      loading.value = false
    }
  }

  async function analyzeSplitBoundaries(mode, options = {}) {
    if (!meshGeometry.value) return []
    if (mode === 'color' && !normalizedMesh.value?.hasColor) throw new Error('This mesh has no reliable color or material boundaries.')
    loading.value = true
    progressLabel.value = 'Analyzing local boundaries…'
    error.value = null
    try {
      boundaryMode.value = mode
      const geometry = applyScale(meshGeometry.value, scaleFactor.value)
      const candidates = await runBoundaryAnalysis({
        geometry,
        triangleRegions: normalizedMesh.value?.triangleRegions,
        regionColors: normalizedMesh.value?.regionColors,
      }, { mode, sharpAngleDeg: options.sharpAngleDeg ?? 45, maxCandidates: options.maxCandidates ?? 12 })
      boundaryCandidates.value = candidates
      selectedBoundaryId.value = candidates[0]?.id || null
      return candidates
    } catch (e) {
      error.value = e.message
      throw e
    } finally {
      loading.value = false
    }
  }

  function selectBoundary(id) {
    selectedBoundaryId.value = boundaryCandidates.value.some((candidate) => candidate.id === id) ? id : null
  }

  function autoAlignmentConfig(rawChunks, config) {
    if (!config?.autoSize) return config
    const boxes = rawChunks.map((chunk) => {
      chunk.geometry.computeBoundingBox()
      return chunk.geometry.boundingBox
    })
    const overlap = boxes.length >= 2 ? boxes[0].clone().intersect(boxes[1]) : null
    const overlapSize = overlap?.getSize(new THREE.Vector3()) || new THREE.Vector3()
    const spans = [overlapSize.x, overlapSize.y, overlapSize.z].filter((value) => value > 1e-4).sort((a, b) => b - a)
    const faceAreaMm2 = spans.length >= 2 ? spans[0] * spans[1] : 0
    const localThicknessMm = Math.min(...boxes.map((box) => box.getSize(new THREE.Vector3()).toArray()).flat().filter((value) => value > 1e-4))
    const resolved = sizeAlignmentPlug({
      partVolumesMm3: rawChunks.map((chunk) => chunk.volume),
      faceAreaMm2,
      localThicknessMm,
      clearance: config.clearance,
      requestedCount: config.perFace,
    })
    if (!resolved.viable) throw new Error('No safe square-taper alignment pocket fits this split boundary.')
    return {
      ...config,
      type: 'Square Taper',
      keyWidth: resolved.widthMm,
      keyHeight: resolved.thicknessMm,
      depth: resolved.depthMm,
      perFace: resolved.count,
      resolvedAlignment: resolved,
    }
  }

  async function splitSelectedBoundary(config = {}) {
    const candidate = boundaryCandidates.value.find((item) => item.id === selectedBoundaryId.value)
    if (!candidate) throw new Error('Select a boundary before splitting.')
    return performConfiguredSplit(geometry => splitMeshAtBoundary(geometry, candidate), config, true)
  }

  function acceptRepair() {
    pendingOriginalGeometry = null
    repairPreview.value = null
  }

  function rejectRepair() {
    if (pendingOriginalGeometry) {
      const prevInfo = meshInfo.value
      sourceGeometry.value = markRaw(pendingOriginalGeometry)
      scaleFactor.value = 1
      setMeshState(pendingOriginalGeometry.clone(), prevInfo?.filename || 'mesh', { wasRepaired: false })
      pendingOriginalGeometry = null
    }
    repairPreview.value = null
  }

  // The opt-in last resort after the fast repair paths in loadStl gave up
  // (see canAttemptVoxelRepair). Runs in a Web Worker — can take from several
  // seconds to a few minutes on a badly non-manifold mesh — and reports live
  // progress via voxelRepairProgress. On success it hands off to the SAME
  // before/after acknowledge flow (repairPreview/acceptRepair/rejectRepair) a
  // fast repair would have produced, so the rest of the app doesn't need to
  // know which path the repair took.
  async function runAdvancedRepair() {
    if (!voxelRepairSourceGeometry || voxelRepairRunning.value) return
    const original = voxelRepairSourceGeometry
    const filename = voxelRepairSourceFilename || meshInfo.value?.filename || 'mesh'
    const initialInfo = validateManifold(original)

    voxelRepairRunning.value = true
    voxelRepairProgress.value = 0
    loading.value = true
    progressLabel.value = progressLabels.value.advancedRepairing
    error.value = null
    voxelRepairAbortController = new AbortController()
    try {
      const result = await runVoxelRepairInWorker(original, {
        onProgress: (p) => { voxelRepairProgress.value = p },
        signal: voxelRepairAbortController.signal,
      })
      if (!result) {
        problemEdges.value = computeProblemEdges(original)
        error.value = 'Advanced repair could not fix this mesh either. Try repairing it in your CAD or slicer before export.'
        canAttemptVoxelRepair.value = false
        return
      }

      const repairedInfo = validateManifold(result)
      pendingOriginalGeometry = original
      repairPreview.value = {
        beforeUrl: renderPartThumbnail(original),
        afterUrl: renderPartThumbnail(result),
        beforeGeometry: markRaw(original.clone()),
        afterGeometry: markRaw(result.clone()),
        beforeStats: { faces: initialInfo.faceCount, verts: initialInfo.vertCount },
        afterStats: { faces: repairedInfo.faceCount, verts: repairedInfo.vertCount },
        filename,
      }
      problemEdges.value = []
      canAttemptVoxelRepair.value = false
      voxelRepairSourceGeometry = null
      sourceGeometry.value = markRaw(result)
      scaleFactor.value = 1
      setMeshState(result.clone(), filename, { wasRepaired: true, watertight: true })
    } catch (e) {
      if (e?.name !== 'AbortError') {
        error.value = e.message
      }
    } finally {
      voxelRepairRunning.value = false
      voxelRepairAbortController = null
      loading.value = false
    }
  }

  function cancelAdvancedRepair() {
    voxelRepairAbortController?.abort()
  }

  function normalizeForPreview(geometry) {
    const normalized = geometry.clone()
    normalized.computeBoundingBox()
    const box = normalized.boundingBox
    const center = new THREE.Vector3()
    box.getCenter(center)
    const min = box.min

    const offset = new THREE.Vector3(-center.x, -center.y, -min.z)
    normalized.translate(offset.x, offset.y, offset.z)

    normalized.computeBoundingBox()
    return normalized
  }

  function updateMeshInfoArithmetic(scale) {
    if (!sourceGeometry.value || !meshInfo.value) return
    const geo = sourceGeometry.value
    if (!geo.boundingBox) geo.computeBoundingBox()
    const box = geo.boundingBox
    const s = Number(scale)
    meshInfo.value = {
      ...meshInfo.value,
      bounds: {
        min: { x: box.min.x * s, y: box.min.y * s, z: box.min.z * s },
        max: { x: box.max.x * s, y: box.max.y * s, z: box.max.z * s },
      },
      volume: originalVolume * s * s * s,
    }
  }

  function setScaleFactor(value) {
    if (!sourceGeometry.value || !meshInfo.value) return
    loading.value = true
    error.value = null
    try {
      scaleFactor.value = Number(value)
      updateMeshInfoArithmetic(Number(value))
      undoCut.value = null
      reapplyingConnectors.value = false
      splitChunks.value = []
      cleanSplitChunks.value = []
      connectorPositions.value = []
      resolvedAlignment.value = null
      lastConnectorConfig = null
      chunks.value = []
      disposePreviewChunks()
      previewChunks.value = []
    } catch (e) {
      error.value = e.message
      throw e
    } finally {
      loading.value = false
    }
  }

  function split(bv, divisions, config) {
    return performConfiguredSplit(geometry => splitMeshManifold(new THREE.Mesh(geometry), bv, divisions), config)
  }

  // Publish one complete assembly. A failed connector fit or boolean must
  // leave the previous parts, receipt identity, preview, and undo available.
  async function performConfiguredSplit(makeParts, config, autoSize = false) {
    loading.value = true
    progressLabel.value = progressLabels.value.splitting
    error.value = null
    const source = meshGeometry.value
    const scale = scaleFactor.value
    const previous = splitChunks.value
    let scaled
    try {
      scaled = applyScale(source, scale)
      const parts = await makeParts(scaled)
      const base = parts.map((part, i) => ({ ...part, geometry: markRaw(part.geometry), color: COLORS[i % COLORS.length] }))
      const settings = autoSize ? autoAlignmentConfig(base, config) : config
      const withConnectors = settings?.type && settings.type !== 'None'
      const { updated, manifest } = withConnectors ? await buildConnectorResult(base, settings) : { updated: base, manifest: [] }
      if (previous !== splitChunks.value || source !== meshGeometry.value || scale !== scaleFactor.value) return false
      progressLabel.value = progressLabels.value.processing
      const finished = decorateChunks(updated)
      setPreviewChunks(finished)
      splitChunks.value = base
      cleanSplitChunks.value = base
      connectorPositions.value = manifest
      resolvedAlignment.value = settings?.resolvedAlignment ?? null
      lastConnectorConfig = withConnectors ? settings : null
      chunks.value = finished
      undoCut.value = null
      generateThumbnails()
      return finished
    } catch (e) {
      error.value = e.message
      if (e.boundaryData) problemEdges.value = e.boundaryData
      throw e
    } finally {
      scaled?.dispose()
      loading.value = false
    }
  }

  async function cutWithPlane(plane, targetIndex, editorState) {
    loading.value = true
    progressLabel.value = progressLabels.value.splitting
    error.value = null
    const source = meshGeometry.value
    const scale = scaleFactor.value
    const previousSplit = splitChunks.value
    let scaledSource
    try {
      const previous = targetIndex === null ? [] : chunks.value
      const target = previous.find(chunk => chunk.index === targetIndex)
      if (targetIndex !== null && (!target || target.isKey)) throw new Error('Select a model part to cut.')
      if (!target) scaledSource = applyScale(source, scale)
      await yieldToMain()
      const pieces = await splitMeshByPlane(target?.geometry || scaledSource, plane)
      if (source !== meshGeometry.value || scale !== scaleFactor.value || previousSplit !== splitChunks.value) {
        pieces.forEach(piece => piece.geometry.dispose())
        return false
      }
      const next = [...previous]
      for (const [i, piece] of pieces.entries()) {
        const index = target && i === 0 ? target.index : next.length
        next[index] = { ...piece, geometry: markRaw(piece.geometry), index, label: `P${String(index + 1).padStart(2, '0')}`, color: COLORS[index % COLORS.length] }
      }
      // Retain references, not copies of geometry. One undo keeps only the
      // replaced body (or old assembly for a source restart) alive.
      undoCut.value = {
        split: previousSplit, clean: cleanSplitChunks.value, final: chunks.value,
        connectors: connectorPositions.value, config: lastConnectorConfig, alignment: resolvedAlignment.value, editorState,
      }
      splitChunks.value = orderPartsByConnectivity(next)
      cleanSplitChunks.value = splitChunks.value
      connectorPositions.value = []
      lastConnectorConfig = null
      resolvedAlignment.value = null
      chunks.value = decorateChunks(splitChunks.value)
      setPreviewChunks(chunks.value)
      generateThumbnails()
      return true
    } finally {
      scaledSource?.dispose()
      loading.value = false
    }
  }

  function undoPlaneCut() {
    const saved = undoCut.value
    if (!saved || loading.value || reapplyingConnectors.value) return null
    undoCut.value = null
    splitChunks.value = saved.split
    cleanSplitChunks.value = saved.clean
    chunks.value = saved.final
    connectorPositions.value = saved.connectors
    lastConnectorConfig = saved.config
    resolvedAlignment.value = saved.alignment
    setPreviewChunks(chunks.value)
    if (chunks.value.length) generateThumbnails()
    return saved.editorState
  }

  async function buildConnectorResult(base, config) {
    progressLabel.value = progressLabels.value.analyzing
    const manifest = await computeConnectorPositions(base, config)
    progressLabel.value = progressLabels.value.adding
    const updated = await applyConnectorsFromManifest(base, manifest)
    return { manifest, updated }
  }

  async function applyConnectors(config) {
    loading.value = true
    progressLabel.value = progressLabels.value.analyzing
    error.value = null
    try {
      const base = splitChunks.value.length > 0 ? splitChunks.value : chunks.value
      const { manifest, updated } = await buildConnectorResult(base, config)
      connectorPositions.value = manifest
      lastConnectorConfig = config
      chunks.value = decorateChunks(updated)
      setPreviewChunks(chunks.value)
      generateThumbnails()
    } catch (e) {
      error.value = e.message
      throw e
    } finally {
      loading.value = false
    }
  }

  async function updateConnectorPosition(id, newPosition) {
    if (loading.value || reapplyingConnectors.value) return
    const manifest = connectorPositions.value
    const entry = manifest.find(e => e.id === id)
    if (!entry) return
    const source = meshGeometry.value
    const scale = scaleFactor.value
    const splitState = splitChunks.value
    const base = cleanSplitChunks.value.length ? cleanSplitChunks.value : splitState
    const valid = validateConnectorPosition(base.length ? base : chunks.value, entry, newPosition)
    if (!valid.valid) return
    const moved = { ...entry, position: { x: newPosition.x, y: newPosition.y, z: newPosition.z }, safeDepth: valid.safeDepth }
    const updatedManifest = manifest.map(item => item === entry ? moved : item)
    const stillCurrent = () => meshGeometry.value === source && scaleFactor.value === scale
      && splitChunks.value === splitState && connectorPositions.value === manifest

    activeConnectorRebuild = manifest
    reapplyingConnectors.value = true
    progressLabel.value = progressLabels.value.updating
    try {
      const updated = await applyConnectorsFromManifest(base, updatedManifest)
      if (!stillCurrent()) {
        const originals = new Set(base.map(chunk => chunk.geometry))
        updated.forEach(chunk => { if (!originals.has(chunk.geometry)) chunk.geometry.dispose() })
        return
      }
      connectorPositions.value = updatedManifest
      chunks.value = decorateChunks(updated)
      setPreviewChunks(chunks.value)
      generateThumbnails()
    } catch (e) {
      if (!stillCurrent()) return
      error.value = e.message
      throw e
    } finally {
      if (activeConnectorRebuild === manifest) {
        activeConnectorRebuild = null
        reapplyingConnectors.value = false
      }
    }
  }

  // Repair + validate the parts up front, before any credit is charged, so a
  // customer is never billed for an export that cannot be produced. Returns the
  // exportable parts and any that had to be isolated. Throws only when nothing
  // is exportable (caller must charge nothing in that case).
  async function prepareExport() {
    loading.value = true
    error.value = null
    try {
      return await prepareExportChunks(chunks.value)
    } catch (e) {
      error.value = e.message
      throw e
    } finally {
      loading.value = false
    }
  }

  async function buildExportPackage(options = {}) {
    loading.value = true
    error.value = null
    try {
      const blob = await exportPackage(chunks.value, buildVolume.value, {
        appUrl: import.meta.env.VITE_MESH_SPLITTER_PUBLIC_URL || 'https://shop.maliev.com/tools/mesh-splitter',
        sourceGeometry: meshGeometry.value,
        sourceFilename: meshInfo.value?.filename,
        locale: options.locale,
        exportAuthorization: options.authorization,
        preparedExportable: options.preparedExportable,
        preparedFailed: options.preparedFailed,
      })
      const filename = meshInfo.value?.filename
        ? meshInfo.value.filename.replace(/\.stl$/i, '')
        : 'mesh-split'
      return { blob, filename: `${filename}-mesh-splitter-package.zip` }
    } catch (e) {
      error.value = e.message
      throw e
    } finally {
      loading.value = false
    }
  }

  function saveBlob(blob, filename) {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  async function downloadExportPackage() {
    const { blob, filename } = await buildExportPackage()
    saveBlob(blob, filename)
  }

  // Dismiss the non-manifold error overlay without unloading the mesh. The
  // refs are exposed read-only, so consumers can't clear them directly — they
  // call this instead.
  function clearProblemEdges() {
    problemEdges.value = []
    canAttemptVoxelRepair.value = false
    voxelRepairSourceGeometry = null
    // When the loaded mesh itself is non-watertight (repair failed at load time),
    // keep the error so the user knows why the split button stays disabled.
    // Split-time errors on watertight meshes get cleared normally.
    if (meshInfo.value?.is_watertight !== false) {
      error.value = null
    }
  }

  function clearMesh() {
    undoCut.value = null
    voxelRepairAbortController?.abort()
    voxelRepairAbortController = null
    voxelRepairRunning.value = false
    voxelRepairProgress.value = 0
    canAttemptVoxelRepair.value = false
    voxelRepairSourceGeometry = null
    voxelRepairSourceFilename = null
    meshInfo.value = null
    sourceGeometry.value = null
    meshGeometry.value = null
    disposeGeometry(previewMeshGeometry.value)
    previewMeshGeometry.value = null
    setPreviewChunks([])
    previewInfo.value = null
    splitChunks.value = []
    cleanSplitChunks.value = []
    chunks.value = []
    connectorPositions.value = []
    normalizedMesh.value = null
    boundaryCandidates.value = []
    selectedBoundaryId.value = null
    boundaryMode.value = 'build-volume'
    resolvedAlignment.value = null
    problemEdges.value = []
    reapplyingConnectors.value = false
    lastConnectorConfig = null
    loading.value = false
    error.value = null
    progressLabel.value = ''
    scaleFactor.value = 1
    originalVolume = 0
    disposeThumbnailRenderer()
  }

  return {
    meshInfo: readonly(meshInfo),
    meshGeometry: readonly(meshGeometry),
    previewMeshGeometry: readonly(previewMeshGeometry),
    previewInfo: readonly(previewInfo),
    chunks: readonly(chunks),
    previewChunks: readonly(previewChunks),
    connectorPositions: readonly(connectorPositions),
    normalizedMesh: readonly(normalizedMesh),
    boundaryCandidates: readonly(boundaryCandidates),
    selectedBoundaryId: readonly(selectedBoundaryId),
    boundaryMode: readonly(boundaryMode),
    resolvedAlignment: readonly(resolvedAlignment),
    problemEdges: readonly(problemEdges),
    reapplyingConnectors: readonly(reapplyingConnectors),
    loading: readonly(loading),
    progressLabel: readonly(progressLabel),
    setProgressLabels,
    repairPreview: readonly(repairPreview),
    acceptRepair,
    rejectRepair,
    canAttemptVoxelRepair: readonly(canAttemptVoxelRepair),
    voxelRepairRunning: readonly(voxelRepairRunning),
    voxelRepairProgress: readonly(voxelRepairProgress),
    runAdvancedRepair,
    cancelAdvancedRepair,
    error: readonly(error),
    scaleFactor: readonly(scaleFactor),
    buildVolume,
    loadStl,
    loadMesh,
    analyzeSplitBoundaries,
    selectBoundary,
    splitSelectedBoundary,
    cutWithPlane,
    canUndoCut,
    undoPlaneCut,
    setScaleFactor,
    split,
    applyConnectors,
    updateConnectorPosition,
    prepareExport,
    buildExportPackage,
    saveBlob,
    downloadExportPackage,
    downloadStl: downloadExportPackage,
    downloadPdf: downloadExportPackage,
    clearProblemEdges,
    clearMesh,
  }

  // Attach the per-part facts the parts list shows (faces + bounding box), so
  // the UI never recomputes geometry stats on every render.
  function decorateChunks(list) {
    return list.map((chunk, i) => {
      const geometry = markRaw(chunk.geometry)
      return {
        ...chunk,
        geometry,
        color: COLORS[i % COLORS.length],
        faces: getGeometryFaceCount(geometry),
        dims: chunkDims(geometry),
      }
    })
  }

  function chunkDims(geometry) {
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    const size = new THREE.Vector3()
    geometry.boundingBox.getSize(size)
    return { x: size.x, y: size.y, z: size.z }
  }

  // Thumbnails render after the list is already on screen (deferred), and the
  // guard drops a stale pass if the chunks were replaced (e.g. connectors
  // applied) before it ran.
  function generateThumbnails() {
    if (typeof window === 'undefined') return
    const target = chunks.value
    setTimeout(() => {
      if (chunks.value !== target) return
      chunks.value = target.map((chunk) => ({
        ...chunk,
        thumbnail: renderPartThumbnail(chunk.geometry, chunk.color),
      }))
    }, 0)
  }

  function setPreviewMeshGeometry(geometry) {
    disposeGeometry(previewMeshGeometry.value)
    const preview = createPreviewGeometry(geometry, { targetFaces: previewTargetFaces })
    previewMeshGeometry.value = preview.geometry ? markRaw(preview.geometry) : null
    previewInfo.value = summarizePreview([preview])
  }

  function setPreviewChunks(sourceChunks) {
    if (!sourceChunks?.length) {
      if (meshGeometry.value) setPreviewMeshGeometry(meshGeometry.value)
      disposePreviewChunks()
      previewChunks.value = []
      return
    }

    // Share one budget across the whole assembly, weighted by each part's face
    // count, instead of an equal split. Equal division starved large parts and
    // tore them into holey shells in the preview even when the full assembly fit
    // the budget (the reported "broken mesh"); proportional allocation keeps
    // every part watertight whenever the assembly fits, and reduces fairly when
    // it does not.
    const previewTargets = allocatePreviewBudget(
      sourceChunks.map((chunk) => getGeometryFaceCount(chunk.geometry)),
      previewTargetFaces,
    )
    const previews = sourceChunks.map((chunk, i) => {
      const preview = createPreviewGeometry(chunk.geometry, { targetFaces: previewTargets[i] })
      return {
        preview,
        chunk: {
          ...chunk,
          geometry: preview.geometry ? markRaw(preview.geometry) : null,
          color: chunk.color || COLORS[i % COLORS.length],
        },
      }
    })
    const nextPreview = previews.map(({ chunk }) => chunk)
    const summary = summarizePreview(previews.map(({ preview }) => preview))
    disposePreviewChunks()
    previewChunks.value = nextPreview
    previewInfo.value = summary
  }

  function summarizePreview(previews) {
    const totals = previews.reduce((acc, preview) => {
      acc.originalFaces += preview.originalFaces || 0
      acc.previewFaces += preview.previewFaces || 0
      acc.originalVertices += preview.originalVertices || 0
      acc.previewVertices += preview.previewVertices || 0
      acc.optimized = acc.optimized || Boolean(preview.optimized)
      return acc
    }, {
      optimized: false,
      originalFaces: 0,
      previewFaces: 0,
      originalVertices: 0,
      previewVertices: 0,
    })
    return {
      ...totals,
      ratio: totals.originalFaces > 0 ? totals.previewFaces / totals.originalFaces : 1,
    }
  }

  function disposePreviewChunks() {
    previewChunks.value.forEach((chunk) => disposeGeometry(chunk.geometry))
  }

  function disposeGeometry(geometry) {
    geometry?.dispose?.()
  }
}
