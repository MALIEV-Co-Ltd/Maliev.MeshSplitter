<template>
  <div class="motion-study" :data-stage="phase" aria-hidden="true">
    <SculptureViewport :phase="phase" :running="running" loop :separation="phase === 'join' ? 0 : 0.8" />
  </div>
</template>
<script setup>
import SculptureViewport from './SculptureViewport.vue'
defineProps({ running: Boolean, phase: { type: String, default: 'cut' } })
</script>
<style scoped>
.motion-study { position: relative; height: clamp(100px, 11vw, 170px); overflow: hidden; }
</style>
