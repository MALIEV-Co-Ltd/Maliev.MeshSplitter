<template>
  <div ref="container" class="preview-canvas" :class="{ 'drawing-cut-line': drawingCutLine }" @touchstart="onDrawingTouchStart">
    <span v-if="stroke" class="cut-stroke" :style="strokeStyle" aria-hidden="true"></span>
  </div>
</template>

<script setup>
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { planeFromViewportStroke } from '../mesh/viewportCut'
import { calculatePerspectiveFitDistance } from '../mesh/cameraFit'
import { createCadSurfaceMaterial } from '../mesh/cadMaterial'
import { resolvePreviewPixelRatio } from '../mesh/previewGeometry'
import { PART_COLORS as COLORS } from '../mesh/partColors'
import { calculateSafeZone } from '../mesh/splitPlanning'

const props = defineProps({
  chunks: { type: Array, default: () => [] },
  meshInfo: { type: Object, default: null },
  meshGeometry: { type: Object, default: null },
  buildVolume: { type: Array, default: () => [250, 250, 250] },
  divisions: { type: Array, default: () => [2, 2, 1] },
  upAxis: { type: String, default: 'Z' },
  selectedChunkIndex: { type: Number, default: null },
  drawingCutLine: { type: Boolean, default: false },
  pickingCutPoint: { type: Boolean, default: false },
  cutTargetIndex: { type: Number, default: null },
  previewInfo: { type: Object, default: null },
  isDark: { type: Boolean, default: false },
  connectorPositions: { type: Array, default: () => [] },
  reapplyingConnectors: { type: Boolean, default: false },
  showLabels: { type: Boolean, default: true },
  problemEdges: { type: Array, default: () => [] },
  boundaryCandidates: { type: Array, default: () => [] },
  selectedBoundaryId: { type: String, default: null },
  scaleFactor: { type: Number, default: 1 },
  cutPlane: { type: Object, default: null },
  showBuildPreview: { type: Boolean, default: true },
})

const emit = defineEmits(['select-chunk', 'cut-point', 'cut-line', 'cut-line-missed', 'cancel-cut-line', 'connector-drag-start', 'connector-drag-end'])

const container = ref(null)
// Non-selected parts fade well back so the isolated part clearly stands out.
const selectedOpacity = 0.06

let renderer, scene, camera, controls, meshGroup, connectorMarkers, gridOverlay, buildVolumeOverlay, grid, renderFrame, lastGridExtent = 0, isUnmounting = false
let ambientLight, keyLight, fillLight, rimLight
let axisLines
let problemEdgeOverlay = null
let boundaryOverlay = null
let cutPlaneOverlay = null
// Bounding sphere of whatever the camera is currently framing. Used to keep the
// near/far clipping planes sized to the model as the user zooms, so the mesh
// never disappears at the extremes of the dolly range (which has no min/max).
let framedSphere = null
let userAdjustedCamera = false

// Connector drag state
let dragConnector = null
const dragPlane = new THREE.Plane()
const dragOffset = new THREE.Vector3()
let dragPointerId = null
let tap = null
const stroke = ref(null)
const strokeStyle = computed(() => {
  const { start, end } = stroke.value
  const dx = end.x - start.x
  const dy = end.y - start.y
  return {
    left: start.x + 'px', top: start.y + 'px', width: Math.hypot(dx, dy) + 'px',
    transform: 'rotate(' + Math.atan2(dy, dx) + 'rad)',
  }
})
const raycaster = new THREE.Raycaster()
const pointer = new THREE.Vector2()
let markerAnimId = null
const CONNECTOR_MARKER_COLORS = {
  dowel: 0x00e5ff,
  mortise: 0xff6b35,
  key: 0xffd700,
}

function sceneBackground() {
  return props.isDark ? 0x161b26 : 0xffffff
}
function gridColors() {
  return props.isDark ? { main: 0x3a4760, sub: 0x262e3d } : { main: 0x8fb4e8, sub: 0xe5e9ee }
}
// The dark-slate line that reads fine on a white canvas all but disappears
// against the dark-mode background, so the cut-plane preview needs its own
// lighter color when the canvas is dark.
function splitPlaneColor() {
  return props.isDark ? { color: 0x9fb3d1, opacity: 0.6 } : { color: 0x2f3338, opacity: 0.55 }
}
// A white background already bounces plenty of fill light onto the model, so
// the light-mode rig leans on a stronger key light for shape contrast. A dark
// background gives none of that bounce, so dark mode compensates with more
// ambient/fill or the model reads as a flat silhouette.
function lightingPreset() {
  return props.isDark
    ? { ambient: 0.48, key: 1.05, fill: 0.35, rim: 0.45 }
    : { ambient: 0.32, key: 0.95, fill: 0.28, rim: 0.18 }
}

function initScene() {
  scene = new THREE.Scene()
  scene.background = new THREE.Color(sceneBackground())
  const { ambient, key, fill, rim } = lightingPreset()
  ambientLight = new THREE.AmbientLight(0xffffff, ambient)
  scene.add(ambientLight)
  keyLight = new THREE.DirectionalLight(0xffffff, key)
  keyLight.position.set(1.1, 1.8, 1.35)
  scene.add(keyLight)
  fillLight = new THREE.DirectionalLight(0xffffff, fill)
  fillLight.position.set(-1.2, -0.45, 0.8)
  scene.add(fillLight)
  rimLight = new THREE.DirectionalLight(0xffffff, rim)
  rimLight.position.set(-0.3, 0.6, -1.5)
  scene.add(rimLight)
}

