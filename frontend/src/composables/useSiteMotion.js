import { computed, watch } from 'vue'
import { useMediaQuery, useStorage } from '@vueuse/core'

export function useSiteMotion() {
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const preference = useStorage('meshSplitterMotion', 'system')
  const running = computed(() => preference.value === 'system' ? !reduced.value : preference.value === 'play')

  // Apply a newly enabled system setting even during an open session.
  watch(reduced, value => { if (value) preference.value = 'system' })
  function toggleMotion() {
    preference.value = running.value ? 'pause' : 'play'
  }
  return { running, toggleMotion }
}
