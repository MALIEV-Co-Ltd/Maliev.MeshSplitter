<template>
  <div ref="surface" class="sculpture-viewport" :class="{ 'can-orbit': interactive && status === 'webgl' }"
    :data-renderer="status" :data-motion="animating ? 'running' : 'paused'"
    :tabindex="interactive && status === 'webgl' ? 0 : undefined" :role="interactive ? 'group' : undefined"
    :aria-label="interactive ? label : undefined" @keydown="onKey" @pointerdown="onDown"
    @pointermove="onMove" @touchmove="consumeOrbitSwipe" @pointerup="onEnd" @pointercancel="onEnd" @lostpointercapture="onEnd">
    <canvas ref="canvas" :hidden="status !== 'webgl'" aria-hidden="true" @webglcontextlost="onLost" @webglcontextrestored="onRestore"></canvas>
    <img v-if="status !== 'webgl'" class="sample-image" :src="still" alt="" width="960" height="768"
      :loading="interactive ? 'eager' : 'lazy'" :fetchpriority="interactive ? 'high' : 'auto'" />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import assembled from '../assets/trefoil-assembled.webp'
import split from '../assets/trefoil-split.webp'

const props = defineProps({
  phase: { type: String, default: 'hero' }, interactive: Boolean, label: String,
  running: Boolean, loop: Boolean, separation: { type: Number, default: 1 },
})
const emit = defineEmits(['status', 'progress'])
const surface = ref(null)
const canvas = ref(null)
const status = ref('loading')
const inView = ref(false)
const documentActive = ref(true)
const animating = computed(() => status.value === 'webgl' && props.loop && props.running && inView.value && documentActive.value)
const still = computed(() => props.separation < 0.5 ? assembled : split)
let scene, poseAt, intersection, resizeObserver, frame = 0, lastTime = 0, elapsed = 0, lastPercent = -1
let disposed = false, initializing = false, drag = null
let pose = { separation: props.separation, turn: 0 }

function setStatus(value) {
  status.value = value
  emit('status', value)
}
function stop() {
  cancelAnimationFrame(frame)
  frame = 0
  lastTime = 0
}
function paint(time) {
  frame = 0
  if (!scene || !inView.value || !documentActive.value || status.value !== 'webgl') return
  if (animating.value) {
    if (lastTime && time - lastTime < 32) { frame = requestAnimationFrame(paint); return }
    if (lastTime) elapsed += Math.min(time - lastTime, 90) / 1000
    lastTime = time
    pose = poseAt(elapsed, props.phase)
  } else if (!props.loop) {
    pose = { separation: props.separation, turn: 0 }
  }
  scene.render(pose.separation, pose.turn)
  const percent = Math.round(pose.separation * 100)
  if (props.interactive && lastPercent !== percent) {
    lastPercent = percent
    emit('progress', percent)
  }
  if (animating.value) frame = requestAnimationFrame(paint)
}
function repaint() {
  if (scene && !frame && inView.value && documentActive.value && status.value === 'webgl') frame = requestAnimationFrame(paint)
}
function sizeScene() {
  if (!scene) return
  const { width, height } = surface.value.getBoundingClientRect()
  if (width > 0 && height > 0) {
    scene.resize(Math.round(width), Math.round(height))
  }
}
function resize() {
  sizeScene()
  repaint()
}
function showScene() {
  sizeScene()
  pose = props.loop && props.running ? poseAt(elapsed, props.phase) : { separation: props.separation, turn: 0 }
  scene.render(pose.separation, pose.turn)
  setStatus('webgl')
  repaint()
}
async function load() {
  if (initializing || scene || disposed || status.value === 'fallback' || !inView.value || !documentActive.value) return
  initializing = true
  try {
    const { createTrefoilScene, trefoilPose } = await import('../mesh/trefoilScene')
    if (disposed) return
    const loadedScene = await createTrefoilScene(canvas.value, props.phase)
    if (disposed) { loadedScene.dispose(); return }
    scene = loadedScene
    poseAt = trefoilPose
    showScene()
  } catch {
    if (!disposed) setStatus('fallback')
  } finally {
    initializing = false
  }
}
function onVisibility() {
  documentActive.value = document.visibilityState !== 'hidden'
  if (!documentActive.value) stop()
  else { load(); repaint() }
}
function onLost(event) {
  event.preventDefault()
  if (disposed) return
  stop()
  setStatus('fallback')
}
function onRestore() {
  if (disposed || !scene) return
  showScene()
}
function onDown(event) {
  if (!props.interactive || status.value !== 'webgl' || !event.isPrimary || event.button !== 0) return
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY }
  surface.value.setPointerCapture(event.pointerId)
  surface.value.focus({ preventScroll: true })
}
function onMove(event) {
  if (drag?.id !== event.pointerId) return
  const scale = 5 / Math.max(surface.value.clientWidth, 1)
  scene.orbit((event.clientX - drag.x) * scale, (event.clientY - drag.y) * scale)
  drag.x = event.clientX
  drag.y = event.clientY
  repaint()
}
function consumeOrbitSwipe(event) {
  if (!drag || !event.cancelable || event.touches.length !== 1) return
  const touch = event.touches[0]
  // Consume horizontal rotation so the next tap can act immediately. Vertical
  // movement remains a native page scroll via touch-action: pan-y.
  if (Math.abs(touch.clientX - drag.startX) > Math.abs(touch.clientY - drag.startY)) event.preventDefault()
}
function onEnd(event) {
  if (drag?.id === event.pointerId) drag = null
}
function reset() {
  scene?.reset()
  repaint()
}
function onKey(event) {
  if (!props.interactive || !scene) return
  const directions = { ArrowLeft: [-0.16, 0], ArrowRight: [0.16, 0], ArrowUp: [0, 0.12], ArrowDown: [0, -0.12] }
  if (event.key === 'Home') reset()
  else if (directions[event.key]) scene.orbit(...directions[event.key])
  else return
  event.preventDefault()
  repaint()
}
watch([() => props.loop, () => props.running, () => props.separation], () => { stop(); repaint() })
onMounted(() => {
  if (typeof IntersectionObserver === 'undefined' || typeof ResizeObserver === 'undefined') {
    setStatus('fallback')
    return
  }
  onVisibility()
  intersection = new IntersectionObserver(([entry]) => {
    inView.value = entry.isIntersecting
    if (inView.value) { load(); repaint() }
    else stop()
  })
  intersection.observe(surface.value)
  resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(surface.value)
  document.addEventListener('visibilitychange', onVisibility)
})
onBeforeUnmount(() => {
  disposed = true
  stop()
  intersection?.disconnect()
  resizeObserver?.disconnect()
  document.removeEventListener('visibilitychange', onVisibility)
  scene?.dispose()
})
defineExpose({ reset })
</script>

<style scoped>
.sculpture-viewport { position: relative; width: 100%; height: 100%; }
.sculpture-viewport img, .sculpture-viewport canvas { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; display: block; }
.sculpture-viewport canvas[hidden] { display: none; }
.can-orbit { touch-action: pan-y; cursor: grab; }
.can-orbit:active { cursor: grabbing; }
.can-orbit:focus-visible { outline: 3px solid #725499; outline-offset: -5px; border-radius: inherit; }
</style>