// The floor grid is rebuilt to always extend well past whatever is on screen —
// a fixed 500mm grid disappears entirely inside a larger model.
function setGrid(maxExtent) {
  if (grid) {
    scene.remove(grid)
    grid.geometry?.dispose()
    grid.material?.dispose()
    grid = null
  }
  lastGridExtent = Number(maxExtent) || 0
  const span = Math.max(50, lastGridExtent)
  const size = Math.ceil((span * 1.6) / 100) * 100
  const divisions = Math.max(8, size / 50)
  const colors = gridColors()
  grid = new THREE.GridHelper(size, divisions, colors.main, colors.sub)
  if (props.upAxis === 'Z') grid.rotation.x = -Math.PI / 2
  grid.renderOrder = -1
  scene.add(grid)
  setAxisLines(size * 0.5)
}

function maxBoxExtent(box) {
  const size = new THREE.Vector3()
  box.getSize(size)
  return Math.max(size.x, size.y, size.z)
}

function initRenderer() {
  const el = container.value
  // logarithmicDepthBuffer: adjacent split chunks share an exact cut-plane
  // face, which standard linear depth precision can't reliably resolve —
  // shows up as off-color slivers flickering at the seam between parts.
  renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true })
  applyPixelRatio()
  renderer.setSize(el.clientWidth, el.clientHeight)
  el.appendChild(renderer.domElement)
}

function applyPixelRatio() {
  if (!renderer) return
  renderer.setPixelRatio(resolvePreviewPixelRatio({
    optimized: Boolean(props.previewInfo?.optimized),
    devicePixelRatio: window.devicePixelRatio,
  }))
}

function initCamera() {
  const el = container.value
  camera = new THREE.PerspectiveCamera(45, el.clientWidth / el.clientHeight, 0.1, 10000)
  if (props.upAxis === 'Z') camera.up.set(0, 0, 1)
}

function initControls() {
  controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = false
  controls.addEventListener('change', onControlsChange)
}

function onControlsChange() {
  userAdjustedCamera = true
  updateClippingPlanes()
  requestRender()
}

function disposeGroup(group) {
  if (!group) return
  group.children.forEach((c) => {
    if (c.isMesh || c.isLine) {
      c.geometry?.dispose()
      c.material?.dispose()
    } else if (c.isSprite) {
      c.material?.map?.dispose()
      c.material?.dispose()
    }
  })
  scene?.remove(group)
  requestRender()
}

function clearScene() {
  tap = null
  stopStroke()
  if (dragConnector) finishConnectorDrag(false)
  disposeGroup(meshGroup)
  meshGroup = null
  if (axisLines) {
    scene.remove(axisLines)
    axisLines.children.forEach((c) => {
      c.geometry?.dispose()
      c.material?.dispose()
    })
    axisLines = null
  }
  if (gridOverlay) {
    gridOverlay = null
  }
  if (buildVolumeOverlay) {
    disposeGroup(buildVolumeOverlay)
    buildVolumeOverlay = null
  }
  if (connectorMarkers) {
    stopConnectorAnimation()
    scene.remove(connectorMarkers)
    connectorMarkers.children.forEach((c) => {
      c.geometry?.dispose()
      c.material?.dispose()
    })
    connectorMarkers = null
  }
  requestRender()
}

function showEmptyScene() {
  setGrid(0)
  const dist = 400
  const direction = props.upAxis === 'Z'
    ? new THREE.Vector3(0.75, 0.62, 0.62)
    : new THREE.Vector3(0.7, 0.5, 1)
  camera.position.copy(direction.normalize().multiplyScalar(dist))
  camera.lookAt(0, 0, 0)
  framedSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), dist)
  updateClippingPlanes()
  controls.target.set(0, 0, 0)
  controls.update()
  userAdjustedCamera = false
  requestRender()
}

function buildMeshes(chunks) {
  clearScene()
  if (!chunks || chunks.length === 0) return
  meshGroup = new THREE.Group()
  const box = new THREE.Box3()
  const labels = []
  chunks.forEach((chunk, i) => {
    if (!chunk.geometry) return
    const geom = chunk.geometry.clone()
    const color = chunk.color || COLORS[i % COLORS.length]
    const mesh = new THREE.Mesh(geom, createCadSurfaceMaterial(color))
    mesh.userData.chunkIndex = chunk.index
    meshGroup.add(mesh)
    box.expandByObject(mesh)
    labels.push({ text: chunk.label || `P${i + 1}`, position: chunk.centroid || computeGeometryCenter(geom), color, chunkIndex: chunk.index, isKey: Boolean(chunk.isKey) })
  })
  if (meshGroup.children.length === 0) return
  // Labels sized off the model so they stay readable on large assemblies. Key
  // pieces get no floating label — they're tiny and the part list already names
  // them, so a "Key" tag just clutters the model.
  const labelScale = labelScaleForBox(box)
  labels.forEach((l) => {
    if (l.isKey) return
    const sprite = createLabelSprite(l.text, l.position, l.color, labelScale)
    sprite.userData.isLabel = true
    sprite.userData.chunkIndex = l.chunkIndex
    meshGroup.add(sprite)
  })
  scene.add(meshGroup)
  setGrid(maxBoxExtent(box))
  applyChunkVisibility(props.selectedChunkIndex)
  applyLabelVisibility(props.selectedChunkIndex)
  requestRender()
}

function labelScaleForBox(box) {
  const size = new THREE.Vector3()
  box.getSize(size)
  const w = THREE.MathUtils.clamp(size.length() * 0.12, 30, 600)
  return { w, h: w * 0.375 }
}

