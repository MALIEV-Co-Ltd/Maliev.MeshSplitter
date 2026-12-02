<template>
  <div class="right-bottom">
    <p v-if="error" class="package-error" role="alert">{{ error }}</p>
    <button
      type="button"
      class="export-btn"
      :disabled="!hasChunks || loading || busy"
      @click="$emit('export-package')"
    >
      <span class="export-btn__main">
        <Loader2Icon v-if="loading" :size="16" :stroke-width="2" class="animate-spin" />
        <DownloadIcon v-else :size="16" :stroke-width="2" />
        <span>{{ loading ? labels.preparing : labels.downloadPackage }}</span>
      </span>
    </button>
  </div>
</template>

<script setup>
import { Download as DownloadIcon, Loader2 as Loader2Icon } from '@lucide/vue'

defineProps({
  hasChunks: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
  error: { type: String, default: '' },
  labels: {
    type: Object,
    default: () => ({
      preparing: 'Preparing package...',
      downloadPackage: 'Download package (STL + PDF ZIP)',
    }),
  },
})
defineEmits(['export-package'])
</script>
