<template>
  <div class="plane-config">
    <label v-if="parts.length" class="plane-field">
      <span>{{ labels.target }}</span>
      <select :value="target ?? ''" data-testid="plane-target" @change="setTarget">
        <option value="" disabled>{{ labels.selectPart }}</option>
        <option v-for="part in parts" :key="part.index" :value="part.index">{{ part.label }}</option>
        <option value="source">{{ labels.original }}</option>
      </select>
    </label>
    <p v-else-if="enabled" class="text-xs font-semibold">{{ labels.source }}</p>
    <p v-if="keySelected" class="text-xs">{{ labels.keyHint }}</p>
    <template v-if="target != null">
      <p class="text-xs text-muted-foreground">{{ labels.help }}</p>
      <div class="plane-angles">
        <label v-for="angle in ['tilt', 'rotation']" :key="angle" class="plane-field">
          <span>{{ labels[angle] }} (°)</span>
          <input :value="Number.isFinite(settings[angle]) ? Number(settings[angle].toFixed(4)) : ''" :data-testid="'plane-' + angle" type="number" step="any" @input="setNumber(angle, $event)" />
        </label>
      </div>
      <label class="plane-field">
        <span>{{ labels.offset }}</span>
        <input :value="Number.isFinite(settings.offset) ? settings.offset : ''" type="number" step="any" data-testid="plane-offset" @input="setNumber('offset', $event)" />
      </label>
      <div class="plane-actions">
        <button type="button" class="rounded border px-2 py-2 text-xs" :aria-pressed="drawing" :disabled="!enabled" @click="$emit('draw-line')">
          {{ drawing ? labels.cancelLine : labels.draw }}
        </button>
        <button type="button" class="rounded border px-2 py-2 text-xs" :aria-pressed="picking" :disabled="!enabled" @click="$emit('pick-point')">
          {{ picking ? labels.cancel : labels.place }}
        </button>
        <button v-if="anchor || settings.offset" type="button" class="text-xs underline" @click="$emit('center')">{{ labels.center }}</button>
      </div>
      <p v-if="drawing" class="text-xs" role="status">{{ missedLine ? labels.lineMiss : labels.drawHint }}</p>
      <p v-else-if="picking" class="text-xs" role="status">{{ labels.pickHint }}</p>
      <p v-else-if="anchor" class="text-xs text-muted-foreground" role="status">
        {{ labels.anchor }} · {{ [anchor.x, anchor.y, anchor.z].map(n => n.toFixed(1)).join(', ') }} mm
      </p>
    </template>
    <button v-if="canUndo" type="button" class="justify-self-start rounded border px-2 py-2 text-xs" :disabled="!enabled" @click="$emit('undo-cut')">{{ labels.undo }}</button>
  </div>
</template>

<script setup>
defineProps({
  parts: { type: Array, default: () => [] },
  target: { type: [String, Number], default: null },
  settings: { type: Object, required: true },
  picking: Boolean,
  drawing: Boolean,
  missedLine: Boolean,
  canUndo: Boolean,
  keySelected: Boolean,
  enabled: Boolean,
  anchor: { type: Object, default: null },
  labels: { type: Object, required: true },
})
const emit = defineEmits(['select-target', 'change-setting', 'pick-point', 'center', 'undo-cut', 'draw-line'])

function setTarget(event) {
  const value = event.target.value
  emit('select-target', value === 'source' ? value : Number(value))
}
function setNumber(field, event) {
  emit('change-setting', field, event.target.valueAsNumber)
}
</script>

<style scoped>
.plane-config { display: grid; gap: .65rem; }
.plane-field { display: grid; gap: .2rem; min-width: 0; font-size: .75rem; font-weight: 500; }
.plane-field input, .plane-field select { width: 100%; min-width: 0; padding: .4rem .5rem; border: 1px solid oklch(var(--border)); border-radius: .25rem; background: oklch(var(--background)); color: oklch(var(--foreground)); font: inherit; }
.plane-angles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .5rem; }
.plane-actions { display: flex; align-items: center; flex-wrap: wrap; gap: .5rem; }
.plane-actions button { cursor: pointer; }
.plane-actions button:disabled { cursor: default; opacity: .5; }
</style>