function applyChunkVisibility(selectedChunkIndex) {
  if (!meshGroup || !props.chunks.length) return
  const hasSelection = selectedChunkIndex !== null
  const selectedChunk = hasSelection ? props.chunks.find(c => c.index === selectedChunkIndex) : null
  const isKeySelected = selectedChunk?.isKey === true

  meshGroup.children.forEach((child) => {
    if (!child.isMesh) return
    const isSelected = !hasSelection ||
      (isKeySelected
        ? props.chunks.find(c => c.index === child.userData.chunkIndex)?.isKey === true
        : selectedChunkIndex === child.userData.chunkIndex)
    // Selected (or "no selection" = everything) renders as a normal opaque
    // solid; only the non-selected parts fade out, so the active part is
    // never blended/occluded by overlapping transparent geometry.
    child.material.transparent = hasSelection && !isSelected
    child.material.opacity = isSelected ? 1 : selectedOpacity
    child.material.depthWrite = isSelected
    child.material.needsUpdate = true
    child.renderOrder = isSelected ? 0 : 1
  })
  requestRender()
}

// Per-part labels bury the model once there's more than a couple of parts,
// and the part list panel already names every part, so the 3D label only
// needs to appear for whichever part the customer has isolated.
function applyLabelVisibility(selectedChunkIndex) {
  if (!meshGroup) return
  const hasSelection = selectedChunkIndex !== null
  const selectedChunk = hasSelection ? props.chunks.find(c => c.index === selectedChunkIndex) : null
  const isKeySelected = selectedChunk?.isKey === true

  meshGroup.children.forEach((sprite) => {
    if (!sprite.userData?.isLabel) return
    sprite.visible = props.showLabels && hasSelection &&
      (isKeySelected
        ? props.chunks.find(c => c.index === sprite.userData.chunkIndex)?.isKey === true
        : sprite.userData.chunkIndex === selectedChunkIndex)
  })
  requestRender()
}

function computeGeometryCenter(geometry) {
  geometry.computeBoundingBox()
  return geometry.boundingBox.getCenter(new THREE.Vector3())
}

function createLabelSprite(label, position, color, scale = { w: 48, h: 18 }) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 192
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = 'rgba(38, 38, 38, 0.92)'
  roundRect(ctx, 24, 28, 464, 136, 22)
  ctx.fill()
  ctx.strokeStyle = `#${new THREE.Color(color).getHexString()}`
  ctx.lineWidth = 12
  roundRect(ctx, 24, 28, 464, 136, 22)
  ctx.stroke()
  ctx.fillStyle = '#ffffff'
  ctx.font = '700 64px Arial'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, 256, 100, 430)

  const texture = new THREE.CanvasTexture(canvas)
  texture.anisotropy = renderer?.capabilities?.getMaxAnisotropy?.() ?? 1
  const material = new THREE.SpriteMaterial({ map: texture, depthTest: false, depthWrite: false })
  const sprite = new THREE.Sprite(material)
  sprite.position.copy(position)
  sprite.position.z += scale.h * 0.7
  sprite.scale.set(scale.w, scale.h, 1)
  sprite.renderOrder = 10
  return sprite
}

function roundRect(ctx, x, y, width, height, radius) {
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + width - radius, y)
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius)
  ctx.lineTo(x + width, y + height - radius)
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height)
  ctx.lineTo(x + radius, y + height)
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius)
  ctx.lineTo(x, y + radius)
  ctx.quadraticCurveTo(x, y, x + radius, y)
  ctx.closePath()
}

function showOriginal(geometry, divisions, preserveUserView = false) {
  clearScene()
  if (!geometry) return
  meshGroup = new THREE.Group()
  const geom = geometry.clone()
  const hasVertexColors = Boolean(geom.attributes.color)
  const mat = createCadSurfaceMaterial(hasVertexColors ? 0xffffff : 0xc0c0c0, { vertexColors: hasVertexColors })
  const mesh = new THREE.Mesh(geom, mat)
  meshGroup.add(mesh)
  scene.add(meshGroup)
  if (props.showBuildPreview) drawGridOverlay(geometry, divisions)
  if (gridOverlay) {
    scene.remove(gridOverlay)
    meshGroup.add(gridOverlay)
  }
  meshGroup.scale.set(props.scaleFactor, props.scaleFactor, props.scaleFactor)
  const box = new THREE.Box3().expandByObject(meshGroup)
  // The build-volume + support-safe-zone box only makes sense when the whole
  // model fits a single build volume (1x1x1). Once it has to be split, a lone
  // box floating inside a larger model reads as broken — the cut planes above
  // are the split preview, and the safe margin is already baked into how many
  // cuts there are.
  const singleCell = !divisions || divisions.every((d) => Number(d) <= 1)
  if (singleCell && props.showBuildPreview) {
    drawBuildVolume(props.buildVolume)
    if (buildVolumeOverlay) {
      buildVolumeOverlay.updateMatrixWorld(true)
      box.expandByObject(buildVolumeOverlay)
    }
  }
  setGrid(maxBoxExtent(box))
  if (preserveUserView && userAdjustedCamera) {
    framedSphere = box.getBoundingSphere(new THREE.Sphere())
    updateClippingPlanes()
  } else {
    fitCamera(box)
  }
  requestRender()
}

