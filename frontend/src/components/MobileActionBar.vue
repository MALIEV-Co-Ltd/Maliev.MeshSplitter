<template>
  <div class="mobile-action-bar">
    <p v-if="error" class="package-error" role="alert">{{ error }}</p>
    <Button
      class="mab-btn"
      data-testid="bar-split"
      :disabled="!canSplit || loading || exporting"
      @click="$emit('split')"
    >
      <span v-if="loading && !exporting" class="split-spinner" />
      {{ loading && !exporting ? (progressLabel || labels.working) : labels.splitMesh }}
    </Button>
    <button
      type="button"
      class="mab-btn mab-btn--export"
      data-testid="bar-export"
      :disabled="!hasChunks || loading || exporting"
      @click="$emit('export-package')"
    >
      <span>{{ exporting ? labels.preparing : labels.export }}</span>
    </button>
  </div>
</template>

<script setup>
import { Button } from '@/components/ui/button'

defineProps({
  canSplit: { type: Boolean, default: false },
  hasChunks: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  exporting: { type: Boolean, default: false },
  progressLabel: { type: String, default: '' },
  error: { type: String, default: '' },
  labels: {
    type: Object,
    default: () => ({ splitMesh: 'Split', export: 'Export', preparing: 'Preparing package…', working: 'Working…' }),
  },
})
defineEmits(['split', 'export-package'])
</script>
