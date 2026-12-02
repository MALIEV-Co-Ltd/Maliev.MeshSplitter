<template>
  <figure ref="stage" class="sample">
    <div class="sample-stage">
      <video v-if="displayView === 'loop' && !failed" ref="film" :poster="assembledImage"
        muted loop playsinline preload="none" :aria-label="copy.filmAlt"
        @playing="hasPlayed = true" @error="failed = true">
        <source :src="filmWebm" type="video/webm" />
        <source :src="filmMp4" type="video/mp4" />
      </video>
      <img v-else class="sample-image" :src="displayView === 'assembled' ? assembledImage : splitImage"
        :alt="displayView === 'assembled' ? copy.assembledAlt : copy.splitAlt" width="960" height="768" fetchpriority="high" />
    </div>
    <figcaption>
      <span class="sample-name">{{ copy.sample }}</span>
      <div class="view-switch" role="group" :aria-label="copy.view">
        <button v-for="view in views" :key="view" type="button" :aria-pressed="displayView === view"
          @click="select(view)">{{ copy[view] }}</button>
      </div>
    </figcaption>
  </figure>
</template>
<script setup>
import { computed, ref, watchEffect } from 'vue'
import { useElementVisibility, useDocumentVisibility } from '@vueuse/core'
import splitImage from '../assets/trefoil-split.webp'
import assembledImage from '../assets/trefoil-assembled.webp'
import filmWebm from '../assets/trefoil-cycle.webm'
import filmMp4 from '../assets/trefoil-cycle.mp4'
const props = defineProps({ copy: { type: Object, required: true }, running: Boolean })
const emit = defineEmits(['request-play'])
const stage = ref(null)
const film = ref(null)
const chosen = ref('loop')
const hasPlayed = ref(false)
const failed = ref(false)
const inView = useElementVisibility(stage)
const visibility = useDocumentVisibility()
const views = computed(() => failed.value ? ['assembled', 'split'] : ['loop', 'assembled', 'split'])
const displayView = computed(() => chosen.value === 'loop' && (failed.value || (!props.running && !hasPlayed.value)) ? 'split' : chosen.value)
function select(view) {
  chosen.value = view
  if (view === 'loop' && !props.running) emit('request-play')
}
watchEffect(() => {
  const video = film.value
  if (!video) return
  if (!props.running || !inView.value || visibility.value !== 'visible') {
    video.pause()
    return
  }
  video.play().catch(error => {
    if (error.name === 'NotSupportedError') failed.value = true
    if (error.name === 'NotAllowedError' && film.value === video) chosen.value = 'split'
  })
})
</script>
<style scoped>
.sample { min-width: 0; align-self: center; }
.sample-stage { aspect-ratio: 5 / 4; overflow: hidden; background: #e8e4f4; border-radius: 46% 42% 18% 18% / 34% 34% 14% 14%; }
.sample-stage :is(img,video) { display: block; width: 100%; height: 100%; object-fit: contain; }
figcaption { display: flex; align-items: center; gap: 6px 12px; flex-wrap: wrap; margin: 12px auto 0; justify-content: space-between; }
.sample-name { font-size: .86rem; color: var(--quiet); }
.view-switch { display: flex; padding: 3px; border-radius: 24px; background: var(--wash); border: 1px solid var(--line); }
.view-switch button { min-height: 40px; padding-inline: 13px; font-size: .82rem; border-radius: 20px; color: var(--quiet); }
.view-switch button[aria-pressed="true"] { background: var(--ink); color: var(--paper); }
@media (max-width: 700px) { figcaption { margin-top: 8px; } .view-switch button { padding-inline: 10px; } }
</style>