// Build-volume envelope plus the support-clearance safe zone. The mesh is
// centered on X/Y with its base on z=0, so the box is drawn the same way: the
// outer wireframe is the printer build volume, the inner wireframe is the
// printable safe zone, and the translucent grey band between them marks the
// X/Y clearance reserved for support material, brims, and skirts.
function drawBuildVolume(buildVolume) {
  if (buildVolumeOverlay) {
    disposeGroup(buildVolumeOverlay)
    buildVolumeOverlay = null
  }
  if (!buildVolume) return

  const { outer, inner, margin } = calculateSafeZone(buildVolume)
  const [bx, by, bz] = outer.map(Number)
  const [ix, iy] = inner.map(Number)
  if (![bx, by, bz].every((n) => Number.isFinite(n) && n > 0)) return

  buildVolumeOverlay = new THREE.Group()
  addWireBox(buildVolumeOverlay, bx, by, bz, 0x64748b, 0.85)

  if (margin > 0 && ix > 0 && iy > 0) {
    addWireBox(buildVolumeOverlay, ix, iy, bz, 0x3b82f6, 0.65)
    const bandMaterial = new THREE.MeshBasicMaterial({
      color: 0x94a3b8,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    const slabs = [
      { w: margin, d: by, x: (bx - margin) / 2, y: 0 },
      { w: margin, d: by, x: -(bx - margin) / 2, y: 0 },
      { w: ix, d: margin, x: 0, y: (by - margin) / 2 },
      { w: ix, d: margin, x: 0, y: -(by - margin) / 2 },
    ]
    slabs.forEach(({ w, d, x, y }) => {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(w, d, bz), bandMaterial)
      slab.position.set(x, y, bz / 2)
      slab.renderOrder = 2
      buildVolumeOverlay.add(slab)
    })
  }

  scene.add(buildVolumeOverlay)
}

function addWireBox(group, width, depth, height, color, opacity) {
  const box = new THREE.BoxGeometry(width, depth, height)
  const edges = new THREE.EdgesGeometry(box)
  const line = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color, transparent: true, opacity }))
  line.position.set(0, 0, height / 2)
  group.add(line)
  box.dispose()
}

function drawGridOverlay(geometry, divisions) {
  if (gridOverlay) {
    scene.remove(gridOverlay)
    gridOverlay = null
  }
  if (!geometry || !divisions) return
  const [dx, dy, dz] = divisions
  if (dx < 2 && dy < 2 && dz < 2) return

  geometry.computeBoundingBox()
  const bb = geometry.boundingBox
  const center = new THREE.Vector3().copy(bb.min).add(bb.max).multiplyScalar(0.5)
  const size = new THREE.Vector3().copy(bb.max).sub(bb.min)

  gridOverlay = new THREE.Group()
  const { color, opacity } = splitPlaneColor()
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity })

  function drawPlane(axis, pos) {
    const w = axis === 0 ? 0.01 : size.x
    const h = axis === 1 ? 0.01 : size.y
    const d = axis === 2 ? 0.01 : size.z
    const geo = new THREE.BoxGeometry(w || 0.01, h || 0.01, d || 0.01)
    const edges = new THREE.EdgesGeometry(geo)
    const line = new THREE.LineSegments(edges, mat)
    const p = new THREE.Vector3(
      axis === 0 ? pos : center.x,
      axis === 1 ? pos : center.y,
      axis === 2 ? pos : center.z,
    )
    line.position.copy(p)
    gridOverlay.add(line)
    geo.dispose()
  }

  const start = new THREE.Vector3().copy(bb.min)
  for (let ix = 1; ix < dx; ix++) {
    drawPlane(0, start.x + size.x * ix / dx)
  }
  for (let iy = 1; iy < dy; iy++) {
    drawPlane(1, start.y + size.y * iy / dy)
  }
  for (let iz = 1; iz < dz; iz++) {
    drawPlane(2, start.z + size.z * iz / dz)
  }

  if (gridOverlay.children.length > 0) {
    scene.add(gridOverlay)
  }
}

function fitCamera(box) {
  if (box.isEmpty()) return
  const sphere = new THREE.Sphere()
  box.getBoundingSphere(sphere)
  const center = sphere.center
  const radius = Math.max(sphere.radius, 1)
  const dist = calculatePerspectiveFitDistance(box, camera.fov, camera.aspect, 1.45)
  const direction = props.upAxis === 'Z'
    ? new THREE.Vector3(0.75, 0.62, 0.62)
    : new THREE.Vector3(0.7, 0.5, 1)

  camera.position.copy(center).addScaledVector(direction.normalize(), dist)
  framedSphere = new THREE.Sphere(center.clone(), radius)
  updateClippingPlanes()
  controls.target.copy(center)
  controls.update()
  userAdjustedCamera = false
  requestRender()
}

// Recompute near/far from the camera's current distance to the framed model so
// it stays inside the frustum at any zoom level. Called on every controls change
// because OrbitControls has no dolly limits — without this, zooming out pushes
// the mesh past a fixed far plane and it vanishes.
function updateClippingPlanes() {
  if (!camera || !framedSphere) return
  const d = camera.position.distanceTo(framedSphere.center)
  const r = Math.max(framedSphere.radius, 1)
  camera.near = Math.max(d - r * 2, r * 0.01, 0.01)
  camera.far = d + r * 4
  camera.updateProjectionMatrix()
}

function renderScene() {
  if (!renderer || !scene || !camera) return
  renderer.render(scene, camera)
}

function requestRender() {
  if (isUnmounting) return
  if (renderFrame) return
  renderFrame = requestAnimationFrame(() => {
    renderFrame = null
    renderScene()
  })
}

