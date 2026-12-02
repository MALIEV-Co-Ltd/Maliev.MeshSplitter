<template>
  <PublicLanding
    v-if="showPublicLanding"
    :home-url="storeHomeUrl"
    :launch-url="launchUrl"
    :locale="locale"
    :running="running"
    @toggle-motion="toggleMotion"
    :is-dark="isDark"
    @toggle-locale="toggleLocale"
    @toggle-theme="toggleTheme"
  />
  <main v-else class="app-shell" :lang="locale" :data-preserve-workspace="meshInfo || loading ? '' : undefined" :class="{ 'motion-on': running }">
    <header class="app-header">
      <a class="app-logo app-logo-link" :href="storeHomeUrl" aria-label="Go to MALIEV shop">
        <img :src="logoUrl" alt="MALIEV" />
        <span>Mesh Splitter</span>
      </a>
      <div v-if="!isMobile" class="app-status" aria-label="Workflow status">
        <span class="status-chip" :class="{ ok: meshInfo?.is_watertight }">
          <span class="dot"></span>{{ meshInfo?.is_watertight ? uiCopy.watertight : uiCopy.awaitingMesh }}
        </span>
        <span class="status-chip">{{ chunks.length || 0 }} {{ uiCopy.parts }}</span>
        <span v-if="previewInfo?.optimized" class="status-chip performance-chip" :title="previewStatusTitle">
          {{ uiCopy.previewOptimized }}
        </span>
      </div>
      <div class="header-right">
        <button ref="guideTrigger" type="button" class="workspace-guide-trigger" aria-controls="workspace-guide"
          :aria-expanded="guideOpen" :aria-label="guideLabel" :title="guideLabel" @click="openGuide">
          <Compass :size="16" :stroke-width="1.75" aria-hidden="true" />
        </button>
        <MotionButton :running="running" :locale="locale" @toggle="toggleMotion" />
        <Button variant="ghost" size="icon-sm" :aria-label="uiCopy.toggleTheme" @click="toggleTheme">
          <SunIcon v-if="isDark" :size="16" :stroke-width="1.75" />
          <MoonIcon v-else :size="16" :stroke-width="1.75" />
        </Button>
        <Button variant="ghost" size="sm" class="language-toggle" @click="toggleLocale">
          {{ locale === 'th' ? 'English' : 'ไทย' }}
        </Button>
      </div>
    </header>
    <WorkspaceGuide v-if="guideOpen" ref="workspaceGuide" :locale="locale" :mobile="isMobile" :motion="running"
      :has-mesh="!!meshInfo" :loading="loading || exportingPackage || reapplyingConnectors || splitting" :load-project="loadGuideProject"
      :initial-project="initialGuideProject" :split-mode="splitMode" @dismiss="closeGuide" @reveal="revealGuideSection" />
    <div class="workspace-grid">
      <section class="col-center">
        <span class="canvas-version" aria-label="App version">v{{ appVersion }}</span>
        <Card class="preview-card h-full rounded-none border-x border-y-0 shadow-none">
          <CardContent class="p-0 h-full">
            <ThreePreview
              ref="threePreviewRef"
              :preview-info="previewInfo"
              :mesh-info="meshInfo"
              :mesh-geometry="previewMeshGeometry || meshGeometry"
              :chunks="visibleChunks"
              :build-volume="buildVolume"
              :divisions="divisions"
              :up-axis="upAxis"
              :is-dark="isDark"
              :selected-chunk-index="selectedChunkIndex"
              :connector-positions="splitMode === 'plane' ? emptyList : connectorPositions"
              :reapplying-connectors="reapplyingConnectors"
              :show-labels="showLabels"
              :problem-edges="problemEdges"
              :boundary-candidates="splitMode === 'plane' ? emptyList : boundaryCandidates"
              :selected-boundary-id="selectedBoundaryId"
              :scale-factor="scaleFactor"
              :cut-plane="cutPlane"
              :drawing-cut-line="drawingCutLine"
              @cut-line="placeLine"
              @cut-line-missed="missedLine = true"
              @cancel-cut-line="drawingCutLine = false"
              :show-build-preview="splitMode !== 'plane'"
              :picking-cut-point="pickingCutPoint"
              :cut-target-index="typeof planeTarget === 'number' ? planeTarget : null"
              @cut-point="placePoint"
              @select-chunk="onSelectChunk"
              @connector-drag-start="onConnectorDragStart"
              @connector-drag-end="onConnectorDragEnd"
            />
          </CardContent>
        </Card>
        <MotionStudy v-if="!meshInfo && !isMobile" class="empty-study" :running="running" />
        <CanvasUploadOverlay data-guide="upload" v-if="isMobile" :has-mesh="!!meshInfo" :running="running" :labels="uiCopy.uploader" @upload="onUpload" />
        <div v-if="meshInfo && !isMobile" class="canvas-inspector" aria-label="Mesh details">
          <div class="canvas-inspector__head">
            <span>{{ uiCopy.meshDetails }}</span>
            <span>{{ meshInfo.is_watertight ? uiCopy.watertight : uiCopy.checkMesh }}</span>
          </div>
          <div class="canvas-inspector__grid">
            <div><span>{{ uiCopy.file }}</span><strong>{{ meshInfo.filename }}</strong></div>
            <div><span>{{ uiCopy.bounds }}</span><strong>{{ previewDims }}</strong></div>
            <div><span>{{ uiCopy.scale }}</span><strong>{{ scaleFactor.toFixed(3) }}x</strong></div>
            <div v-if="previewInfo?.optimized"><span>{{ uiCopy.previewQuality }}</span><strong>{{ previewFaceSummary }}</strong></div>
          </div>
        </div>
        <div class="canvas-label">{{ uiCopy.preview }}{{ previewDims ? ` · ${previewDims}` : '' }} · {{ uiCopy.scale.toUpperCase() }} {{ scaleFactor.toFixed(3) }}&times;{{ previewInfo?.optimized ? ` · ${uiCopy.previewOptimized}` : '' }}</div>
        <div class="canvas-hint" :class="{ 'canvas-hint--pick': drawingCutLine || pickingCutPoint || visibleChunks.length }">{{ drawingCutLine ? (missedLine ? uiCopy.splitConfig.plane.lineMiss : uiCopy.splitConfig.plane.drawHint) : (pickingCutPoint ? uiCopy.splitConfig.plane.pickHint : (visibleChunks.length ? uiCopy.pickHint : uiCopy.canvasHint)) }}</div>
        <div v-if="connectorPositions.length > 0 && selectedPartIndex != null" class="canvas-drag-tip">{{ uiCopy.connectorDragTip }}</div>
        <div v-if="reapplyingConnectors" class="canvas-processing" aria-label="Processing">
          <span class="canvas-spinner" />
          {{ progressLabel || uiCopy.working }}
        </div>
        <button v-if="chunks.length > 0" class="canvas-label-toggle" :class="{ active: showLabels }" :aria-label="uiCopy.toggleLabels" :title="uiCopy.toggleLabels" @click="showLabels = !showLabels"><TagsIcon :size="13" :stroke-width="1.75" /> Labels</button>
        <NonManifoldErrorDialog
          v-if="problemEdges.length > 0"
          :boundary-holes="boundaryHoles"
          :boundary-edges="boundaryEdges"
          :non-manifold-edges="nonManifoldEdgeCount"
          :can-attempt-voxel-repair="canAttemptVoxelRepair"
          :voxel-repair-running="voxelRepairRunning"
          :voxel-repair-progress="voxelRepairProgress"
          :can-dismiss="canDismissProblemEdges"
          :labels="uiCopy.errorDialog"
          @view-problem="frameToProblemEdges"
          @dismiss="dismissProblemEdges"
          @attempt-voxel-repair="runAdvancedRepair"
          @cancel-voxel-repair="cancelAdvancedRepair"
        />
      </section>

      <div class="cols-stack">
        <section class="col-left">
          <MeshUploader data-guide="upload" v-if="!isMobile" :mesh-info="meshInfo" :loading="loading" :progress-label="progressLabel" :error="visibleError" :labels="uiCopy.uploader" @upload="onUpload" />
          <PartList data-guide="parts"
            :chunks="chunks"
            :selected-chunk-index="selectedChunkIndex"
            :compact="isMobile"
            :labels="uiCopy.partList"
            @select="onSelectChunk"
          />
          <AdPlacement placement="below-parts" :locale="locale" />
        </section>

        <section class="col-right">
        <template v-if="isMobile">
          <AccordionSection :title="uiCopy.buildVolume.title" :icon="BoxIcon" :open="openSection === 'volume'" @toggle="toggleSection('volume')">
            <BuildVolumeConfig data-guide="volume" v-model="buildVolume" :labels="uiCopy.buildVolume" />
          </AccordionSection>
          <AccordionSection :title="uiCopy.scaleConfig.title" :icon="RulerIcon" :open="openSection === 'scale'" @toggle="toggleSection('scale')">
            <ScaleConfig data-guide="scale" v-model="scaleInput" :enabled="!!meshInfo" :loading="loading" :mesh-info="meshInfo" :labels="uiCopy.scaleConfig" @apply="onScaleApply" />
          </AccordionSection>
          <AccordionSection :title="uiCopy.splitConfig.title" :icon="LayersIcon" :open="openSection === 'split'" @toggle="toggleSection('split')">
            <SplitConfig data-guide="cut" ref="splitConfigRef" :v="buildVolume" :ok="canSplitMesh" :loading="splitting || loading || reapplyingConnectors || exportingPackage" :progress-label="progressLabel" :divisions="divisions" :labels="uiCopy.splitConfig" :show-split-button="false"
              v-model:mode="splitMode" :plane-config="planeConfig" :plane-ready="planeReady" :err="splitMode === 'plane' ? cutError : ''"
              @plane-target="selectPlaneTarget" @plane-setting="setPlaneSetting" @pick-point="togglePointPlacement" @center-plane="centerPlane" @draw-line="toggleLinePlacement" @undo-cut="undoLastCut"
              :color-boundary-available="meshInfo?.hasColor" :boundary-candidates="boundaryCandidates" :selected-boundary-id="selectedBoundaryId" @analyze-boundaries="onAnalyzeBoundaries" @select-boundary="selectBoundary" @split="onSplit" />
          </AccordionSection>
        </template>
        <template v-else>
          <BuildVolumeConfig data-guide="volume" v-model="buildVolume" :labels="uiCopy.buildVolume" />
          <ScaleConfig data-guide="scale" v-model="scaleInput" :enabled="!!meshInfo" :loading="loading" :mesh-info="meshInfo" :labels="uiCopy.scaleConfig" @apply="onScaleApply" />
          <SplitConfig data-guide="cut" :v="buildVolume" :ok="canSplitMesh" :loading="splitting || loading || reapplyingConnectors || exportingPackage" :progress-label="progressLabel" :divisions="divisions" :labels="uiCopy.splitConfig"
              v-model:mode="splitMode" :plane-config="planeConfig" :plane-ready="planeReady" :err="splitMode === 'plane' ? cutError : ''"
              @plane-target="selectPlaneTarget" @plane-setting="setPlaneSetting" @pick-point="togglePointPlacement" @center-plane="centerPlane" @draw-line="toggleLinePlacement" @undo-cut="undoLastCut"
              :color-boundary-available="meshInfo?.hasColor" :boundary-candidates="boundaryCandidates" :selected-boundary-id="selectedBoundaryId" @analyze-boundaries="onAnalyzeBoundaries" @select-boundary="selectBoundary" @split="onSplit" />
          <ExportPanel data-guide="export"
            :has-chunks="chunks.length > 0 && canSplitMesh"
            :loading="exportingPackage"
            :busy="loading || reapplyingConnectors || splitting"
            :error="exportError"
            :labels="uiCopy.exportPanel"
            @export-package="onExportPackage"
          />
        </template>
        </section>
      </div>
    </div>
    <MobileActionBar
      v-if="isMobile"
      :can-split="canSplitMesh && (splitMode !== 'plane' || planeReady)"
      :has-chunks="chunks.length > 0 && canSplitMesh"
      :loading="loading || splitting || reapplyingConnectors"
      :exporting="exportingPackage"
      :progress-label="progressLabel"
      :error="exportError"
      :labels="splitMode === 'plane' ? { ...uiCopy.mobileActionBar, splitMesh: uiCopy.splitConfig.plane.cut } : uiCopy.mobileActionBar"
      @split="onMobileSplit"
      @export-package="onExportPackage"
    />
    <RepairConfirmDialog v-if="repairPreview" :preview="repairPreview" :labels="uiCopy.repairDialog" @confirm="acceptRepair" />
  </main>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { Compass, Sun as SunIcon, Moon as MoonIcon, Tags as TagsIcon, Box as BoxIcon, Ruler as RulerIcon, Layers2 as LayersIcon } from '@lucide/vue'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { useMeshProcessor } from './composables/useMeshProcessor'
