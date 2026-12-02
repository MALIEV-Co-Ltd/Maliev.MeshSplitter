import { describe, it, expect, vi, beforeEach } from 'vitest'
import * as THREE from 'three'

const {
  mockValidateManifold,
  mockComputeVolume,
  mockApplyScale,
  mockRepairMeshGeometry,
  mockSplitMeshManifold,
  mockComputeConnectorPositions,
  mockApplyConnectorsFromManifest,
  mockValidateConnectorPosition,
  mockExportPackage,
  mockExportStl,
  mockExportPdf,
  mockPrepareExportChunks,
  mockRepairMeshGeometryRobust,
  mockComputeProblemEdges,
  mockIsWatertightAuthoritative,
  mockStlParse,
  mockYieldToMain,
} = vi.hoisted(() => ({
  mockValidateManifold: vi.fn(),
  mockComputeVolume: vi.fn(),
  mockApplyScale: vi.fn(),
  mockRepairMeshGeometry: vi.fn(),
  mockSplitMeshManifold: vi.fn(),
  mockComputeConnectorPositions: vi.fn(),
  mockApplyConnectorsFromManifest: vi.fn(),
  mockValidateConnectorPosition: vi.fn(),
  mockExportPackage: vi.fn(),
  mockExportStl: vi.fn(),
  mockExportPdf: vi.fn(),
  mockPrepareExportChunks: vi.fn(),
  mockRepairMeshGeometryRobust: vi.fn(),
  mockComputeProblemEdges: vi.fn(),
  mockIsWatertightAuthoritative: vi.fn(),
  mockStlParse: vi.fn(),
  mockYieldToMain: vi.fn(() => Promise.resolve()),
}))

vi.mock('../mesh/meshProcessor', () => ({
  validateManifold: mockValidateManifold,
  computeVolume: mockComputeVolume,
  applyScale: mockApplyScale,
  repairMeshGeometry: mockRepairMeshGeometry,
  splitMeshManifold: mockSplitMeshManifold,
  addConnectorsManifold: mockApplyConnectorsFromManifest,
  computeConnectorPositions: mockComputeConnectorPositions,
  applyConnectorsFromManifest: mockApplyConnectorsFromManifest,
  validateConnectorPosition: mockValidateConnectorPosition,
  exportPackage: mockExportPackage,
  exportStl: mockExportStl,
  exportPdf: mockExportPdf,
  prepareExportChunks: mockPrepareExportChunks,
  repairMeshGeometryRobust: mockRepairMeshGeometryRobust,
  computeProblemEdges: mockComputeProblemEdges,
  isWatertightAuthoritative: mockIsWatertightAuthoritative,
  yieldToMain: mockYieldToMain,
}))

vi.mock('three/addons/loaders/STLLoader.js', () => ({
  STLLoader: vi.fn(function MockStlLoader() {
    this.parse = mockStlParse
  }),
}))

import { useMeshProcessor } from './useMeshProcessor'

function createMockGeometry() {
  const geo = new THREE.BoxGeometry(10, 10, 10)
  geo.computeBoundingBox()
  return geo
}

function createTranslatedMockGeometry() {
  const geo = new THREE.BoxGeometry(20, 20, 30).translate(25, -3, 7)
  geo.computeBoundingBox()
  return geo
}

function createMockFile(name, content = 'stl data') {
  const file = new File([content], name, { type: 'application/sla' })
  // Minimum 84 bytes so the header check (buffer.byteLength >= 84) passes
  file.arrayBuffer = vi.fn().mockResolvedValue(new ArrayBuffer(84))
  return file
}