function setAxisLines(extent) {
  if (axisLines) {
    scene.remove(axisLines)
    axisLines.children.forEach((c) => {
      c.geometry?.dispose()
      c.material?.dispose()
    })
    axisLines = null
  }
  if (!extent || extent <= 0) return
  const half = extent
  axisLines = new THREE.Group()
  const redMat = new THREE.LineBasicMaterial({ color: 0xff4444 })
  const greenMat = new THREE.LineBasicMaterial({ color: 0x44cc44 })
  const blueMat = new THREE.LineBasicMaterial({ color: 0x4488ff })
  const xGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-half, 0, 0),
    new THREE.Vector3(half, 0, 0),
  ])
  const yGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, -half, 0),
    new THREE.Vector3(0, half, 0),
  ])
  const zGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, -half),
    new THREE.Vector3(0, 0, half),
  ])
  axisLines.add(new THREE.Line(xGeo, redMat))
  axisLines.add(new THREE.Line(yGeo, greenMat))
  axisLines.renderOrder = 0
  scene.add(axisLines)
}

function buildConnectorMarkers(positions) {
  if (connectorMarkers) {
    stopConnectorAnimation()
    scene.remove(connectorMarkers)
    connectorMarkers.children.forEach((c) => {
      c.geometry?.dispose()
      c.material?.dispose()
    })
    connectorMarkers = null
  }
  if (!positions || positions.length === 0) return
  const selectedChunk = props.selectedChunkIndex != null ? props.chunks.find(c => c.index === props.selectedChunkIndex) : null
  const isKeySelected = selectedChunk?.isKey === true
  const filtered = props.selectedChunkIndex != null && !isKeySelected
    ? positions.filter((e) => e.chunkA === props.selectedChunkIndex || e.chunkB === props.selectedChunkIndex)
    : []
  if (filtered.length === 0) return
  connectorMarkers = new THREE.Group()
  for (const entry of filtered) {
    const pos = new THREE.Vector3(entry.position.x, entry.position.y, entry.position.z)
    const normal = new THREE.Vector3()
    normal.setComponent(entry.axis, entry.plane > 0 ? 1 : -1)
    const markerPos = pos.clone().add(normal.clone().multiplyScalar(getMarkerOffset(entry)))
    const color = CONNECTOR_MARKER_COLORS[entry.type] || 0x00e5ff
    const baseRadius = Math.max(entry.radius * 0.7, 2.5)
    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(1, 12, 12),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false, depthTest: false }),
    )
    marker.position.copy(markerPos)
    marker.scale.setScalar(baseRadius)
    marker.renderOrder = 999
    marker.userData.connectorId = entry.id
    marker.userData.isConnectorMarker = true
    marker.userData.baseRadius = baseRadius
    marker.userData.originalColor = color
    marker.userData.lastValidPos = pos.clone()
    connectorMarkers.add(marker)
  }
  scene.add(connectorMarkers)
  startConnectorAnimation()
}

function startConnectorAnimation() {
  if (markerAnimId) return
  function tick() {
    if (!connectorMarkers || !scene) {
      markerAnimId = null
      return
    }
    const phase = Date.now() * 0.003
    connectorMarkers.children.forEach((marker) => {
      if (!marker.userData.isConnectorMarker) return
      const pulse = 1 + Math.sin(phase) * 0.15
      const s = marker.userData.baseRadius * pulse
      marker.scale.setScalar(s)
    })
    renderScene()
    markerAnimId = requestAnimationFrame(tick)
  }
  markerAnimId = requestAnimationFrame(tick)
}

function stopConnectorAnimation() {
  if (markerAnimId != null) {
    cancelAnimationFrame(markerAnimId)
    markerAnimId = null
  }
}

function getMarkerOffset(entry) {
  return 1.5
}

function setPointerRay(event) {
  const rect = renderer.domElement.getBoundingClientRect()
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1
  camera.updateMatrixWorld()
  raycaster.setFromCamera(pointer, camera)
}

function modelSurfaces(restrictToTarget) {
  // Direct mesh children are the original model or its displayed pieces.
  return meshGroup?.children.filter(child => child.isMesh && child.visible &&
    (!restrictToTarget || !props.chunks.length || child.userData.chunkIndex === props.cutTargetIndex)) ?? []
}