import { useIsMobile } from './composables/useIsMobile'
import logoWordmarkBlack from './assets/logos/maliev-wordmark-black.svg'
import logoWordmarkWhite from './assets/logos/maliev-wordmark-white.svg'

import MeshUploader from './components/MeshUploader.vue'
import ScaleConfig from './components/ScaleConfig.vue'
import BuildVolumeConfig from './components/BuildVolumeConfig.vue'
import SplitConfig from './components/SplitConfig.vue'
import RepairConfirmDialog from './components/RepairConfirmDialog.vue'
import ThreePreview from './components/ThreePreview.vue'
import AdPlacement from './components/AdPlacement.vue'
import PartList from './components/PartList.vue'
import ExportPanel from './components/ExportPanel.vue'
import NonManifoldErrorDialog from './components/NonManifoldErrorDialog.vue'
import AccordionSection from './components/AccordionSection.vue'
import MobileActionBar from './components/MobileActionBar.vue'
import CanvasUploadOverlay from './components/CanvasUploadOverlay.vue'
import { useSiteMotion } from './composables/useSiteMotion'
import MotionStudy from './components/MotionStudy.vue'
import MotionButton from './components/MotionButton.vue'
import PublicLanding from './components/PublicLanding.vue'
import WorkspaceGuide from './components/WorkspaceGuide.vue'
import { guideProjects, readGuideProject } from './lib/guideProjects'
import { calculateAutoDivisions } from './mesh/splitPlanning'
import { usePlaneEditor } from './composables/usePlaneEditor'
import { en as planeEnglish, th as planeThai } from './mesh/planeLabels'
import pkg from '../package.json'

