import { computed, ref, watch } from 'vue'
import { Vector3, MathUtils } from 'three'

export function usePlaneEditor({ meshInfo, meshGeometry, chunks, selectedChunkIndex, scaleFactor, lastSplitContext }) {
  const mode = ref('build-volume')
  const pickingCutPoint = ref(false)
  const drawingCutLine = ref(false)
  const missedLine = ref(false)
  const editOriginal = ref(false)
  const settings = ref({ tilt: 0, rotation: 0, offset: 0 })
  const anchor = ref(null)
  const planeParts = computed(() => chunks.value.filter(chunk => !chunk.isKey))
  const sourceTarget = computed(() => mode.value === 'plane' && (!planeParts.value.length || editOriginal.value))
  const target = computed(() => sourceTarget.value ? 'source' : (planeParts.value.find(p => p.index === selectedChunkIndex.value)?.index ?? null))
  const targetPart = computed(() => planeParts.value.find(p => p.index === target.value))
  const plane = computed(() => {
    if (mode.value !== 'plane' || !meshInfo.value) return null
    const bounds = sourceTarget.value ? meshInfo.value.bounds : targetPart.value?.geometry.boundingBox
    if (!bounds) return null
    const min = new Vector3().copy(bounds.min)
    const max = new Vector3().copy(bounds.max)
    const center = min.clone().lerp(max, 0.5)
    const pivot = anchor.value ? new Vector3().copy(anchor.value) : center.clone()
    const { tilt, rotation, offset } = settings.value
    if (![tilt, rotation, offset].every(Number.isFinite)) return null
    const inclination = MathUtils.degToRad(tilt)
    const azimuth = MathUtils.degToRad(rotation)
    const normal = new Vector3(Math.sin(inclination) * Math.cos(azimuth), Math.sin(inclination) * Math.sin(azimuth), Math.cos(inclination))
    const distance = normal.dot(pivot) + offset
    const displacement = distance - normal.dot(center)
    return {
      normal: normal.toArray(), distance,
      center: center.addScaledVector(normal, displacement).toArray(),
      pivot: pivot.clone().addScaledVector(normal, offset).toArray(),
      size: min.distanceTo(max) * 1.08,
    }
  })

  function resetPosition() {
    pickingCutPoint.value = false
    drawingCutLine.value = false
    missedLine.value = false
    anchor.value = null
    settings.value = { ...settings.value, offset: 0 }
  }

  function selectTarget(value) {
    editOriginal.value = value === 'source'
    selectedChunkIndex.value = value === 'source' ? null : value
  }

  function placePoint(point) {
    if (!pickingCutPoint.value) return
    resetPosition()
    anchor.value = { x: point.x, y: point.y, z: point.z }
  }

  function placeLine({ normal, anchor: point }) {
    if (!drawingCutLine.value) return
    const axis = new Vector3().fromArray(normal).normalize()
    resetPosition()
    anchor.value = { ...point }
    settings.value = {
      tilt: MathUtils.radToDeg(Math.acos(MathUtils.clamp(axis.z, -1, 1))),
      rotation: MathUtils.radToDeg(Math.atan2(axis.y, axis.x)),
      offset: 0,
    }
  }

  function toggleLinePlacement() {
    pickingCutPoint.value = false
    drawingCutLine.value = !drawingCutLine.value
    missedLine.value = false
  }

  watch([mode, target], resetPosition)
  watch([meshGeometry, scaleFactor], () => {
    editOriginal.value = false
    selectedChunkIndex.value = null
    lastSplitContext.value = null
    resetPosition()
  })
  return { mode, plane, settings, anchor, planeParts, target, sourceTarget, pickingCutPoint, drawingCutLine, missedLine, placeLine, toggleLinePlacement, selectTarget, placePoint, resetPosition }
}