function strokePixel(event) {
  const bounds = renderer.domElement.getBoundingClientRect()
  return { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
}

function stopStroke() {
  if (!stroke.value) return
  const id = stroke.value.id
  stroke.value = null
  controls.enabled = true
  if (renderer.domElement.hasPointerCapture(id)) renderer.domElement.releasePointerCapture(id)
}

function finishStroke(event) {
  const start = stroke.value.start
  const end = strokePixel(event)
  stopStroke()
  if (Math.hypot(end.x - start.x, end.y - start.y) < 8) return
  const { width, height } = renderer.domElement.getBoundingClientRect()
  const ndc = p => new THREE.Vector2(2 * p.x / width - 1, 1 - 2 * p.y / height)
  const plane = planeFromViewportStroke(camera, modelSurfaces(true), ndc(start), ndc(end))
  if (plane) emit('cut-line', plane)
  else emit('cut-line-missed')
}

function onDrawingTouchStart(event) {
  // Claim the native swipe as well as its pointer events. Otherwise mobile
  // browsers may consume the next tap on the Cut button to stop a gesture.
  if (props.drawingCutLine && event.cancelable) event.preventDefault()
}

function onDrawKeydown(event) {
  if (event.key !== 'Escape' || !props.drawingCutLine) return
  stopStroke()
  emit('cancel-cut-line')
  event.preventDefault()
}

watch(() => props.drawingCutLine, active => {
  if (!active) stopStroke()
})

function pickSurface(event) {
  if (!meshGroup || (!props.chunks.length && !props.pickingCutPoint)) return
  setPointerRay(event)
  if (Math.abs(pointer.x) > 1 || Math.abs(pointer.y) > 1) return
  meshGroup.updateMatrixWorld(true)
  const [hit] = raycaster.intersectObjects(modelSurfaces(props.pickingCutPoint), false)
  if (props.pickingCutPoint) {
    if (hit) {
      const { x, y, z } = hit.point
      emit('cut-point', { x, y, z })
    }
  } else {
    emit('select-chunk', hit?.object.userData.chunkIndex ?? null)
  }
}

function onPointerDown(event) {
  if (!event.isPrimary || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
    tap = null
    if (stroke.value) stopStroke()
    if (dragConnector) finishConnectorDrag(false)
    return
  }
  if (props.reapplyingConnectors) return
  if (props.drawingCutLine) {
    const start = strokePixel(event)
    stroke.value = { id: event.pointerId, start, end: start }
    controls.enabled = false
    renderer.domElement.setPointerCapture(event.pointerId)
    event.preventDefault()
    return
  }
  tap = { id: event.pointerId, x: event.clientX, y: event.clientY, tolerance: event.pointerType === 'touch' ? 8 : 4 }

  if (props.pickingCutPoint || !connectorMarkers) return
  setPointerRay(event)
  connectorMarkers.updateMatrixWorld(true)
  const [hit] = raycaster.intersectObjects(connectorMarkers.children, false)
  if (!hit) return
  const entry = props.connectorPositions.find(e => e.id === hit.object.userData.connectorId)
  if (!entry) return
  tap = null
  const pos = new THREE.Vector3(entry.position.x, entry.position.y, entry.position.z)
  const normal = new THREE.Vector3().setComponent(entry.axis, 1)
  dragPlane.setFromNormalAndCoplanarPoint(normal, pos)
  const planeIntersect = raycaster.ray.intersectPlane(dragPlane, new THREE.Vector3())
  if (!planeIntersect) return
  dragOffset.copy(pos).sub(planeIntersect)
  dragConnector = entry
  dragPointerId = event.pointerId
  controls.enabled = false
  renderer.domElement.setPointerCapture(event.pointerId)
  renderer.domElement.style.cursor = 'grabbing'
  emit('connector-drag-start', entry.id)
  event.preventDefault()
}

function checkTapMovement(event) {
  if (tap?.id === event.pointerId && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > tap.tolerance) {
    tap = null
  }
}

function onPointerMove(event) {
  if (stroke.value?.id === event.pointerId) {
    stroke.value.end = strokePixel(event)
    return
  }
  checkTapMovement(event)
  if (!dragConnector || event.pointerId !== dragPointerId) return
  setPointerRay(event)
  const planeIntersect = raycaster.ray.intersectPlane(dragPlane, new THREE.Vector3())
  if (!planeIntersect) return
  const rawPos = planeIntersect.add(dragOffset)
  const clampedPos = clampToFaceBounds(rawPos, dragConnector)
  const marker = connectorMarkers?.children.find(
    (c) => c.userData.connectorId === dragConnector.id,
  )
  if (!marker) return
  const valid = isConnectorPositionValid(clampedPos, dragConnector)
  if (!valid) {
    marker.material.color.setHex(0xff3333)
    marker.material.opacity = 0.5
    requestRender()
    return
  }
  const normal = new THREE.Vector3()
  normal.setComponent(dragConnector.axis, dragConnector.plane > 0 ? 1 : -1)
  marker.position.copy(clampedPos).add(normal.clone().multiplyScalar(getMarkerOffset(dragConnector)))
  marker.material.color.setHex(marker.userData.originalColor)
  marker.material.opacity = 0.85
  marker.userData.lastValidPos = clampedPos.clone()
  requestRender()
}

function finishConnectorDrag(commit) {
  const entry = dragConnector
  const pointerId = dragPointerId
  dragConnector = null
  dragPointerId = null
  controls.enabled = true
  const canvas = renderer.domElement
  canvas.style.cursor = ''
  if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId)
  const marker = connectorMarkers?.children.find(c => c.userData.connectorId === entry.id)
  const pos = marker?.userData.lastValidPos
  const moved = pos && (pos.x !== entry.position.x || pos.y !== entry.position.y || pos.z !== entry.position.z)
  if (commit && moved) emit('connector-drag-end', entry.id, { x: pos.x, y: pos.y, z: pos.z })
  // The processor checks wall thickness as well as face bounds. Use its
  // accepted position after release, including when it rejects the preview.
  buildConnectorMarkers(props.connectorPositions)
}

function onPointerUp(event) {
  if (stroke.value?.id === event.pointerId) {
    finishStroke(event)
    return
  }
  if (dragConnector && event.pointerId === dragPointerId) {
    finishConnectorDrag(true)
    return
  }
  checkTapMovement(event)
  if (tap?.id !== event.pointerId) return
  tap = null
  if (!props.reapplyingConnectors) pickSurface(event)
}

function onPointerCancel(event) {
  if (stroke.value?.id === event.pointerId) stopStroke()
  if (tap?.id === event.pointerId) tap = null
  if (dragConnector && event.pointerId === dragPointerId) finishConnectorDrag(false)
}

function clampToFaceBounds(position, entry) {
  const clamped = position.clone()
  const { faceBounds, otherAxes } = entry
  if (faceBounds) {
    clamped.setComponent(
      otherAxes[0],
      THREE.MathUtils.clamp(position.getComponent(otherAxes[0]), faceBounds.minA, faceBounds.maxA),
    )
    clamped.setComponent(
      otherAxes[1],
      THREE.MathUtils.clamp(position.getComponent(otherAxes[1]), faceBounds.minB, faceBounds.maxB),
    )
  }
  clamped.setComponent(entry.axis, entry.plane)
  return clamped
}