// Shown small in the canvas corner so we can see at a glance which release is
// live in production. Bundled at build time from the frontend package version.
const appVersion = pkg.version

// Mobile layout: a reactive breakpoint flag drives the accordion, the fixed
// action bar, and which upload UI renders. Desktop is unaffected.
const isMobile = useIsMobile()
const { running, toggleMotion } = useSiteMotion()
const openSection = ref(null)
function toggleSection(name) {
  openSection.value = openSection.value === name ? null : name
}
const splitConfigRef = ref(null)
function onMobileSplit() {
  splitConfigRef.value?.requestSplit()
}

const {
  meshInfo, meshGeometry, previewMeshGeometry, previewInfo, chunks, previewChunks,
  connectorPositions, reapplyingConnectors, problemEdges,
  boundaryCandidates, selectedBoundaryId,
  loading, progressLabel, setProgressLabels, repairPreview, acceptRepair, error, scaleFactor, buildVolume,
  canAttemptVoxelRepair, voxelRepairRunning, voxelRepairProgress, runAdvancedRepair, cancelAdvancedRepair,
  loadMesh, analyzeSplitBoundaries, selectBoundary, splitSelectedBoundary, cutWithPlane, canUndoCut, undoPlaneCut, setScaleFactor, split, updateConnectorPosition,
  buildExportPackage, saveBlob, clearProblemEdges,
} = useMeshProcessor()

const shopifyStoreDomain = import.meta.env.VITE_SHOPIFY_STORE_DOMAIN || ''
const storefrontBasePath = '/tools/mesh-splitter'
const currentPath = window.location.pathname.replace(/\/+$/, '')
const editorPath = `${storefrontBasePath}/app`
const prefix = currentPath.split('/')[1]
const pathLocale = ['en', 'th'].includes(prefix) && [storefrontBasePath, editorPath].includes(currentPath.slice(3))
  ? prefix : null
const canonicalPath = pathLocale ? currentPath.slice(3) : currentPath
const showPublicLanding = canonicalPath === storefrontBasePath
const locale = ref(resolveInitialLocale())
const launchUrl = computed(() => `${locale.value === 'th' ? '/th' : ''}${editorPath}`)
const storeHomeUrl = computed(() => `https://${shopifyStoreDomain || 'shop.maliev.com'}/${locale.value === 'th' ? 'th' : ''}`)
const requestedSample = new URLSearchParams(window.location.search).get('sample')
const initialGuideProject = ref(guideProjects.find(project => project.id === requestedSample)?.id)
const guideOpen = ref(Boolean(initialGuideProject.value) || !window.localStorage?.getItem('meshSplitterGuideDismissed'))
const workspaceGuide = ref(null)
const guideTrigger = ref(null)
const guideLabel = computed(() => locale.value === 'th' ? 'เปิดคู่มือพื้นที่ทำงาน' : 'Open workspace guide')
let pendingGuideImport = null

