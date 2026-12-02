<template>
  <div class="pnl">
    <div class="pnl-head">
      <div class="pnl-title">
        <FileIcon />
        {{ labels.title }}
      </div>
      <!-- Watertight status is already shown in the top status bar and the
        canvas mesh-details panel, so it isn't repeated here. Once a mesh is
        loaded this slot holds the compact Replace control instead. -->
      <button v-if="meshInfo" type="button" class="mesh-replace-btn" :disabled="loading" @click="browse()">
        <UploadIcon :size="13" :stroke-width="1.75" />
        {{ labels.replace }}
      </button>
    </div>
    <div class="pnl-body">
      <input
        ref="fileInput"
        data-testid="mesh-file-input"
        type="file"
        accept=".stl,.3mf,.obj"
        class="hidden"
        @change="onFileSelected"
      />
      <input
        ref="companionInput"
        data-testid="obj-companion-input"
        type="file"
        accept=".mtl,.png,.jpg,.jpeg,.webp,.bmp"
        multiple
        class="hidden"
        @change="onCompanionSelected"
      />

      <div
        v-if="!meshInfo && !awaitingObjCompanions"
        class="drop-zone"
        role="button"
        tabindex="0"
        @keydown.enter.prevent="browse()"
        @keydown.space.prevent="browse()"
        :class="{ 'is-dragover': dragOver, 'is-error': (error || localError) && !loading }"
        @dragover.prevent="dragOver = true"
        @dragleave.prevent="dragOver = false"
        @drop.prevent="onDrop"
        @click="browse()"
      >
        <div class="drop-icon">
          <UploadIcon :size="18" :stroke-width="1.75" />
        </div>
        <h4>{{ dragOver ? labels.dropFile : labels.uploadTitle }}</h4>
        <p>{{ labels.uploadHint }}</p>
      </div>

      <div v-if="meshInfo" class="mesh-loaded">
        <div class="mesh-loaded__row">
          <span class="mesh-loaded__thumb">
            <img v-if="meshInfo.thumbnail" :src="meshInfo.thumbnail" alt="" />
            <FileIcon v-else :size="20" :stroke-width="1.5" />
          </span>
          <div class="mesh-loaded__info">
            <span class="mesh-loaded__name" :title="meshInfo.filename">{{ meshInfo.filename }}</span>
          </div>
        </div>
      </div>

      <div v-if="awaitingObjCompanions" class="obj-companion-prompt" role="dialog" :aria-label="labels.objCompanionTitle">
        <div class="obj-companion-prompt__file">{{ pendingObj?.name }}</div>
        <h4>{{ labels.objCompanionTitle }}</h4>
        <p>{{ labels.objCompanionHint }}</p>
        <button type="button" class="mesh-replace-btn obj-companion-prompt__primary" @click="browseCompanions">
          <UploadIcon :size="13" :stroke-width="1.75" />
          {{ labels.addObjCompanions }}
        </button>
        <button type="button" class="obj-companion-prompt__skip" @click="continueWithoutMaterials">
          {{ labels.continueWithoutMaterials }}
        </button>
      </div>

      <p v-if="loading && !meshInfo" class="mt-3 text-sm text-signal flex items-center gap-2">
        <span class="mesh-uploader__spinner"></span>
        {{ progressLabel || labels.uploading }}
      </p>
      <p v-if="localError && !loading" class="mt-3 text-sm text-destructive">{{ localError }}</p>
      <p v-if="error && !loading" class="mt-3 text-sm text-destructive">{{ error }}</p>
    </div>
  </div>
</template>

<script setup>
import { File as FileIcon, Upload as UploadIcon } from '@lucide/vue'
import { useFileUpload } from '@/composables/useFileUpload'

const props = defineProps({
  meshInfo: { type: Object, default: null },
  loading: { type: Boolean, default: false },
  progressLabel: { type: String, default: '' },
  error: { type: String, default: '' },
  labels: {
    type: Object,
    default: () => ({
      title: 'Mesh file',
      watertight: 'Watertight',
      notWatertight: 'Not watertight',
      dropFile: 'Drop file here',
      uploadTitle: 'Upload an STL, 3MF, or OBJ file',
      uploadHint: 'Drag & drop a model (and optional OBJ/MTL/texture files) or click to browse',
      uploading: 'Loading...',
      fileTooLarge: 'File is too large. Maximum size is 200 MB.',
      selectStl: 'Select one .stl, .3mf, or .obj model (plus optional .mtl and texture images).',
      replace: 'Replace file',
      objCompanionTitle: 'Does this OBJ have material files?',
      objCompanionHint: 'Add one MTL file and any texture images it references.',
      addObjCompanions: 'Add MTL / textures',
      continueWithoutMaterials: 'Continue without materials',
      selectObjCompanions: 'Select one MTL file and any referenced texture images.',
      loadedWatertight: 'Watertight mesh loaded',
      loadedNotWatertight: 'Mesh loaded · not watertight',
      verts: 'vertices',
      faces: 'faces',
    }),
  },
})

const emit = defineEmits(['upload'])

const {
  fileInput,
  companionInput,
  dragOver,
  localError,
  pendingObj,
  awaitingObjCompanions,
  browse,
  browseCompanions,
  continueWithoutMaterials,
  onFileSelected,
  onCompanionSelected,
  onDrop,
} = useFileUpload(emit, props.labels)
</script>

<style scoped>
.mesh-uploader__spinner {
  display: inline-block;
  width: 14px;
  height: 14px;
  border: 2px solid currentColor;
  border-top-color: transparent;
  border-radius: 50%;
  animation: mesh-uploader-spin 0.6s linear infinite;
}
@keyframes mesh-uploader-spin {
  to { transform: rotate(360deg); }
}
</style>
