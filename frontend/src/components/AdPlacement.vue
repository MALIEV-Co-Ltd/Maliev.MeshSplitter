<template>
  <aside v-if="ad && translation" class="ad-placement" :data-placement="placement" :aria-label="label">
    <small>{{ label }} · {{ ad.sponsor }}</small>
    <a :href="ad.url" rel="sponsored noopener noreferrer" target="_blank">
      <strong>{{ translation.headline }}</strong>
      <span>{{ translation.action }} <span aria-hidden="true">↗</span></span>
    </a>
  </aside>
</template>

<script setup>
import { computed } from 'vue'
import placements from '../ads.json'

const props = defineProps({
  placement: { type: String, required: true },
  locale: { type: String, required: true },
  inventory: { type: Object, default: () => placements },
})
const label = computed(() => props.locale === 'th' ? 'โฆษณา' : 'Advertisement')
const ad = computed(() => {
  const entry = props.inventory[props.placement]
  if (!entry?.sponsor || !entry.url) return null
  try {
    return new URL(entry.url).protocol === 'https:' ? entry : null
  } catch {
    return null
  }
})
const translation = computed(() => {
  const message = ad.value?.[props.locale]
  return message?.headline && message.action ? message : null
})
</script>

<style scoped>
.ad-placement { display: grid; gap: .3rem; border-block: 1px solid var(--line, currentColor); padding: 12px 0; color: inherit; }
.ad-placement small { font-size: .75rem; line-height: 1.45; font-weight: 500; }
.ad-placement a { display: flex; flex-wrap: wrap; gap: .3rem 1rem; align-items: baseline; justify-content: space-between; padding-block: 3px; color: inherit; }
.ad-placement a > span { font-size: .875rem; text-decoration: underline; text-underline-offset: .2em; }
.ad-placement strong { font-size: 1rem; font-weight: 600; overflow-wrap: anywhere; }
.ad-placement[data-placement="after-walkthrough"] { width: min(calc(100% - 40px), 840px); margin: 0 auto clamp(32px,5vw,72px); }
.ad-placement[data-placement="below-parts"] { margin: 12px; }
.ad-placement a:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
</style>