async function openGuide() {
  guideOpen.value = true
  await nextTick()
  workspaceGuide.value?.focus()
}

async function closeGuide() {
  guideOpen.value = false
  window.localStorage?.setItem('meshSplitterGuideDismissed', '1')
  if (initialGuideProject.value) {
    initialGuideProject.value = undefined
    const url = new URL(window.location.href)
    url.searchParams.delete('sample')
    window.history.replaceState(window.history.state, '', url)
  }
  await nextTick()
  guideTrigger.value?.focus({ preventScroll: true })
}

function revealGuideSection(step) {
  if (!isMobile.value) return
  if (step === 'volume' || step === 'scale') openSection.value = step
  if (step === 'cut' || step === 'run') openSection.value = 'split'
}

async function loadGuideProject(project) {
  if (meshInfo.value || loading.value || pendingGuideImport) return false
  pendingGuideImport = readGuideProject(project).then(file => loadMesh([file]))
  try {
    await pendingGuideImport
    return true
  } finally {
    pendingGuideImport = null
  }
}
const divisions = ref([2, 2, 1])
const upAxis = ref('Z')
const splitting = ref(false)
const showLabels = ref(true)
const threePreviewRef = ref(null)
const boundaryHoles = computed(() => problemEdges.value.filter(e => e.type !== 'nonManifold').length)
const boundaryEdges = computed(() => problemEdges.value.filter(e => e.type !== 'nonManifold').reduce((sum, h) => sum + h.positions.length / 3, 0))
const nonManifoldEdgeCount = computed(() => problemEdges.value.filter(e => e.type === 'nonManifold').length)
const exportErrorKey = ref('')
const exportError = computed(() => uiCopy.value.exportPanel[exportErrorKey.value] || '')
const exportingPackage = ref(false)
const scaleInput = ref(1)
const selectedChunkIndex = ref(null)
const {
  mode: splitMode, plane: cutPlane, settings: planeSettings, anchor: planeAnchor, planeParts, target: planeTarget,
  sourceTarget, pickingCutPoint, drawingCutLine, missedLine, placeLine, toggleLinePlacement, selectTarget: selectPlaneTarget, placePoint, resetPosition: centerPlane,
} = usePlaneEditor({ meshInfo, meshGeometry, chunks, selectedChunkIndex, scaleFactor })
const planeReady = computed(() => !!cutPlane.value && !drawingCutLine.value && !pickingCutPoint.value)
const planeConfig = computed(() => ({
  settings: planeSettings.value, parts: planeParts.value, target: planeTarget.value, picking: pickingCutPoint.value, anchor: planeAnchor.value,
  drawing: drawingCutLine.value, missedLine: missedLine.value, canUndo: canUndoCut.value,
  keySelected: chunks.value.some(p => p.index === selectedChunkIndex.value && p.isKey),
}))
const emptyList = []
const visibleChunks = computed(() => sourceTarget.value ? emptyList : previewChunks.value)
function setPlaneSetting(field, value) {
  planeSettings.value = { ...planeSettings.value, [field]: value }
}
function togglePointPlacement() {
  drawingCutLine.value = false
  missedLine.value = false
  pickingCutPoint.value = !pickingCutPoint.value
  if (pickingCutPoint.value && isMobile.value) threePreviewRef.value?.$el?.scrollIntoView({ block: 'center' })
}
const selectedPartIndex = computed(() => {
  const idx = selectedChunkIndex.value
  if (idx == null) return null
  const chunk = chunks.value.find(c => c.index === idx)
  return chunk && !chunk.isKey ? idx : null
})
const appTranslations = {
  en: {
    toggleTheme: 'Toggle light / dark theme',
    watertight: 'Watertight',
    awaitingMesh: 'Awaiting mesh',
    parts: 'parts',
    meshDetails: 'Mesh details',
    checkMesh: 'Check mesh',
    file: 'File',
    vertices: 'Vertices',
    faces: 'Faces',
    bounds: 'Bounds',
    scale: 'Scale',
    preview: '3D PREVIEW',
    previewOptimized: 'Optimized preview',
    previewQuality: 'Preview',
    previewFaces: 'preview faces',
    printFaces: 'print faces',
    canvasHint: 'DRAG TO ROTATE · SCROLL TO ZOOM',
    pickHint: 'Select a part · Drag to rotate',
    connectorDragTip: 'Drag to reposition connector',
    toggleLabels: 'Toggle part labels',
    working: 'Working…',
    progress: {
      loading: 'Loading file…',
      checking: 'Checking mesh…',
      repairing: 'Repairing mesh…',
      advancedRepairing: 'Running advanced repair…',
      splitting: 'Splitting mesh…',
      processing: 'Processing chunks…',
      analyzing: 'Analyzing connectors…',
      adding: 'Adding connectors…',
      updating: 'Updating connectors…',
    },
    repairDialog: {
      title: 'Mesh repair required',
      body: 'The mesh is not watertight and has been automatically repaired. Review the result below.',
      before: 'Before repair',
      after: 'After repair',
      faces: 'faces',
      verts: 'verts',
      acknowledge: 'Acknowledge',
    },
    errorDialog: {
      title: 'Cannot split mesh',
      body: 'The model has holes or gaps that could not be repaired automatically. Review the highlighted areas in the 3D view.',
      holes: 'boundary holes',
      edges: 'boundary edges',
      nonManifold: 'non-manifold edges',
      dismiss: 'Dismiss',
      viewProblem: 'View on model',
      tryAdvancedRepair: 'Try advanced repair (slower)',
      advancedRepairBody: 'This can take a few minutes on a badly broken mesh. You can cancel at any time.',
      advancedRepairRunning: 'Running advanced repair…',
      cancelRepair: 'Cancel',
      advancedRepairFailed: 'Advanced repair could not fix this mesh either. Try repairing it in your CAD or slicer before export.',
    },
    uploader: {
      title: 'Mesh file',
      watertight: 'Watertight',
      notWatertight: 'Not watertight',
      dropFile: 'Drop file here',
      uploadTitle: 'Upload an STL, 3MF, or OBJ file',
      uploadHint: 'Drag & drop a model with optional MTL and texture images, or click to browse',
      uploading: 'Loading...',
      fileTooLarge: 'File is too large. Maximum size is 200 MB.',
      selectStl: 'Select one model, plus optional OBJ material and texture images',
      replace: 'Replace file',
      objCompanionTitle: 'Does this OBJ have material files?',
      objCompanionHint: 'Add one MTL file and any texture images it references. They will be loaded together with the OBJ.',
      addObjCompanions: 'Add MTL / textures',
      continueWithoutMaterials: 'Continue without materials',
      selectObjCompanions: 'Select one MTL file and any referenced texture images.',
      loadedWatertight: 'Watertight mesh loaded',
      loadedNotWatertight: 'Mesh loaded · not watertight',
      verts: 'vertices',
      faces: 'faces',
    },
    partList: {
      title: 'Parts',
      total: 'total',
      empty: 'No parts yet. Upload and split a mesh.',
    },
    buildVolume: {
      title: 'Build volume',
      customManual: 'Custom (manual)',
    },
    scaleConfig: {
      title: 'Scale',
      presets: 'Scale presets',
    },
    splitConfig: {
      title: 'Split & connectors',
      part: 'part',
      parts: 'parts',
      connectors: 'Connectors',
      working: 'Working...',
      splitMesh: 'Split mesh',
      autoSplitLabel: 'Auto',
      plane: planeEnglish,
      splitMode: 'Split mode',
      buildVolumeMode: 'Build volume',
      featureMode: 'Feature',
      colorMode: 'Color',
      localOnly: 'Analyzed locally in your browser. Select a closed boundary before splitting.',
      boundaries: 'Detected boundaries',
      boundary: 'Boundary',
      noBoundaries: 'No safe closed boundaries detected yet.',
      connectorWarningTitle: 'No connector selected',
      connectorWarningBody: 'Printed parts may be difficult to align without connectors. Select Dowel, Mortise & Tenon, or Key unless you intentionally want plain cut faces.',
      connectorWarningCancel: 'Choose connector',
      connectorWarningConfirm: 'Split without connectors',
      connectorConfig: {
        reference: 'Reference',
        diameter: 'Diameter (mm)',
        depth: 'Depth (mm)',
        tenonWidth: 'Tenon width (mm)',
        tenonThickness: 'Tenon thickness (mm)',
        insertDepth: 'Insert depth (mm)',
        keyWidth: 'Key width (mm)',
        keyThickness: 'Key thickness (mm)',
        clearance: 'Clearance (mm)',
        perFace: 'Connectors per face',
        autoSize: 'Size alignment key automatically',
        alignmentOnly: 'PLA estimate · precise alignment only, not load-bearing.',
        types: {
          dowel: 'Dowel',
          mortise: 'Mortise & Tenon',
          key: 'Key',
          taper: 'Square taper',
          none: 'None',
        },
      },
    },
    exportPanel: {
      preparing: 'Preparing package...',
      downloadPackage: 'Download package (STL + PDF ZIP)',
      failed: 'Couldn’t create the package. Your split is still available. Try exporting again.',
      noPrintableParts: 'These parts could not be repaired for printing. Repair the source mesh and split it again.',
    },
    mobileActionBar: {
      splitMesh: 'Split',
      export: 'Export',
      preparing: 'Preparing package…',
      working: 'Working…',
    },
  },
  th: {
    toggleTheme: 'สลับธีมสว่าง / มืด',
    watertight: 'ปิดผิวสมบูรณ์',
    awaitingMesh: 'รอไฟล์',
    parts: 'ชิ้น',
    meshDetails: 'รายละเอียดเมช',
    checkMesh: 'ตรวจสอบเมช',
    file: 'ไฟล์',
    vertices: 'Vertices',
    faces: 'Triangles',
    bounds: 'ขนาด',
    scale: 'สเกล',
    preview: 'พรีวิว 3D',
    previewOptimized: 'พรีวิวแบบประหยัด',
    previewQuality: 'พรีวิว',
    previewFaces: 'Preview triangles',
    printFaces: 'Source triangles',
    canvasHint: 'ลากเพื่อหมุน · เลื่อนเพื่อซูม',
    pickHint: 'เลือกชิ้นงาน · ลากเพื่อหมุน',
    connectorDragTip: 'ลากเพื่อเลื่อนตำแหน่งตัวต่อ',
    toggleLabels: 'ซ่อน/แสดงป้ายชื่อชิ้นงาน',
    working: 'กำลังทำงาน…',
    progress: {
      loading: 'กำลังโหลดไฟล์…',
      checking: 'กำลังตรวจสอบเมช…',
      repairing: 'กำลังซ่อมเมช…',
      advancedRepairing: 'กำลังซ่อมแบบขั้นสูง…',
      splitting: 'กำลังแยกเมช…',
      processing: 'กำลังประมวลผลชิ้นงาน…',
      analyzing: 'กำลังวิเคราะห์ตำแหน่งตัวต่อ…',
      adding: 'กำลังเพิ่มตัวต่อ…',
      updating: 'กำลังอัปเดตตัวต่อ…',
    },
    repairDialog: {
      title: 'จำเป็นต้องซ่อมเมช',
      body: 'เมชไม่ปิดผิว ระบบได้ซ่อมอัตโนมัติแล้ว ตรวจสอบผลลัพธ์ด้านล่าง',
      before: 'ก่อนซ่อม',
      after: 'หลังซ่อม',
      faces: 'triangles',
      verts: 'vertices',
      acknowledge: 'ตกลง',
    },
    errorDialog: {
      title: 'ไม่สามารถตัดโมเดลได้',
      body: 'โมเดลมีรูหรือช่องว่างที่ไม่สามารถซ่อมโดยอัตโนมัติ ตรวจสอบพื้นที่ที่ไฮไลต์ในมุมมอง 3D',
      holes: 'รูขอบ',
      edges: 'ขอบรอยต่อ',
      nonManifold: 'ขอบที่ไม่ปิดผิว',
      dismiss: 'ปิด',
      viewProblem: 'ดูบนโมเดล',
      tryAdvancedRepair: 'ลองซ่อมแบบขั้นสูง (ช้ากว่า)',
      advancedRepairBody: 'อาจใช้เวลาหลายนาทีหากเมชเสียหายมาก ยกเลิกได้ทุกเมื่อ',
      advancedRepairRunning: 'กำลังซ่อมแบบขั้นสูง…',
      cancelRepair: 'ยกเลิก',
      advancedRepairFailed: 'การซ่อมแบบขั้นสูงไม่สามารถแก้ไขเมชนี้ได้ ลองซ่อมในโปรแกรม CAD หรือสไลเซอร์ก่อนส่งออก',
    },
    uploader: {
      title: 'ไฟล์เมช',
      watertight: 'ปิดผิวสมบูรณ์',
      notWatertight: 'เมชไม่ปิดผิว',
      dropFile: 'วางไฟล์ที่นี่',
      uploadTitle: 'อัปโหลดไฟล์ STL, 3MF หรือ OBJ',
      uploadHint: 'ลากโมเดล พร้อมไฟล์ MTL และ texture (ถ้ามี) มาวาง หรือคลิกเพื่อเลือกไฟล์',
      uploading: 'กำลังโหลด...',
      fileTooLarge: 'ไฟล์ใหญ่เกินไป ขนาดสูงสุด 200 MB',
      selectStl: 'เลือกโมเดลหนึ่งไฟล์ พร้อมไฟล์ MTL และ texture ของ OBJ (ถ้ามี)',
      nonWatertightWarning: 'เมซไม่ปิดผิว ระบบจะพยายามซ่อมอัตโนมัติก่อนแยกชิ้นงาน',
      replace: 'เปลี่ยนไฟล์',
      objCompanionTitle: 'ไฟล์ OBJ นี้มีไฟล์วัสดุหรือไม่?',
      objCompanionHint: 'เพิ่มไฟล์ MTL หนึ่งไฟล์ พร้อมไฟล์ texture ที่อ้างอิง ระบบจะโหลดพร้อมกับ OBJ',
      addObjCompanions: 'เพิ่ม MTL / texture',
      continueWithoutMaterials: 'ดำเนินการต่อโดยไม่มีวัสดุ',
      selectObjCompanions: 'เลือกไฟล์ MTL หนึ่งไฟล์ พร้อมไฟล์ texture ที่อ้างอิง',
      loadedWatertight: 'โหลดเมชแบบปิดผิวสมบูรณ์แล้ว',
      loadedNotWatertight: 'โหลดเมชแล้ว · ผิวไม่ปิดสมบูรณ์',
      verts: 'Vertices',
      faces: 'Triangles',
    },
    partList: {
      title: 'รายการชิ้นงาน',
      total: 'ทั้งหมด',
      empty: 'ยังไม่มีชิ้นงาน อัปโหลดและแยกเมชก่อน',
    },
    buildVolume: {
      title: 'ขนาดพื้นที่พิมพ์',
      customManual: 'กำหนดเอง',
    },
    scaleConfig: {
      title: 'ปรับขนาด',
      presets: 'ค่าปรับขนาดสำเร็จรูป',
    },
    splitConfig: {
      title: 'แยกชิ้นงานและตัวต่อ',
      part: 'ชิ้น',
      parts: 'ชิ้น',
      connectors: 'ตัวต่อ',
      working: 'กำลังทำงาน...',
      splitMesh: 'แยกเมช',
      autoSplitLabel: 'อัตโนมัติ',
      plane: planeThai,
      splitMode: 'วิธีแยก',
      buildVolumeMode: 'พื้นที่พิมพ์',
      featureMode: 'ขอบรูปทรง',
      colorMode: 'สี',
      localOnly: 'วิเคราะห์ภายในเบราว์เซอร์เท่านั้น เลือกขอบปิดก่อนแยก',
      boundaries: 'ขอบที่ตรวจพบ',
      boundary: 'ขอบ',
      noBoundaries: 'ยังไม่พบขอบปิดที่ปลอดภัย',
      connectorWarningTitle: 'ยังไม่ได้เลือกตัวต่อ',
      connectorWarningBody: 'ชิ้นงานที่พิมพ์แล้วอาจจัดแนวยากถ้าไม่มีตัวต่อ เลือกเดือยกลม เดือยสี่เหลี่ยม หรือคีย์ล็อก เว้นแต่ตั้งใจใช้หน้าตัดเรียบ',
      connectorWarningCancel: 'เลือกตัวต่อ',
      connectorWarningConfirm: 'แยกโดยไม่มีตัวต่อ',
      connectorConfig: {
        reference: 'ตัวอย่าง',
        diameter: 'เส้นผ่านศูนย์กลาง (มม.)',
        depth: 'ความลึก (มม.)',
        tenonWidth: 'ความกว้างเดือย (มม.)',
        tenonThickness: 'ความหนาเดือย (มม.)',
        insertDepth: 'ความลึกเสียบ (มม.)',
        keyWidth: 'ความกว้างคีย์ (มม.)',
        keyThickness: 'ความหนาคีย์ (มม.)',
        clearance: 'ระยะเผื่อ (มม.)',
        perFace: 'จำนวนตัวต่อต่อหน้า',
        autoSize: 'คำนวณขนาดคีย์จัดแนวอัตโนมัติ',
        alignmentOnly: 'ประเมินจาก PLA · ใช้จัดแนวเท่านั้น ไม่รับแรง',
        types: {
          dowel: 'เดือยกลม',
          mortise: 'เดือยสี่เหลี่ยม',
          key: 'คีย์ล็อก',
          taper: 'ปลั๊กสี่เหลี่ยมเรียว',
          none: 'ไม่ใช้ตัวต่อ',
        },
      },
    },
    exportPanel: {
      preparing: 'กำลังเตรียมแพ็กเกจ...',
      downloadPackage: 'ดาวน์โหลดแพ็กเกจ (STL + PDF ZIP)',
      failed: 'สร้างแพ็กเกจไม่สำเร็จ ชิ้นส่วนที่แบ่งไว้ยังอยู่ กรุณาลองส่งออกอีกครั้ง',
      noPrintableParts: 'ซ่อมชิ้นส่วนให้พร้อมพิมพ์ไม่ได้ กรุณาซ่อมโมเดลต้นฉบับแล้วแบ่งชิ้นส่วนอีกครั้ง',
    },
    mobileActionBar: {
      splitMesh: 'แยก',
      export: 'ส่งออก',
      preparing: 'กำลังเตรียมแพ็กเกจ…',
      working: 'กำลังทำงาน…',
    },
  },
}
const uiCopy = computed(() => appTranslations[locale.value] || appTranslations.en)
const planeFailure = ref('')
const cutError = computed(() => planeFailure.value === planeEnglish.missed ? uiCopy.value.splitConfig.plane.missed : planeFailure.value)
watch([cutPlane, splitMode], () => { planeFailure.value = '' })
const visibleError = computed(() => {
  // Whenever there are problem edges — load-time non-manifold failure or a
  // split-time error — NonManifoldErrorDialog is already showing the full
  // story (stats, a hint, and the opt-in advanced-repair action where
  // available). Duplicating the same message as plain text under the file
  // panel is pure redundancy, so suppress it there regardless of watertight
  // status. Errors unrelated to problem edges (e.g. an invalid file) still
  // show normally — they have nothing else explaining them.
  if (problemEdges.value.length > 0) return ''
  return exportError.value ? '' : error.value || ''
})
// When the mesh itself failed to become watertight at load (basic repair
// failed outright), the mesh genuinely cannot be split — dismissing the
// dialog would strand the user on a permanently disabled Split button with no
// path forward. They must continue with the opt-in advanced repair, or use
// "Replace file" to start over. A split-time-only error (the mesh loaded fine
// but something failed later, e.g. a scale-induced precision issue) isn't
// necessarily a dead end, so dismiss stays available there.
const canDismissProblemEdges = computed(() => meshInfo.value?.is_watertight !== false)
// A loaded mesh is splittable only once it is watertight. Load already attempts
// automatic repair, so a mesh that is still non-watertight is non-repairable —
// splitting it would just fail, so Split (and therefore Export) stay disabled.
const canSplitMesh = computed(() => !!meshInfo.value && !!meshInfo.value.is_watertight)
const previewFaceSummary = computed(() => {
  if (!previewInfo.value?.optimized) return ''
  return `${formatWhole(previewInfo.value.previewFaces)} / ${formatWhole(previewInfo.value.originalFaces)}`
})
const previewStatusTitle = computed(() => {
  if (!previewInfo.value?.optimized) return ''
  return `${formatWhole(previewInfo.value.previewFaces)} ${uiCopy.value.previewFaces}; ${formatWhole(previewInfo.value.originalFaces)} ${uiCopy.value.printFaces}`
})
const previewDims = computed(() => {
  const bounds = meshInfo.value?.bounds
  if (!bounds) return ''
  if (bounds.min && bounds.max) {
    return `${(bounds.max.x - bounds.min.x).toFixed(0)} × ${(bounds.max.y - bounds.min.y).toFixed(0)} × ${(bounds.max.z - bounds.min.z).toFixed(0)} mm`
  }
  if (Array.isArray(bounds)) return `${bounds.map((v) => Number(v).toFixed(0)).join(' × ')} mm`
  return ''
})

