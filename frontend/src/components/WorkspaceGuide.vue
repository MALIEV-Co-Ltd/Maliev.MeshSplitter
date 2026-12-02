<template>
  <section id="workspace-guide" ref="guide" class="workspace-guide" :class="{ 'guide-motion': motion }" :aria-label="copy.name">
    <div v-if="step === 0" class="guide-welcome">
      <div class="guide-intro">
        <span class="guide-kicker"><Compass :size="13" aria-hidden="true" />{{ copy.name }}</span>
        <h2 ref="heading" tabindex="-1" aria-describedby="guide-instructions">{{ copy.welcome }}</h2>
        <p id="guide-instructions" role="status">{{ busy ? copy.loading : hasMesh ? copy.inNewTab : copy.pickSample }}</p>
      </div>
      <div class="guide-projects">
        <component
          :is="hasMesh ? 'a' : 'button'" v-for="project in guideProjects" :key="project.id"
          class="guide-project" :type="hasMesh ? undefined : 'button'"
          :href="hasMesh ? projectLink(project.id) : undefined" :target="hasMesh ? '_blank' : undefined"
          :rel="hasMesh ? 'noopener' : undefined" :disabled="hasMesh ? undefined : busy || loading"
          @click="!hasMesh && startProject(project)"
        >
          <span class="guide-photo" :class="project.id" aria-hidden="true">
            <img :src="project.image" alt="" class="guide-photo-front" />
            <img :src="project.image" alt="" class="guide-photo-back" />
          </span>
          <span class="guide-project-text"><strong>{{ project.name[locale] }}</strong><small>{{ project.detail[locale] }}</small></span>
          <ExternalLink v-if="hasMesh" :size="13" aria-hidden="true" />
          <ChevronRight v-else :size="14" aria-hidden="true" />
        </component>
      </div>
      <button class="guide-primary guide-start" type="button" :disabled="busy || loading" @click="setStep(hasMesh ? 2 : 1)">
        {{ hasMesh ? copy.guideModel : copy.start }}<ArrowRight :size="14" aria-hidden="true" />
      </button>
    </div>
    <div v-else class="guide-step">
      <div class="guide-step-copy" :key="active.id">
        <div class="guide-kicker">
          <span>{{ copy.name }}</span>
          <span class="guide-count">{{ step }} / {{ steps.length }}</span>
          <span class="guide-progress" aria-hidden="true"><i v-for="n in steps.length" :key="n" :class="{ filled: n <= step }"></i></span>
        </div>
        <h2 ref="heading" tabindex="-1" aria-describedby="guide-instructions">{{ active.title }}</h2>
        <p id="guide-instructions">{{ active.body }}</p>
      </div>
      <nav class="guide-controls" :aria-label="copy.navigation">
        <button type="button" class="guide-back" @click="setStep(step - 1)"><ChevronLeft :size="14" aria-hidden="true" />{{ copy.back }}</button>
        <button v-if="step < steps.length" type="button" class="guide-primary" @click="setStep(step + 1)">{{ copy.next }}<ArrowRight :size="14" aria-hidden="true" /></button>
        <button v-else type="button" class="guide-primary" @click="dismiss">{{ copy.finish }}<Check :size="14" aria-hidden="true" /></button>
      </nav>
    </div>
    <button class="guide-dismiss" type="button" :aria-label="copy.skip" :title="copy.skip" @click="dismiss">
      <X :size="16" aria-hidden="true" />
    </button>
    <p v-if="loadError" class="guide-error" role="alert">{{ copy.error }}</p>
  </section>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowRight, Check, ChevronLeft, ChevronRight, Compass, ExternalLink, X } from '@lucide/vue'
import { guideProjects } from '../lib/guideProjects'

const props = defineProps({
  locale: { type: String, required: true },
  mobile: Boolean,
  motion: Boolean,
  hasMesh: Boolean,
  loading: Boolean,
  splitMode: { type: String, required: true },
  loadProject: { type: Function, required: true },
  initialProject: String,
})

