<template>
  <figure class="sample">
    <div class="sample-stage">
      <SculptureViewport ref="viewer" interactive :label="renderer === 'webgl' ? words.orbitLabel : (separation < .5 ? copy.assembledAlt : copy.splitAlt)" :running="running" :loop="chosen === 'loop'"
        :separation="separation" @progress="progress = $event" @status="onStatus" />
      <template v-if="renderer === 'webgl'">
        <span class="orbit-hint" aria-hidden="true"><Orbit :size="15" />{{ words.drag }}</span>
        <button type="button" class="reset-view" :aria-label="words.reset" :title="words.reset" @click="viewer.reset()">
          <RotateCcw :size="16" />
        </button>
      </template>
    </div>
    <figcaption>
      <div class="sample-toolbar">
        <span class="sample-name">{{ copy.sample }}</span>
        <div class="view-switch" role="group" :aria-label="copy.view">
          <button v-for="view in views" :key="view" type="button" :aria-pressed="displayView === view"
            @click="select(view)">{{ copy[view] }}</button>
        </div>
      </div>
      <label v-if="renderer === 'webgl'" class="sample-separation">
        <span>{{ words.separation }}</span>
        <input type="range" min="0" max="100" :value="chosen === 'loop' ? progress : Math.round(separation * 100)"
          @input="setSeparation($event.target.valueAsNumber)" />
      </label>
    </figcaption>
  </figure>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { Orbit, RotateCcw } from '@lucide/vue'
import SculptureViewport from './SculptureViewport.vue'
const props = defineProps({ copy: { type: Object, required: true }, locale: { type: String, default: 'en' }, running: Boolean })
const emit = defineEmits(['request-play'])
const translations = {
  en: { drag: 'Drag to rotate', reset: 'Reset 3D view', separation: 'Part separation', orbitLabel: 'Interactive 3D trefoil. Drag or use the arrow keys to rotate. Press Home to reset the view.' },
  th: { drag: 'ลากเพื่อหมุน', reset: 'คืนค่ามุมมอง 3 มิติ', separation: 'ระยะห่างระหว่างชิ้น', orbitLabel: 'โมเดลปมสามแฉก 3 มิติ ลากหรือใช้ปุ่มลูกศรเพื่อหมุน กด Home เพื่อคืนค่ามุมมอง' },
}
const words = computed(() => translations[props.locale] || translations.en)
const viewer = ref(null)
const renderer = ref('loading')
const chosen = ref('loop')
const hasPlayed = ref(props.running)
watch(() => props.running, running => { if (running) hasPlayed.value = true })
const separation = ref(props.running ? 0 : 1)
const progress = ref(props.running ? 0 : 100)
const views = computed(() => renderer.value === 'fallback' ? ['assembled', 'split'] : ['loop', 'assembled', 'split'])
const displayView = computed(() => {
  if (chosen.value === 'loop' && !props.running && !hasPlayed.value) return 'split'
  if (chosen.value !== 'manual') return chosen.value
  if (separation.value === 0) return 'assembled'
  if (separation.value === 1) return 'split'
  return 'manual'
})
function select(view) {
  chosen.value = view
  if (view === 'loop') {
    if (!props.running) emit('request-play')
  } else separation.value = view === 'assembled' ? 0 : 1
}
function setSeparation(percent) {
  chosen.value = 'manual'
  separation.value = percent / 100
}
function onStatus(value) {
  renderer.value = value
  if (value === 'fallback') select((chosen.value === 'loop' ? progress.value / 100 : separation.value) < 0.5 ? 'assembled' : 'split')
}
</script>
<style scoped>
.sample { min-width: 0; align-self: center; }
.sample-stage {
  overflow: hidden; position: relative; isolation: isolate; aspect-ratio: 5 / 4;
  border-radius: 28px; background: radial-gradient(ellipse at 36% 19%, #faf5fb, #eee5f4 58%, #d9cee5 100%);
}
.sample-stage :deep(.sculpture-viewport) { border-radius: inherit; }
:global(.landing-dark) .sample-stage { background: radial-gradient(ellipse at 38% 23%, #494052, #2b2533 72%, #211b27 100%); }
.orbit-hint, .reset-view { position: absolute; align-items: center; display: flex; border: 1px solid #6e5d751c; color: #44334e; background: #fffcffcc; }
.orbit-hint { left: 14px; bottom: 14px; padding: 6px 11px; border-radius: 20px; gap: 6px; font-size: .75rem; pointer-events: none; }
.reset-view { right: 12px; bottom: 12px; justify-content: center; border-radius: 50%; width: 40px; height: 40px; cursor: pointer; }
figcaption { margin-top: 12px; }
.sample-toolbar { display: flex; align-items: center; gap: 6px 12px; flex-wrap: wrap; justify-content: space-between; }
.sample-name, .sample-separation { font-size: .86rem; color: var(--quiet); }
.view-switch { display: flex; padding: 3px; border-radius: 24px; background: var(--wash); border: 1px solid var(--line); }
.view-switch button { min-height: 38px; padding-inline: 13px; font-size: .82rem; border-radius: 20px; color: var(--quiet); cursor: pointer; }
.view-switch button[aria-pressed="true"] { background: var(--ink); color: var(--paper); }
.sample-separation { display: flex; align-items: center; gap: 14px; margin-top: 4px; }
.sample-separation input { flex: 1; min-width: 0; height: 32px; accent-color: #8b67a6; cursor: pointer; }
@media (max-width: 700px) {
  .sample-stage { border-radius: 20px; }
  .sample-toolbar { gap: 5px 8px; }
  .view-switch button { padding-inline: 10px; }
  .orbit-hint { left: 10px; bottom: 10px; }
  .reset-view { right: 8px; bottom: 8px; }
}
</style>