function resolveInitialLocale() {
  const queryLocale = new URLSearchParams(window.location.search).get('lang')
  if (['en', 'th'].includes(queryLocale)) {
    window.localStorage?.setItem('meshSplitterLocale', queryLocale)
    return queryLocale
  }
  if (pathLocale) return pathLocale
  const storedLocale = window.localStorage?.getItem('meshSplitterLocale')
  const browserLocale = navigator.language?.toLowerCase().startsWith('th') ? 'th' : 'en'
  return ['en', 'th'].includes(storedLocale) ? storedLocale : browserLocale
}

const theme = ref(resolveInitialTheme())
const isDark = computed(() => theme.value === 'dark')
// Dark theme swaps to the white wordmark so the logo stays legible on the dark header.
const logoUrl = computed(() => (isDark.value ? logoWordmarkWhite : logoWordmarkBlack))

function resolveInitialTheme() {
  const stored = window.localStorage?.getItem('meshSplitterTheme')
  if (stored === 'light' || stored === 'dark') return stored
  // Default to light (rather than following the OS) so first-time visitors —
  // especially on the marketing landing page — never land on dark by surprise.
  return 'light'
}

function toggleTheme() {
  theme.value = theme.value === 'dark' ? 'light' : 'dark'
}

watch(theme, (value) => {
  document.documentElement.classList.toggle('dark', value === 'dark')
  window.localStorage?.setItem('meshSplitterTheme', value)
}, { immediate: true })

