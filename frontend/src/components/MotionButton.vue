<template>
  <button class="motion-button" type="button" :title="label" :aria-label="label" @click="$emit('toggle')">
    <Pause v-if="running" :size="17" /><Play v-else :size="17" />
  </button>
</template>
<script setup>
import { computed } from 'vue'
import { Pause, Play } from '@lucide/vue'
const props = defineProps({ running: Boolean, locale: String })
defineEmits(['toggle'])
const label = computed(() => props.locale === 'th'
  ? (props.running ? 'หยุดภาพเคลื่อนไหวชั่วคราว' : 'เล่นภาพเคลื่อนไหว')
  : (props.running ? 'Pause animation' : 'Play animation'))
</script>
<style scoped>
.motion-button { display: inline-grid; place-content: center; cursor: pointer; border-radius: 50%; width: 44px; height: 44px; flex: none; }
.motion-button:hover { background-color: var(--wash, var(--steel-100)); }
</style>
