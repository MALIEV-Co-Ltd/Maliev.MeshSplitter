<template>
  <div ref="stage" class="motion-study" :class="{ 'study-active': active }" :data-stage="phase" aria-hidden="true">
    <div class="study-track"></div>
    <div class="study-carriage">
      <svg viewBox="0 0 190 146" focusable="false">
        <defs>
          <linearGradient :id="id + '-body'" x1="0" y1="0" x2=".85" y2="1" gradientUnits="objectBoundingBox">
            <stop stop-color="#f5eaff"/><stop offset=".28" stop-color="#d8c1f8"/>
            <stop offset=".63" stop-color="#a888d0"/><stop offset="1" stop-color="#7654a6"/>
          </linearGradient>
          <linearGradient :id="id + '-core'" x1="0" y1="0" x2="1" y2=".7">
            <stop stop-color="#ffe0bb"/><stop offset=".6" stop-color="#f5a278"/><stop offset="1" stop-color="#bd6c61"/>
          </linearGradient>
          <pattern :id="id + '-layers'" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(13)">
            <path d="M0 1 H4" stroke="#4e346e" stroke-opacity=".19" fill="none" stroke-width=".55"/>
          </pattern>
        </defs>
        <g transform="rotate(-15 95 73)">
          <g class="slice-lower">
            <path d="M43 71 Q91 46 147 72 C149 93 139 107 118 113 C96 120 75 110 65 99 Q47 85 43 71Z" :fill="paint('body')"/>
            <path d="M43 71 Q91 46 147 72 C149 93 139 107 118 113 C96 120 75 110 65 99 Q47 85 43 71Z" :fill="paint('layers')"/>
            <ellipse cx="95" cy="71.5" rx="52" ry="10" :fill="paint('core')"/>
            <ellipse cx="95" cy="71.5" rx="36" ry="5.5" fill="none" stroke="#904d56" stroke-opacity=".32"/>
          </g>
          <g v-if="phase === 'join'" class="join-guides" fill="none" stroke="#ac796d" stroke-width="1.4" stroke-dasharray="2 3">
            <path d="M74 47v37 M117 42v43"/>
          </g>
          <g class="slice-upper">
            <path d="M43 71 C41 52 55 41 74 36 C93 31 89 22 106 24 C129 26 147 49 147 72 C124 84 62 86 43 71Z" :fill="paint('body')"/>
            <path d="M43 71 C41 52 55 41 74 36 C93 31 89 22 106 24 C129 26 147 49 147 72 C124 84 62 86 43 71Z" :fill="paint('layers')"/>
            <path d="M60 49 Q67 42 82 39" fill="none" stroke="#fff" stroke-opacity=".54" stroke-linecap="round" stroke-width="2"/>
          </g>
          <g v-if="phase === 'inspect'" class="inspect-guide" fill="none" stroke="#84669c" stroke-width="1.2">
            <ellipse cx="98" cy="82" rx="60" ry="14" stroke-dasharray="2 4"/>
            <circle cx="158" cy="82" r="2.4" fill="#84669c"/>
          </g>
          <path v-if="phase === 'cut'" class="section-line" d="M19 71 Q95 90 170 67" stroke="#d77e60" stroke-width="1.5" fill="none" pathLength="1"/>
        </g>
      </svg>
    </div>
  </div>
</template>
<script setup>
import { computed, ref, useId } from 'vue'
import { useDocumentVisibility, useElementVisibility } from '@vueuse/core'
const props = defineProps({ running: Boolean, phase: { type: String, default: 'cut' } })
const id = 'slice-' + useId()
const paint = name => 'url(#' + id + '-' + name + ')'
const stage = ref(null)
const inView = useElementVisibility(stage)
const visible = useDocumentVisibility()
const active = computed(() => props.running && inView.value && visible.value === 'visible')
</script>
<style scoped>
.motion-study { --travel: clamp(8px, 4vw, 64px); --delay: -3.3s; position: relative; height: clamp(100px, 11vw, 170px); overflow: hidden; isolation: isolate; }
.motion-study[data-stage="inspect"] { --delay: -4.8s; }
.motion-study[data-stage="join"] { --delay: -6.2s; }
.study-track { position: absolute; inset: 52% 0 auto; height: 1px; background: linear-gradient(90deg,transparent,#9883ad70 15% 85%,transparent); }
.study-carriage { margin-inline: auto; width: auto; height: 100%; aspect-ratio: 190/146; }
svg { display: block; height: 100%; width: 100%; overflow: visible; }
.slice-upper, .slice-lower, .section-line, .study-carriage, .inspect-guide, .join-guides { animation: 8s cubic-bezier(.45,0,.25,1) var(--delay) infinite both; animation-play-state: paused; }
.study-active :is(.slice-upper,.slice-lower,.section-line,.study-carriage,.inspect-guide,.join-guides) { animation-play-state: running; }
.study-carriage { animation-name: travel; }
.slice-upper { animation-name: lift; }
.slice-lower { animation-name: settle; }
.section-line { animation-name: section; stroke-dasharray: 1; }
.inspect-guide, .join-guides { animation-name: inspect; }
.motion-study[data-stage="inspect"] .study-carriage { animation-name: turn; }
.motion-study[data-stage="join"] .slice-upper { animation-direction: reverse; }
@keyframes inspect { 0%,28%,87%,100% { opacity: 0; } 47%,64% { opacity: 1; } }
@keyframes turn { 0%,100% { transform: translateX(calc(-.6 * var(--travel))) rotate(-9deg); } 54%,66% { transform: translateX(calc(.6 * var(--travel))) rotate(11deg); } }
@keyframes travel { 0%,10%,100% { transform: translateX(calc(-1 * var(--travel))) rotate(-5deg); } 54%,66% { transform: translateX(var(--travel)) rotate(5deg); } }
@keyframes lift { 0%,24%,91%,100% { transform: none; } 48%,62% { transform: translate(-8px,-18px) rotate(-3deg); } }
@keyframes settle { 0%,24%,91%,100% { transform: none; } 48%,62% { transform: translate(8px,9px); } }
@keyframes section { 0%,14%,92%,100% { opacity: 0; stroke-dashoffset: 1; } 29% { opacity: 1; stroke-dashoffset: 0; } 48%,77% { opacity: 0; stroke-dashoffset: -1; } }
</style>