function toggleLocale() {
  locale.value = locale.value === 'th' ? 'en' : 'th'
  window.localStorage?.setItem('meshSplitterLocale', locale.value)
  const url = new URL(window.location.href)
  if (showPublicLanding || canonicalPath === editorPath) {
    url.pathname = `${locale.value === 'th' ? '/th' : ''}${canonicalPath}`
  }
  url.searchParams.set('lang', locale.value)
  window.history.replaceState(window.history.state, '', url)
}

watch(locale, (language) => {
  document.documentElement.lang = language
  document.title = language === 'th'
    ? 'MeshSplitter — แบ่งโมเดล STL และ 3MF สำหรับพิมพ์ 3 มิติฟรี'
    : 'MeshSplitter — free STL and 3MF cutting for 3D printing'
  const description = document.querySelector('meta[name="description"]')
  if (language === 'th') {
    description?.setAttribute('content', 'แบ่งโมเดลให้พอดีกับพื้นที่พิมพ์ ลากเส้นตัด ตรวจดูชิ้นส่วน แล้วดาวน์โหลดไฟล์ STL พร้อมคู่มือประกอบได้ฟรี')
  } else {
    description?.setAttribute('content', 'Split a model to fit your 3D printer. Draw a cut, inspect the parts and download labeled STL files and an assembly guide for free.')
  }
  setProgressLabels(uiCopy.value.progress)
}, { immediate: true })