describe('useMeshProcessor', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  describe('initial state', () => {
    it('connectorPositions starts empty and reapplyingConnectors is false', () => {
      const { connectorPositions, reapplyingConnectors } = useMeshProcessor()
      expect(connectorPositions.value).toEqual([])
      expect(reapplyingConnectors.value).toBe(false)
    })
  })

  describe('loadStl', () => {
    it('parses file and sets meshInfo', async () => {
      const geometry = createMockGeometry()
      mockStlParse.mockReturnValue(geometry)
      mockValidateManifold.mockReturnValue({
        watertight: true,
        volume: 1000,
        euler: 2,
        faceCount: 12,
        vertCount: 24,
      })

      const file = createMockFile('test.stl')
      const { loadStl, meshInfo, loading, error } = useMeshProcessor()

      const result = await loadStl(file)

      expect(mockStlParse).toHaveBeenCalledWith(expect.any(ArrayBuffer))
      expect(mockValidateManifold).toHaveBeenCalledWith(expect.objectContaining({ type: 'BoxGeometry' }))
      expect(meshInfo.value).toEqual({
        filename: 'test.stl',
        verts: 24,
        faces: 12,
        is_watertight: true,
        was_repaired: false,
        volume: 1000,
        bounds: {
          min: { x: expect.any(Number), y: expect.any(Number), z: expect.any(Number) },
          max: { x: expect.any(Number), y: expect.any(Number), z: expect.any(Number) },
        },
      })
      expect(result).toStrictEqual(meshInfo.value)
      expect(loading.value).toBe(false)
      expect(error.value).toBeNull()
    })

    it('sets error on parse failure', async () => {
      mockStlParse.mockImplementation(() => { throw new Error('Invalid STL') })

      const file = createMockFile('bad.stl')
      const { loadStl, error, loading } = useMeshProcessor()

      await expect(loadStl(file)).rejects.toThrow('Invalid STL')
      expect(error.value).toBe('Invalid STL')
      expect(loading.value).toBe(false)
    })

    it('centers mesh on X/Y and places it on floor', async () => {
      const geometry = createTranslatedMockGeometry()
      mockStlParse.mockReturnValue(geometry)
      mockValidateManifold.mockReturnValue({
        watertight: true,
        volume: 12000,
        euler: 2,
        faceCount: 24,
        vertCount: 48,
      })

      const file = createMockFile('offset.stl')
      const { loadStl, meshInfo } = useMeshProcessor()
      await loadStl(file)

      const { min, max } = meshInfo.value.bounds
      expect(min.z).toBeCloseTo(0, 5)
      expect(((max.x + min.x) / 2)).toBeCloseTo(0, 5)
      expect(((max.y + min.y) / 2)).toBeCloseTo(0, 5)
      expect(max.z).toBeGreaterThan(0)
      expect(min.x).toBeLessThan(0)
      expect(max.x).toBeGreaterThan(0)
    })

    it('stores a reduced preview mesh separately from the full print mesh', async () => {
      const geometry = new THREE.SphereGeometry(25, 48, 24)
      mockStlParse.mockReturnValue(geometry)
      mockValidateManifold.mockReturnValue({
        watertight: true,
        volume: 1000,
        euler: 2,
        faceCount: 2208,
        vertCount: geometry.attributes.position.count,
      })

      const { loadStl, meshGeometry, previewMeshGeometry, previewInfo } = useMeshProcessor({ previewTargetFaces: 120 })
      await loadStl(createMockFile('dense.stl'))

      expect(previewInfo.value.optimized).toBe(true)
      expect(previewMeshGeometry.value).not.toBe(meshGeometry.value)
      expect(previewMeshGeometry.value.attributes.position.count).toBeLessThan(meshGeometry.value.attributes.position.count)
      expect(meshGeometry.value.attributes.position.count).toBe(geometry.attributes.position.count)
    })
  })

  describe('watertight gate (authoritative kernel)', () => {
    // Regression: the cheap validateManifold heuristic over-counts edges on
    // dense meshes and false-flags a genuinely closed solid as non-watertight.
    // When it does, the manifold kernel is the authority — the mesh must be
    // treated as watertight (Split enabled) and NOT routed into repair.
    it('treats a heuristic false-positive as watertight without repair', async () => {
      const geometry = createMockGeometry()
      mockStlParse.mockReturnValue(geometry)
      // Heuristic says non-watertight...
      mockValidateManifold.mockReturnValue({
        watertight: false, volume: 1000, euler: 2, faceCount: 12, vertCount: 24,
      })
      // repairMeshGeometryRobust finds a single watertight body — returns same ref
      mockRepairMeshGeometryRobust.mockImplementation(async (geo) => geo)

      const { loadStl, meshInfo, repairPreview, error } = useMeshProcessor()
      await loadStl(createMockFile('falsepositive.stl'))

      // Split is gated on is_watertight — it MUST be true here.
      expect(meshInfo.value.is_watertight).toBe(true)
      expect(meshInfo.value.was_repaired).toBe(false)
      // No repair was needed, so no dialog.
      expect(repairPreview.value).toBeNull()
      expect(error.value).toBeNull()
    })

    it('marks a genuinely repaired mesh as watertight (accept path enables Split)', async () => {
      const geometry = createMockGeometry()
      const repaired = createMockGeometry()
      mockStlParse.mockReturnValue(geometry)
      // Heuristic flags the original AND the repaired result as non-watertight
      // (the over-count survives welding) — the gate must not trust it.
      mockValidateManifold.mockReturnValue({
        watertight: false, volume: 1000, euler: 2, faceCount: 12, vertCount: 24,
      })
      // Authoritative kernel agrees the ORIGINAL is bad, so repair runs.
      mockIsWatertightAuthoritative.mockResolvedValue(false)
      mockRepairMeshGeometryRobust.mockResolvedValue(repaired)

      const { loadStl, meshInfo, repairPreview } = useMeshProcessor()
      await loadStl(createMockFile('needsrepair.stl'))

      // Repair ran and produced a manifold-by-construction result, so the mesh
      // is watertight even though the heuristic still says otherwise.
      expect(mockRepairMeshGeometryRobust).toHaveBeenCalled()
      expect(repairPreview.value).not.toBeNull()
      expect(meshInfo.value.is_watertight).toBe(true)
      expect(meshInfo.value.was_repaired).toBe(true)
    })

    it('skips the authoritative check when the heuristic already passes', async () => {
      const geometry = createMockGeometry()
      mockStlParse.mockReturnValue(geometry)
      mockValidateManifold.mockReturnValue({
        watertight: true, volume: 1000, euler: 2, faceCount: 12, vertCount: 24,
      })

      const { loadStl, meshInfo } = useMeshProcessor()
      await loadStl(createMockFile('clean.stl'))

      // A watertight heuristic result is trusted directly — no kernel round-trip.
      expect(mockIsWatertightAuthoritative).not.toHaveBeenCalled()
      expect(meshInfo.value.is_watertight).toBe(true)
    })

    it('offers the repair flow when an OBJ remains non-watertight', async () => {
      const problemEdge = {
        type: 'boundary',
        positions: new Float32Array([0, 0, 0, 1, 0, 0]),
        center: [0.5, 0, 0],
      }
      mockValidateManifold.mockReturnValue({
        watertight: false, volume: 0, euler: 1, faceCount: 1, vertCount: 3,
      })
      mockIsWatertightAuthoritative.mockResolvedValue(false)
      mockRepairMeshGeometryRobust.mockResolvedValue(null)
      mockComputeProblemEdges.mockReturnValue([problemEdge])

      const openObj = new File([
        'v 0 0 0\n',
        'v 1 0 0\n',
        'v 0 1 0\n',
        'f 1 2 3\n',
      ], 'open.obj', { type: 'text/plain' })
      const { loadMesh, meshInfo, problemEdges, error, canAttemptVoxelRepair } = useMeshProcessor()

      await loadMesh([openObj])

      expect(meshInfo.value.is_watertight).toBe(false)
      expect(problemEdges.value).toEqual([problemEdge])
      expect(error.value).toContain('could not be repaired automatically')
      expect(canAttemptVoxelRepair.value).toBe(true)
    })
  })

  describe('split', () => {
    it('creates chunks with colors', async () => {
      const geometry = createMockGeometry()
      mockStlParse.mockReturnValue(geometry)
      mockValidateManifold.mockReturnValue({
        watertight: true, volume: 1000, euler: 2, faceCount: 12, vertCount: 24,
      })

      const rawChunks = [
        { index: 0, geometry, label: 'X0Y0Z0', volume: 500, centroid: new THREE.Vector3(0, 0, 0) },
        { index: 1, geometry, label: 'X1Y0Z0', volume: 500, centroid: new THREE.Vector3(0, 0, 0) },
      ]
      mockSplitMeshManifold.mockResolvedValue(rawChunks)

      const file = createMockFile('test.stl')
      const { loadStl, split, chunks, loading, error } = useMeshProcessor()

      await loadStl(file)
      await split([250, 250, 250], [2, 1, 1])

      expect(mockSplitMeshManifold).toHaveBeenCalledOnce()
      expect(chunks.value).toHaveLength(2)
      expect(chunks.value[0].color).toBeDefined()
      expect(chunks.value[1].color).toBeDefined()
      expect(typeof chunks.value[0].color).toBe('number')
      expect(loading.value).toBe(false)
      expect(error.value).toBeNull()
    })

    it('resets connectorPositions and stores cleanSplitChunks via applyConnectors baseline', async () => {
      const geometry = createMockGeometry()
      mockStlParse.mockReturnValue(geometry)
      mockValidateManifold.mockReturnValue({
        watertight: true, volume: 1000, euler: 2, faceCount: 12, vertCount: 24,
      })
      geometry.userData = { splitSource: 'base' }
      const rawChunks = [
        { index: 0, geometry, label: 'P00', volume: 500, centroid: new THREE.Vector3(0, 0, 0) },
        { index: 1, geometry, label: 'P01', volume: 500, centroid: new THREE.Vector3(0, 0, 0) },
      ]
      mockSplitMeshManifold.mockResolvedValue(rawChunks)

      const file = createMockFile('test.stl')
      const { loadStl, split, applyConnectors, connectorPositions } = useMeshProcessor()
      await loadStl(file)
      await split([250, 250, 250], [2, 1, 1])

      expect(connectorPositions.value).toEqual([])

      mockComputeConnectorPositions.mockResolvedValue([{ id: 'conn-0' }])
      mockApplyConnectorsFromManifest.mockResolvedValue(rawChunks)
      await applyConnectors({ type: 'Dowel', diameter: 5 })

      expect(connectorPositions.value).toEqual([{ id: 'conn-0' }])

      mockSplitMeshManifold.mockResolvedValue(rawChunks)
      await split([250, 250, 250], [3, 1, 1])

      expect(connectorPositions.value).toEqual([])
    })

    it('splits the full-resolution mesh and creates separate preview chunks', async () => {
      const geometry = new THREE.SphereGeometry(25, 48, 24)
      mockStlParse.mockReturnValue(geometry)
      mockValidateManifold.mockReturnValue({
        watertight: true,
        volume: 1000,
        euler: 2,
        faceCount: 2208,
        vertCount: geometry.attributes.position.count,
      })

      // GPU scaling clones+scales the geometry before passing to splitMeshManifold
      mockApplyScale.mockImplementation((geo, s) => {
        const c = geo.clone()
        c.scale(s, s, s)
        c.computeBoundingBox()
        return c
      })

      const rawChunks = [
        { index: 0, geometry, label: 'P00', volume: 500, centroid: new THREE.Vector3(0, 0, 0) },
      ]
      mockSplitMeshManifold.mockResolvedValue(rawChunks)

      const { loadStl, split, meshGeometry, chunks, previewChunks } = useMeshProcessor({ previewTargetFaces: 120 })
      await loadStl(createMockFile('dense.stl'))
      await split([250, 250, 250], [1, 1, 1])

      expect(mockSplitMeshManifold.mock.calls[0][0].geometry).not.toBe(meshGeometry.value)
      expect(chunks.value[0].geometry).toBe(geometry)
      expect(previewChunks.value[0].geometry).not.toBe(chunks.value[0].geometry)
      expect(previewChunks.value[0].geometry.attributes.position.count).toBeLessThan(chunks.value[0].geometry.attributes.position.count)
    })
  })

  it('retains previous parts and connector positions if generating a new grid connector fails', async () => {
    const geometry = createMockGeometry()
    mockStlParse.mockReturnValue(geometry)
    mockValidateManifold.mockReturnValue({ watertight: true, volume: 1000, faceCount: 12, vertCount: 24 })
    const parts = [{ index: 0, geometry, label: 'original part', volume: 1000, centroid: new THREE.Vector3() }]
    mockSplitMeshManifold.mockResolvedValue(parts)
    mockComputeConnectorPositions.mockResolvedValue([{ id: 'first' }])
    mockApplyConnectorsFromManifest.mockResolvedValueOnce(parts)
    const mesh = useMeshProcessor()
    await mesh.loadStl(createMockFile('part.stl'))
    await mesh.split([100, 100, 100], [1, 1, 1])
    await mesh.applyConnectors({ type: 'Dowel' })
    const priorGeometry = mesh.chunks.value[0].geometry
    const priorPreview = mesh.previewChunks.value[0].geometry
    mockSplitMeshManifold.mockResolvedValue([{ ...parts[0], label: 'new part', geometry: createMockGeometry() }])
    mockApplyConnectorsFromManifest.mockRejectedValueOnce(new Error('connector boolean failed'))
    await expect(mesh.split([50, 50, 50], [2, 1, 1], { type: 'Key' })).rejects.toThrow('connector boolean failed')
    expect(mesh.chunks.value[0].geometry).toBe(priorGeometry)
    expect(mesh.previewChunks.value[0].geometry).toBe(priorPreview)
    expect(mesh.connectorPositions.value).toEqual([{ id: 'first' }])
  })

  describe('applyConnectors', () => {
    it('uses baseline split chunks so connector updates replace prior connectors', async () => {
      const geometry = createMockGeometry()
      mockStlParse.mockReturnValue(geometry)
      mockValidateManifold.mockReturnValue({
        watertight: true, volume: 1000, euler: 2, faceCount: 12, vertCount: 24,
      })
      geometry.userData = { splitSource: 'base' }
      const rawChunks = [
        { index: 0, geometry, label: 'P00', volume: 500, centroid: new THREE.Vector3(0, 0, 0) },
        { index: 1, geometry, label: 'P01', volume: 500, centroid: new THREE.Vector3(0, 0, 0) },
      ]
      const withConnectorA = [
        (() => {
          const geometry = new THREE.BoxGeometry(1, 1, 1)
          geometry.userData = { source: 'connectorA' }
          return { index: 0, geometry, label: 'P00', volume: 250, centroid: new THREE.Vector3(0, 0, 0) }
        })(),
        (() => {
          const geometry = new THREE.BoxGeometry(1, 1, 1)
          geometry.userData = { source: 'connectorA' }
          return { index: 1, geometry, label: 'P01', volume: 250, centroid: new THREE.Vector3(0, 0, 0) }
        })(),
      ]
      const withConnectorB = [
        (() => {
          const geometry = new THREE.BoxGeometry(2, 2, 2)
          geometry.userData = { source: 'connectorB' }
          return { index: 0, geometry, label: 'P00', volume: 250, centroid: new THREE.Vector3(0, 0, 0) }
        })(),
        (() => {
          const geometry = new THREE.BoxGeometry(2, 2, 2)
          geometry.userData = { source: 'connectorB' }
          return { index: 1, geometry, label: 'P01', volume: 250, centroid: new THREE.Vector3(0, 0, 0) }
        })(),
      ]

      mockSplitMeshManifold.mockResolvedValue(rawChunks)
      mockComputeConnectorPositions.mockResolvedValue([{ id: 'conn-0' }])
      mockApplyConnectorsFromManifest
        .mockResolvedValueOnce(withConnectorA)
        .mockResolvedValueOnce(withConnectorB)

      const file = createMockFile('test.stl')
      const { loadStl, split, applyConnectors, chunks, connectorPositions } = useMeshProcessor()
      await loadStl(file)
      await split([250, 250, 250], [2, 1, 1])

      await applyConnectors({ type: 'Dowel', diameter: 5 })
      await applyConnectors({ type: 'Mortise & Tenon', diameter: 6 })

      const firstCallInput = mockApplyConnectorsFromManifest.mock.calls[0][0]
      const secondCallInput = mockApplyConnectorsFromManifest.mock.calls[1][0]

      expect(mockApplyConnectorsFromManifest).toHaveBeenCalledTimes(2)
      expect(firstCallInput[0].geometry.userData).toMatchObject({ splitSource: 'base' })
      expect(firstCallInput[1].geometry.userData).toMatchObject({ splitSource: 'base' })
      expect(secondCallInput[0].geometry.userData).toMatchObject({ splitSource: 'base' })
      expect(secondCallInput[1].geometry.userData).toMatchObject({ splitSource: 'base' })
      expect(chunks.value[0].geometry.userData).toMatchObject({ source: 'connectorB' })
      expect(chunks.value[1].geometry.userData).toMatchObject({ source: 'connectorB' })
      expect(connectorPositions.value).toEqual([{ id: 'conn-0' }])
    })
  })

  describe('updateConnectorPosition', () => {
    it('drops a pending connector rebuild when scaling clears the old assembly', async () => {
      const geometry = createMockGeometry()
      mockStlParse.mockReturnValue(geometry)
      mockValidateManifold.mockReturnValue({ watertight: true, volume: 1000, faceCount: 12, vertCount: 24 })
      const parts = [{ index: 0, geometry, label: 'P01', volume: 1000, centroid: new THREE.Vector3() }]
      mockSplitMeshManifold.mockResolvedValue(parts)
      mockComputeConnectorPositions.mockResolvedValue([{ id: 'connector', position: { x: 0, y: 0, z: 0 } }])
      let finish
      mockApplyConnectorsFromManifest.mockResolvedValueOnce(parts).mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
      mockValidateConnectorPosition.mockReturnValue({ valid: true, safeDepth: 2 })
      const mesh = useMeshProcessor()
      await mesh.loadStl(createMockFile('part.stl'))
      await mesh.split([100, 100, 100], [1, 1, 1])
      await mesh.applyConnectors({ type: 'Dowel' })
      const pending = mesh.updateConnectorPosition('connector', { x: 1, y: 1, z: 1 })
      mesh.setScaleFactor(2)
      finish(parts)
      await pending
      expect(mesh.chunks.value).toEqual([])
      expect(mesh.connectorPositions.value).toEqual([])
      expect(mesh.reapplyingConnectors.value).toBe(false)
    })

    it('does nothing when connector id is unknown', async () => {
      const geometry = createMockGeometry()
      mockStlParse.mockReturnValue(geometry)
      mockValidateManifold.mockReturnValue({
        watertight: true, volume: 1000, euler: 2, faceCount: 12, vertCount: 24,
      })
      const rawChunks = [
        { index: 0, geometry, label: 'P00', volume: 500, centroid: new THREE.Vector3(0, 0, 0) },
        { index: 1, geometry, label: 'P01', volume: 500, centroid: new THREE.Vector3(0, 0, 0) },
      ]
      mockSplitMeshManifold.mockResolvedValue(rawChunks)
      mockComputeConnectorPositions.mockResolvedValue([{ id: 'conn-0', position: { x: 0, y: 0, z: 0 } }])
      mockApplyConnectorsFromManifest.mockResolvedValue(rawChunks)
      mockValidateConnectorPosition.mockReturnValue({ valid: true, wallThickness: 10, safeDepth: 8 })

      const file = createMockFile('test.stl')
      const { loadStl, split, applyConnectors, updateConnectorPosition, reapplyingConnectors, chunks } = useMeshProcessor()
      await loadStl(file)
      await split([250, 250, 250], [2, 1, 1])
      await applyConnectors({ type: 'Dowel', diameter: 5 })

      const beforeCallCount = mockApplyConnectorsFromManifest.mock.calls.length
      await updateConnectorPosition('conn-unknown', { x: 10, y: 10, z: 10 })

      expect(mockApplyConnectorsFromManifest).toHaveBeenCalledTimes(beforeCallCount)
      expect(reapplyingConnectors.value).toBe(false)
    })

    it('does nothing when validateConnectorPosition returns invalid', async () => {
      const geometry = createMockGeometry()
      mockStlParse.mockReturnValue(geometry)
      mockValidateManifold.mockReturnValue({
        watertight: true, volume: 1000, euler: 2, faceCount: 12, vertCount: 24,
      })
      const rawChunks = [
        { index: 0, geometry, label: 'P00', volume: 500, centroid: new THREE.Vector3(0, 0, 0) },
        { index: 1, geometry, label: 'P01', volume: 500, centroid: new THREE.Vector3(0, 0, 0) },
      ]
      mockSplitMeshManifold.mockResolvedValue(rawChunks)
      mockComputeConnectorPositions.mockResolvedValue([{ id: 'conn-0', position: { x: 0, y: 0, z: 0 } }])
      mockApplyConnectorsFromManifest.mockResolvedValue(rawChunks)
      mockValidateConnectorPosition.mockReturnValue({ valid: false, wallThickness: 0.5, safeDepth: 0 })

      const file = createMockFile('test.stl')
      const { loadStl, split, applyConnectors, updateConnectorPosition, reapplyingConnectors, chunks } = useMeshProcessor()
      await loadStl(file)
      await split([250, 250, 250], [2, 1, 1])
      await applyConnectors({ type: 'Dowel', diameter: 5 })

      const beforeCallCount = mockApplyConnectorsFromManifest.mock.calls.length
      await updateConnectorPosition('conn-0', { x: 10, y: 10, z: 10 })

      expect(mockApplyConnectorsFromManifest).toHaveBeenCalledTimes(beforeCallCount)
      expect(reapplyingConnectors.value).toBe(false)
    })

    it('re-applies connectors from clean split chunks when position is valid', async () => {
      const geometry = createMockGeometry()
      geometry.userData = { splitSource: 'base' }
      mockStlParse.mockReturnValue(geometry)
      mockValidateManifold.mockReturnValue({
        watertight: true, volume: 1000, euler: 2, faceCount: 12, vertCount: 24,
      })
      const rawChunks = [
        { index: 0, geometry, label: 'P00', volume: 500, centroid: new THREE.Vector3(0, 0, 0) },
        { index: 1, geometry, label: 'P01', volume: 500, centroid: new THREE.Vector3(0, 0, 0) },
      ]
      const connectorResult = [
        { index: 0, geometry, label: 'P00', volume: 500, centroid: new THREE.Vector3(0, 0, 0), faceCount: 12 },
        { index: 1, geometry, label: 'P01', volume: 500, centroid: new THREE.Vector3(0, 0, 0), faceCount: 12 },
      ]
      const repositionedResult = [
        { index: 0, geometry, label: 'P00', volume: 500, centroid: new THREE.Vector3(0, 0, 0), faceCount: 14 },
        { index: 1, geometry, label: 'P01', volume: 500, centroid: new THREE.Vector3(0, 0, 0), faceCount: 14 },
      ]

      mockSplitMeshManifold.mockResolvedValue(rawChunks)
      mockComputeConnectorPositions.mockResolvedValue([{ id: 'conn-0', position: { x: 0, y: 0, z: 0 } }])
      mockApplyConnectorsFromManifest
        .mockResolvedValueOnce(connectorResult)
        .mockResolvedValueOnce(repositionedResult)
      mockValidateConnectorPosition.mockReturnValue({ valid: true, wallThickness: 10, safeDepth: 8 })

      const file = createMockFile('test.stl')
      const { loadStl, split, applyConnectors, updateConnectorPosition, connectorPositions, reapplyingConnectors } = useMeshProcessor()
      await loadStl(file)
      await split([250, 250, 250], [2, 1, 1])
      await applyConnectors({ type: 'Dowel', diameter: 5 })

      const applyInput = mockApplyConnectorsFromManifest.mock.calls[0][0]
      expect(applyInput[0].geometry.userData).toMatchObject({ splitSource: 'base' })

      await updateConnectorPosition('conn-0', { x: 5, y: 5, z: 5 })

      expect(mockApplyConnectorsFromManifest).toHaveBeenCalledTimes(2)
      const reapplyInput = mockApplyConnectorsFromManifest.mock.calls[1][0]
      expect(reapplyInput[0].geometry.userData).toMatchObject({ splitSource: 'base' })
      expect(reapplyingConnectors.value).toBe(false)
      expect(connectorPositions.value.find(e => e.id === 'conn-0').position).toEqual({ x: 5, y: 5, z: 5 })
    })

    it('sets reapplyingConnectors true during re-application and resets after', async () => {
      const geometry = createMockGeometry()
      mockStlParse.mockReturnValue(geometry)
      mockValidateManifold.mockReturnValue({
        watertight: true, volume: 1000, euler: 2, faceCount: 12, vertCount: 24,
      })
      const rawChunks = [
        { index: 0, geometry, label: 'P00', volume: 500, centroid: new THREE.Vector3(0, 0, 0) },
        { index: 1, geometry, label: 'P01', volume: 500, centroid: new THREE.Vector3(0, 0, 0) },
      ]
      mockSplitMeshManifold.mockResolvedValue(rawChunks)
      mockComputeConnectorPositions.mockResolvedValue([{ id: 'conn-0', position: { x: 0, y: 0, z: 0 } }])
      mockApplyConnectorsFromManifest
        .mockResolvedValueOnce(rawChunks)
        .mockImplementationOnce(async (base, manifest) => {
          expect(reapplyingConnectors.value).toBe(true)
          return rawChunks
        })
      mockValidateConnectorPosition.mockReturnValue({ valid: true, wallThickness: 10, safeDepth: 8 })

      const { loadStl, split, applyConnectors, updateConnectorPosition, reapplyingConnectors } = useMeshProcessor()
      await loadStl(createMockFile('test.stl'))
      await split([250, 250, 250], [2, 1, 1])
      await applyConnectors({ type: 'Dowel', diameter: 5 })

      await updateConnectorPosition('conn-0', { x: 5, y: 5, z: 5 })

      expect(reapplyingConnectors.value).toBe(false)
    })
  })

  describe('setScaleFactor', () => {
    it('updates meshInfo arithmetically without cloning geometry on GPU-side scaling', async () => {
      const geometry = createMockGeometry()
      mockStlParse.mockReturnValue(geometry)
      mockValidateManifold.mockReturnValue({
        watertight: true, volume: 1000, euler: 2, faceCount: 12, vertCount: 24,
      })

      const { loadStl, setScaleFactor, scaleFactor, meshInfo } = useMeshProcessor()
      await loadStl(createMockFile('test.stl'))
      setScaleFactor(2)

      // setScaleFactor no longer clones geometry — meshInfo updates arithmetically
      expect(mockApplyScale).not.toHaveBeenCalled()
      expect(scaleFactor.value).toBe(2)
      expect(meshInfo.value.volume).toBe(1000 * 2 * 2 * 2)
      expect(meshInfo.value.bounds.min).toEqual({ x: -10, y: -10, z: 0 })
      expect(meshInfo.value.bounds.max).toEqual({ x: 10, y: 10, z: 20 })
    })
  })

  describe('buildExportPackage', () => {
    it('passes source geometry and public URL metadata into package export', async () => {
      const geometry = createMockGeometry()
      mockStlParse.mockReturnValue(geometry)
      mockValidateManifold.mockReturnValue({
        watertight: true, volume: 1000, euler: 2, faceCount: 12, vertCount: 24,
      })
      mockExportPackage.mockResolvedValue(new Blob(['zip']))

      const { loadStl, buildExportPackage, buildVolume, meshGeometry, previewMeshGeometry } = useMeshProcessor({ previewTargetFaces: 6 })
      await loadStl(createMockFile('packet.stl'))
      buildVolume.value = [180, 180, 180]
      const result = await buildExportPackage()

      expect(mockExportPackage).toHaveBeenCalledWith(
        [],
        [180, 180, 180],
        expect.objectContaining({
          appUrl: 'https://shop.maliev.com/tools/mesh-splitter',
          sourceFilename: 'packet.stl',
          sourceGeometry: meshGeometry.value,
        }),
      )
      expect(mockExportPackage.mock.calls[0][2].sourceGeometry).not.toBe(previewMeshGeometry.value)
      expect(result.filename).toBe('packet-mesh-splitter-package.zip')
    })
  })

  describe('problemEdges', () => {
    function setupLoadedMesh() {
      const geometry = createMockGeometry()
      mockStlParse.mockReturnValue(geometry)
      mockValidateManifold.mockReturnValue({
        watertight: true, volume: 1000, euler: 2, faceCount: 12, vertCount: 24,
      })
      return useMeshProcessor()
    }

    it('sets problemEdges when split fails with boundaryData', async () => {
      mockSplitMeshManifold.mockRejectedValue(
        Object.assign(new Error('non-manifold'), {
          boundaryData: [{
            positions: new Float32Array([0,0,0,1,0,0,1,1,0]),
            fillIndices: new Uint16Array([0,1,2]),
            center: [0.5, 0.33, 0],
          }],
        })
      )
      const { loadStl, split, problemEdges } = setupLoadedMesh()
      await loadStl(createMockFile('test.stl'))
      try { await split([100, 100, 100], [2, 2, 1]) } catch { /* expected */ }
      expect(problemEdges.value.length).toBe(1)
      expect(problemEdges.value[0].center).toEqual([0.5, 0.33, 0])
    })

    it('clears problemEdges on loadStl', async () => {
      mockSplitMeshManifold.mockRejectedValue(
        Object.assign(new Error('non-manifold'), {
          boundaryData: [{
            positions: new Float32Array([0,0,0,1,0,0,1,1,0]),
            fillIndices: new Uint16Array([0,1,2]),
            center: [0.5, 0.33, 0],
          }],
        })
      )
      const { loadStl, split, problemEdges } = setupLoadedMesh()
      await loadStl(createMockFile('test.stl'))
      try { await split([100, 100, 100], [2, 2, 1]) } catch { /* expected */ }
      expect(problemEdges.value.length).toBe(1)

      // Load a new mesh — problemEdges should reset
      mockStlParse.mockReturnValue(createMockGeometry())
      await loadStl(createMockFile('test2.stl'))
      expect(problemEdges.value).toEqual([])
    })

    it('is not set when split succeeds', async () => {
      const geometry = createMockGeometry()
      mockStlParse.mockReturnValue(geometry)
      mockValidateManifold.mockReturnValue({
        watertight: true, volume: 1000, euler: 2, faceCount: 12, vertCount: 24,
      })
      mockSplitMeshManifold.mockResolvedValue([
        { index: 0, geometry, label: 'P00', volume: 500, centroid: new THREE.Vector3(0, 0, 5) },
      ])
      const { loadStl, split, problemEdges } = useMeshProcessor()
      await loadStl(createMockFile('test.stl'))
      await split([100, 100, 100], [2, 2, 1])
      expect(problemEdges.value).toEqual([])
    })

    it('clearProblemEdges() dismisses the error without reloading the mesh', async () => {
      mockSplitMeshManifold.mockRejectedValue(
        Object.assign(new Error('non-manifold'), {
          boundaryData: [{
            positions: new Float32Array([0,0,0,1,0,0,1,1,0]),
            fillIndices: new Uint16Array([0,1,2]),
            center: [0.5, 0.33, 0],
          }],
        })
      )
      const { loadStl, split, problemEdges, error, clearProblemEdges, meshInfo } = setupLoadedMesh()
      await loadStl(createMockFile('test.stl'))
      try { await split([100, 100, 100], [2, 2, 1]) } catch { /* expected */ }
      expect(problemEdges.value.length).toBe(1)

      clearProblemEdges()
      // Overlay + error gone, but the loaded mesh stays put (Dismiss must not unload it).
      expect(problemEdges.value).toEqual([])
      expect(error.value).toBeNull()
      expect(meshInfo.value).not.toBeNull()
    })
  })

  describe('clearMesh', () => {
    it('resets state to initial values', async () => {
      const geometry = createMockGeometry()
      mockStlParse.mockReturnValue(geometry)
      mockValidateManifold.mockReturnValue({
        watertight: true, volume: 1000, euler: 2, faceCount: 12, vertCount: 24,
      })
      mockSplitMeshManifold.mockResolvedValue([
        { index: 0, geometry, label: 'X0Y0Z0', volume: 500, centroid: new THREE.Vector3() },
      ])

      const { loadStl, split, clearMesh, meshInfo, chunks, error, connectorPositions, reapplyingConnectors } = useMeshProcessor()
      const file = createMockFile('test.stl')
      await loadStl(file)
      await split([250, 250, 250], [2, 1, 1])

      expect(meshInfo.value).not.toBeNull()
      expect(chunks.value.length).toBeGreaterThan(0)

      clearMesh()

      expect(meshInfo.value).toBeNull()
      expect(chunks.value).toEqual([])
      expect(error.value).toBeNull()
      expect(connectorPositions.value).toEqual([])
      expect(reapplyingConnectors.value).toBe(false)
    })
  })
})