const emit = defineEmits(['dismiss', 'reveal'])
const text = {
  en: {
    name: 'Workspace guide', navigation: 'Guide navigation', welcome: 'Try your first cut',
    pickSample: 'Open a sample project or follow the guide with your own model.',
    inNewTab: 'Follow along with your model, or open a sample in a new tab.',
    start: 'Start guide', guideModel: 'Guide this model', back: 'Back', next: 'Next', finish: 'Finish', skip: 'Skip guide',
    error: 'Couldn’t load the sample. Try opening it again.', loading: 'Opening sample project…',
    upload: ['Open a model', 'Choose an STL, 3MF or OBJ. For a painted OBJ, include its material and texture files.'],
    volume: ['Set the build volume', 'Choose your printer or enter its X, Y and Z limits in millimetres. The preview shows how the model fits.'],
    scale: ['Set the finished size', 'Change one dimension to scale the whole model. Use millimetres for the final assembled size.'],
    cut: ['Choose a cut', 'Use Build volume to fit your printer. For a sculpture, choose Cut plane, then draw a line across the model where you want the seam.'],
    run: ['Split the model', 'Choose an alignment connector, then run the split. The editor creates parts you can inspect before exporting.'],
    plane: ['Cut with the plane', 'Move the plane through the model, then choose Cut with plane. To cut again, choose a part as the next target.'],
    parts: ['Inspect the parts', 'Select a part in the list or on the model to isolate it. Select it again to bring the assembly back.'],
    export: ['Download the package', 'After splitting, use the download control for the part STLs and PDF assembly guide. Review the export cost on the button.'],
  },
  th: {
    name: 'คู่มือพื้นที่ทำงาน', navigation: 'การนำทางในคู่มือ', welcome: 'ลองตัดโมเดลชิ้นแรก',
    pickSample: 'เปิดโปรเจกต์ตัวอย่าง หรือทำตามคู่มือด้วยโมเดลของคุณเอง',
    inNewTab: 'ใช้โมเดลของคุณตามคู่มือ หรือเปิดตัวอย่างในแท็บใหม่',
    start: 'เริ่มคู่มือ', guideModel: 'ใช้คู่มือกับโมเดลนี้', back: 'ย้อนกลับ', next: 'ถัดไป', finish: 'เสร็จสิ้น', skip: 'ข้ามคู่มือ',
    error: 'โหลดตัวอย่างไม่สำเร็จ กรุณาลองเปิดอีกครั้ง', loading: 'กำลังเปิดโปรเจกต์ตัวอย่าง…',
    upload: ['เปิดไฟล์โมเดล', 'เลือกไฟล์ STL, 3MF หรือ OBJ หากไฟล์ OBJ มีสี ให้แนบไฟล์วัสดุและไฟล์ภาพพื้นผิวด้วย'],
    volume: ['กำหนดพื้นที่พิมพ์', 'เลือกรุ่นเครื่องพิมพ์ หรือกรอกระยะ X, Y และ Z เป็นมิลลิเมตร ดูว่าโมเดลพอดีกับพื้นที่พิมพ์หรือไม่ในภาพตัวอย่าง'],
    scale: ['กำหนดขนาดชิ้นงาน', 'แก้ไขขนาดแกนใดแกนหนึ่งเพื่อปรับทั้งโมเดลตามสัดส่วน ใช้ขนาดหลังประกอบเป็นมิลลิเมตร'],
    cut: ['เลือกแนวตัด', 'เลือกพื้นที่พิมพ์เพื่อแบ่งชิ้นงานตามขนาดเครื่อง ถ้าต้องการกำหนดรอยต่อบนงานประติมากรรม ให้เลือกระนาบตัด แล้วลากเส้นผ่านโมเดลตรงที่ต้องการตัด'],
    run: ['แบ่งโมเดล', 'เลือกตัวเชื่อมช่วยจัดแนวก่อนกดแบ่งโมเดล จากนั้นตรวจดูแต่ละชิ้นได้ก่อนส่งออก'],
    plane: ['ตัดด้วยระนาบ', 'เลื่อนระนาบให้ผ่านเนื้อโมเดลแล้วกดตัดด้วยระนาบ หากต้องการตัดอีกครั้ง ให้เลือกชิ้นงานที่จะตัดเป็นชิ้นถัดไป'],
    parts: ['ตรวจดูชิ้นส่วน', 'เลือกชิ้นส่วนจากรายการหรือบนโมเดลเพื่อดูเฉพาะชิ้นนั้น เลือกซ้ำเพื่อกลับไปดูโมเดลทั้งชุด'],
    export: ['ดาวน์โหลดแพ็กเกจ', 'หลังแบ่งโมเดล ใช้ปุ่มดาวน์โหลดเพื่อรับไฟล์ STL ของชิ้นส่วนและคู่มือประกอบ PDF ตรวจดูค่าใช้จ่ายที่แสดงบนปุ่มก่อนส่งออก'],
  },
}