watch(meshInfo, (info) => {
  if (info && info.bounds) {
    divisions.value = calculateAutoDivisions(info.bounds, buildVolume.value)
    scaleInput.value = scaleFactor.value
  }
})

watch(buildVolume, (bv) => {
  if (meshInfo.value && meshInfo.value.bounds) {
    divisions.value = calculateAutoDivisions(meshInfo.value.bounds, bv)
  }
})

async function onUpload(files) {
  // If a file is dropped while a sample is opening, the user's upload wins.
  if (pendingGuideImport) await pendingGuideImport.catch(() => {})
  exportErrorKey.value = ''
  selectedChunkIndex.value = null
  await loadMesh(Array.isArray(files) ? files : [files])
}

function onScaleApply(value) {
  exportErrorKey.value = ''
  setScaleFactor(value)
}

async function onAnalyzeBoundaries(mode) {
  try {
    await analyzeSplitBoundaries(mode)
  } catch {
    // error is surfaced by the mesh processor
  }
}

async function onSplit(volume, gridDivisions, connectorConfig, splitOptions = { mode: 'build-volume' }) {
  if (splitting.value || loading.value || reapplyingConnectors.value || exportingPackage.value) return
  exportErrorKey.value = ''
  splitting.value = true
  await new Promise(r => setTimeout(r, 0))
  try {
    if (splitOptions.mode === 'plane') {
      const plane = cutPlane.value
      if (!planeReady.value) return
      const target = sourceTarget.value ? null : planeTarget.value
      const beforeCut = {
        target: planeTarget.value, settings: { ...planeSettings.value },
        anchor: planeAnchor.value ? { ...planeAnchor.value } : null,
      }
      if (!await cutWithPlane(plane, target, beforeCut)) return
      selectPlaneTarget(null)
      centerPlane()
    } else {
      const result = splitOptions.mode === 'build-volume'
        ? await split(volume, gridDivisions, connectorConfig)
        : await splitSelectedBoundary(connectorConfig)
      if (!result) return
    }
    selectedChunkIndex.value = null
  } catch (error) {
    if (splitOptions.mode === 'plane') {
      planeFailure.value = error.message
      if (isMobile.value) openSection.value = 'split'
    }
  } finally {
    splitting.value = false
  }
}