function isConnectorPositionValid(position, entry) {
  const { faceBounds, otherAxes, radius } = entry
  if (!faceBounds) return true
  const margin = Math.max(radius * 0.8, 1)
  const u = position.getComponent(otherAxes[0])
  const v = position.getComponent(otherAxes[1])
  if (u - faceBounds.minA < margin || faceBounds.maxA - u < margin) return false
  if (v - faceBounds.minB < margin || faceBounds.maxB - v < margin) return false
  return true
}

// A live window drag fires the native 'resize' event far faster than once per
// frame, and each call below does a real WebGL framebuffer resize (renderer.
// setSize) — collapsing bursts to one update per animation frame keeps a drag
// smooth instead of queuing a backlog of full resize+render passes. This
// matters more when the main thread also has other work competing for time
// (e.g. a voxel repair worker saturating a CPU core), where the uncollapsed
// per-event cost is far more likely to be visibly felt.
let resizeFrame = null
let resizeObserver
function onResize() {
  if (resizeFrame) return
  resizeFrame = requestAnimationFrame(() => {
    resizeFrame = null
    if (!container.value || !renderer || !camera) return
    const w = container.value.clientWidth
    const h = container.value.clientHeight
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    applyPixelRatio()
    renderer.setSize(w, h)
    requestRender()
  })
}

onMounted(() => {
  initScene()
  initRenderer()
  initCamera()
  initControls()
  if (!props.meshGeometry) showEmptyScene()
  drawCutPlane()
  requestRender()
  window.addEventListener('resize', onResize)
  resizeObserver = new ResizeObserver(onResize)
  resizeObserver.observe(container.value)
  // Capture lets a connector claim the pointer before OrbitControls begins rotating.
  renderer.domElement.addEventListener('pointerdown', onPointerDown, true)
  renderer.domElement.addEventListener('lostpointercapture', onPointerCancel)
  window.addEventListener('pointercancel', onPointerCancel)
  window.addEventListener('pointermove', onPointerMove)
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('keydown', onDrawKeydown)
})

onBeforeUnmount(() => {
  isUnmounting = true
  stopConnectorAnimation()
  window.removeEventListener('resize', onResize)
  resizeObserver.disconnect()
  renderer.domElement.removeEventListener('pointerdown', onPointerDown, true)
  renderer.domElement.removeEventListener('lostpointercapture', onPointerCancel)
  window.removeEventListener('pointercancel', onPointerCancel)
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('pointerup', onPointerUp)
  window.removeEventListener('keydown', onDrawKeydown)
  controls?.dispose()
  if (renderFrame) cancelAnimationFrame(renderFrame)
  if (resizeFrame) cancelAnimationFrame(resizeFrame)
  clearScene()
  if (problemEdgeOverlay) {
    disposeGroup(problemEdgeOverlay)
    problemEdgeOverlay = null
  }
  if (boundaryOverlay) {
    disposeGroup(boundaryOverlay)
    boundaryOverlay = null
  }
  disposeGroup(cutPlaneOverlay)
  renderer?.dispose()
})

watch(() => props.chunks, (val, previous) => {
  if (val?.length > 0) {
    buildMeshes(val)
    buildConnectorMarkers(props.connectorPositions)
  } else if (!props.meshGeometry) {
    clearScene()
  } else if (previous?.length || !meshGroup) {
    showOriginal(props.meshGeometry, props.divisions, true)
    buildConnectorMarkers([])
  }
})

watch(() => props.connectorPositions, (val) => {
  buildConnectorMarkers(val)
}, { deep: true })

watch(() => props.meshGeometry, (val) => {
  if (val && (!props.chunks || props.chunks.length === 0)) {
    showOriginal(val, props.divisions)
  }
})

watch(() => props.divisions, (val) => {
  if (props.meshGeometry && (!props.chunks || props.chunks.length === 0)) {
    showOriginal(props.meshGeometry, val)
  }
}, { deep: true })

watch(() => props.buildVolume, () => {
  if (props.meshGeometry && (!props.chunks || props.chunks.length === 0)) {
    showOriginal(props.meshGeometry, props.divisions)
  }
}, { deep: true })

watch(() => props.selectedChunkIndex, (selectedChunkIndex) => {
  applyChunkVisibility(selectedChunkIndex)
  applyLabelVisibility(selectedChunkIndex)
  buildConnectorMarkers(props.connectorPositions)
})

watch(() => props.showLabels, () => {
  applyLabelVisibility(props.selectedChunkIndex)
})

watch(() => props.problemEdges, (edges) => {
  if (problemEdgeOverlay) {
    disposeGroup(problemEdgeOverlay)
    problemEdgeOverlay = null
  }
  if (!edges || edges.length === 0) return
  problemEdgeOverlay = new THREE.Group()
  for (const hole of edges) {
    if (hole.type === 'nonManifold') {
      const lineGeom = new THREE.BufferGeometry()
      lineGeom.setAttribute('position', new THREE.Float32BufferAttribute(hole.positions, 3))
      const lineMat = new THREE.LineBasicMaterial({ color: 0xff2222, transparent: true, opacity: 0.9, depthTest: false })
      const line = new THREE.LineSegments(lineGeom, lineMat)
      line.renderOrder = 998
      problemEdgeOverlay.add(line)
      continue
    }
    const lineGeom = new THREE.BufferGeometry()
    lineGeom.setAttribute('position', new THREE.Float32BufferAttribute(hole.positions, 3))
    const lineMat = new THREE.LineBasicMaterial({ color: 0xff2222, transparent: true, opacity: 0.9, depthTest: false })
    const line = new THREE.LineLoop(lineGeom, lineMat)
    line.renderOrder = 998
    problemEdgeOverlay.add(line)

    if (hole.fillIndices && hole.fillIndices.length > 0) {
      const fillGeom = new THREE.BufferGeometry()
      fillGeom.setAttribute('position', new THREE.Float32BufferAttribute(hole.positions, 3))
      fillGeom.setIndex(new THREE.BufferAttribute(hole.fillIndices, 1))
      fillGeom.computeVertexNormals()
      const fillMat = new THREE.MeshBasicMaterial({ color: 0xff0000, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 })
      const fill = new THREE.Mesh(fillGeom, fillMat)
      fill.renderOrder = 997
      problemEdgeOverlay.add(fill)
    }
  }
  scene.add(problemEdgeOverlay)
  requestRender()
}, { deep: false })