const step = ref(0)
const guide = ref(null)
const heading = ref(null)
const busy = ref(false)
const loadError = ref(false)
const copy = computed(() => text[props.locale])
const steps = computed(() => ['upload', 'volume', 'scale', 'cut', 'run', 'parts', 'export'].map(id => {
  const [title, body] = copy.value[id === 'run' && props.splitMode === 'plane' ? 'plane' : id]
  return { id, title, body }
}))
const active = computed(() => steps.value[step.value - 1])
let highlighted = null
let mounted = false

function removeHighlight() {
  highlighted?.removeAttribute('data-guide-current')
  highlighted = null
}

async function highlightControl() {
  removeHighlight()
  const id = active.value?.id
  emit('reveal', id)
  await nextTick()
  if (!mounted || !id || id !== active.value?.id) return
  // Mobile config lives inside accordions. Reveal the section before locating
  // the real, interactive control in the current layout.
  const selector = {
    cut: '[data-guide="cut"] fieldset',
    run: props.mobile ? '[data-testid="bar-split"]' : '[data-guide="cut"] .split-btn',
    export: props.mobile ? '[data-testid="bar-export"]' : '[data-guide="export"] button',
  }[id] || `[data-guide="${id}"]`
  highlighted = guide.value.closest('.app-shell').querySelector(selector)
  if (!highlighted) return
  highlighted.setAttribute('data-guide-current', '')
  highlighted.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
}

function setStep(value) {
  step.value = value
  nextTick(() => heading.value?.focus({ preventScroll: true }))
}
function dismiss() {
  emit('dismiss')
}
function projectLink(id) {
  const url = new URL(window.location.pathname, window.location.origin)
  url.searchParams.set('sample', id)
  url.searchParams.set('lang', props.locale)
  return url.pathname + url.search
}
async function startProject(project) {
  if (busy.value || props.loading || props.hasMesh) return
  busy.value = true
  loadError.value = false
  try {
    const opened = await props.loadProject(project)
    if (mounted && opened) setStep(2)
  } catch {
    loadError.value = true
  } finally {
    busy.value = false
  }
}
function handleEscape(event) {
  if (event.key === 'Escape' && !event.defaultPrevented &&
      (guide.value?.contains(document.activeElement) || document.activeElement === document.body)) {
    dismiss()
  }
}
watch([step, () => props.mobile], highlightControl, { flush: 'post' })
onMounted(() => {
  mounted = true
  window.addEventListener('keydown', handleEscape)
  const initial = guideProjects.find(project => project.id === props.initialProject)
  if (initial) startProject(initial)
})
onBeforeUnmount(() => {
  mounted = false
  removeHighlight()
  window.removeEventListener('keydown', handleEscape)
})
defineExpose({ focus: () => heading.value?.focus({ preventScroll: true }) })
</script>

<style src="./workspace-guide.css"></style>