async function undoLastCut() {
  if (splitting.value || exportingPackage.value) return
  const saved = undoPlaneCut()
  if (!saved) return
  exportErrorKey.value = ''
  selectPlaneTarget(saved.target)
  centerPlane()
  await nextTick()
  planeSettings.value = saved.settings
  planeAnchor.value = saved.anchor
  planeFailure.value = ''
}

function onSelectChunk(index) {
  // Clicking the already-selected part again clears isolation and shows the
  // whole assembly at full opacity again (toggle behaviour).
  const hit = chunks.value.find(chunk => chunk.index === index)
  // The list and preview display loose alignment keys as one selectable group.
  const selected = hit?.isKey ? chunks.value.find(chunk => chunk.isKey).index : hit?.index ?? null
  const next = selectedChunkIndex.value === selected ? null : selected
  if (splitMode.value === 'plane' && planeParts.value.length) selectPlaneTarget(next)
  else selectedChunkIndex.value = next
}

function onConnectorDragStart(id) {
}

function onConnectorDragEnd(id, position) {
  if (splitMode.value === 'plane' || splitting.value || loading.value || exportingPackage.value) return
  updateConnectorPosition(id, position)
}

function frameToProblemEdges() {
  threePreviewRef.value?.frameToProblem()
}
function dismissProblemEdges() {
  clearProblemEdges()
}

function formatWhole(value) {
  return Number(value || 0).toLocaleString()
}

async function onExportPackage() {
  if (!chunks.value.length || !canSplitMesh.value || loading.value || splitting.value || reapplyingConnectors.value || exportingPackage.value) return
  exportingPackage.value = true
  exportErrorKey.value = ''
  try {
    const { blob, filename } = await buildExportPackage({ locale: locale.value })
    saveBlob(blob, filename)
  } catch (failure) {
    exportErrorKey.value = failure.code === 'NO_EXPORTABLE_PARTS' ? 'noPrintableParts' : 'failed'
  } finally {
    exportingPackage.value = false
  }
}
</script>