function drawCutPlane() {
  disposeGroup(cutPlaneOverlay)
  cutPlaneOverlay = null
  const plane = props.cutPlane
  if (!scene || !plane) return
  const overlay = new THREE.Group()
  const geometry = new THREE.PlaneGeometry(plane.size, plane.size)
  const face = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color: 0x09afba, opacity: 0.26, transparent: true, side: THREE.DoubleSide, depthWrite: false,
  }))
  const border = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), new THREE.LineBasicMaterial({ color: 0x11aeb4 }))
  const pivot = new THREE.Mesh(new THREE.SphereGeometry(plane.size * 0.009, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffb442, depthTest: false }))
  face.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3().fromArray(plane.normal))
  border.quaternion.copy(face.quaternion)
  face.position.fromArray(plane.center)
  border.position.copy(face.position)
  pivot.position.fromArray(plane.pivot)
  face.renderOrder = 3
  pivot.renderOrder = 4
  overlay.add(face, border, pivot)
  cutPlaneOverlay = overlay
  scene.add(overlay)
  requestRender()
}

watch(() => props.cutPlane, drawCutPlane)
watch(() => props.showBuildPreview, () => {
  if (props.meshGeometry && !props.chunks?.length) showOriginal(props.meshGeometry, props.divisions, true)
})

function drawBoundaryCandidates() {
  if (boundaryOverlay) disposeGroup(boundaryOverlay)
  boundaryOverlay = null
  if (!props.boundaryCandidates?.length) return
  boundaryOverlay = new THREE.Group()
  for (const candidate of props.boundaryCandidates) {
    for (const loop of candidate.loops || []) {
      const geometry = new THREE.BufferGeometry().setFromPoints(loop.map((point) => new THREE.Vector3().fromArray(point)))
      const selected = candidate.id === props.selectedBoundaryId
      const material = new THREE.LineBasicMaterial({ color: selected ? 0xffb000 : 0x00d4ff, transparent: true, opacity: selected ? 1 : 0.65, depthTest: false })
      const line = new THREE.LineLoop(geometry, material)
      line.renderOrder = 999
      boundaryOverlay.add(line)
    }
  }
  scene.add(boundaryOverlay)
  requestRender()
}

watch([() => props.boundaryCandidates, () => props.selectedBoundaryId], drawBoundaryCandidates, { deep: false })

watch(() => props.previewInfo?.optimized, () => {
  applyPixelRatio()
  requestRender()
})

watch(() => props.isDark, () => {
  if (scene) scene.background = new THREE.Color(sceneBackground())
  if (ambientLight) {
    const { ambient, key, fill, rim } = lightingPreset()
    ambientLight.intensity = ambient
    keyLight.intensity = key
    fillLight.intensity = fill
    rimLight.intensity = rim
  }
  if (grid) setGrid(lastGridExtent)
  if (props.meshGeometry && (!props.chunks || props.chunks.length === 0)) {
    if (gridOverlay) {
      gridOverlay = null
    }
    if (props.showBuildPreview) drawGridOverlay(props.meshGeometry, props.divisions)
    if (gridOverlay && meshGroup) {
      scene.remove(gridOverlay)
      meshGroup.add(gridOverlay)
    }
  }
  requestRender()
})

watch(() => props.scaleFactor, (s) => {
  if (!meshGroup) return
  if (props.chunks?.length > 0) return
  meshGroup.scale.set(s, s, s)
  if (framedSphere) {
    const box = new THREE.Box3().expandByObject(meshGroup)
    const newSphere = new THREE.Sphere()
    box.getBoundingSphere(newSphere)
    framedSphere.radius = Math.max(framedSphere.radius, newSphere.radius)
  }
  updateClippingPlanes()
  requestRender()
})

function frameToProblem() {
  if (!problemEdgeOverlay || problemEdgeOverlay.children.length === 0) return
  const box = new THREE.Box3()
  problemEdgeOverlay.children.forEach((child) => {
    if (child.geometry) box.expandByObject(child)
  })
  if (box.isEmpty()) return
  // Save so fitCamera's overwrite doesn't tighten clipping planes to the
  // tiny problem-edges bounds — the restored sphere keeps near/far generous.
  const saved = framedSphere ? framedSphere.clone() : null
  fitCamera(box)
  if (saved) {
    framedSphere = saved
    updateClippingPlanes()
  }
}

defineExpose({ frameToProblem })
</script>

<style scoped>
.preview-canvas { position: relative; }
.drawing-cut-line :deep(canvas) { cursor: crosshair; }
.cut-stroke {
  position: absolute;
  z-index: 2;
  height: 3px;
  margin-top: -1.5px;
  transform-origin: left center;
  border-radius: 2px;
  background: #70f4ed;
  box-shadow: 0 0 0 1px #16484e;
  pointer-events: none;
}
</style>
