<template>
  <main class="landing-shell" :lang="locale">
    <header class="lnd-header">
      <a class="lnd-logo" :href="shopUrl" :aria-label="copy.actions.shopHome">
        <img :src="logoSrc" alt="MALIEV" />
      </a>
      <nav class="lnd-nav">
        <a href="#">{{ copy.nav.home }}</a>
        <a href="#capabilities">{{ copy.nav.capabilities }}</a>
        <a href="#how-it-works">{{ copy.nav.workflow }}</a>
        <a href="#pricing">{{ copy.nav.pricing }}</a>
      </nav>
      <div class="lnd-header-right">
        <div class="lnd-toggles">
          <button class="lnd-icon-btn" type="button" :aria-label="copy.actions.toggleTheme" @click="emit('toggle-theme')">
            <SunIcon v-if="isDark" :size="16" :stroke-width="1.75" />
            <MoonIcon v-else :size="16" :stroke-width="1.75" />
          </button>
          <button class="lnd-icon-btn lnd-icon-btn--text" type="button" @click="emit('toggle-locale')">{{ localeLabel }}</button>
        </div>
        <span v-if="hasAccountData" class="lnd-credit-chip">
          {{ account.freeRemaining }} {{ copy.credit.free }} &middot; {{ account.paidCredits }} {{ copy.credit.credits }}
        </span>
        <span v-else-if="creditsLoading" class="lnd-credit-chip lnd-credit-chip--loading">{{ copy.credit.loading }}</span>
        <a v-else class="lnd-btn lnd-btn-outline" :href="signInUrl">{{ copy.actions.signIn }}</a>
        <a class="lnd-btn lnd-btn-ink" :href="launchUrl">{{ copy.actions.launch }}</a>
      </div>
    </header>

    <section class="landing-hero">
      <div class="landing-copy">
        <p class="landing-kicker">{{ copy.hero.kicker }}</p>
        <h1>{{ copy.hero.title }}</h1>
        <p class="landing-lede">{{ copy.hero.lede }}</p>
        <div class="landing-actions">
          <a class="landing-primary" :href="launchUrl">{{ copy.actions.launch }}</a>
          <a class="landing-secondary" href="#demo">{{ copy.video.link }}</a>
          <a class="landing-secondary" href="#pricing">{{ copy.actions.viewPricing }}</a>
        </div>
        <dl class="landing-proof">
          <div>
            <dt>{{ pricing.freeGenerationsPerMonth }}</dt>
            <dd>{{ copy.proof.free }}</dd>
          </div>
          <div>
            <dt>STL + PDF</dt>
            <dd>{{ copy.proof.package }}</dd>
          </div>
        </dl>
      </div>

      <div class="mesh-stage">
        <div class="splitter-visual">
          <img
            :src="heroImageUrl"
            :alt="copy.hero.alt"
          />
        </div>
      </div>
    </section>

    <section id="demo" class="landing-band video-band" aria-labelledby="demo-title">
      <div class="section-heading">
        <h2 id="demo-title">{{ copy.video.title }}</h2>
      </div>
      <div class="promo-video-frame">
        <video
          class="promo-video"
          :src="promoVideoUrl"
          :poster="demoPosterUrl"
          muted
          playsinline
          controls
          preload="metadata"
          :aria-label="copy.video.title"
        ></video>
      </div>
    </section>

    <section id="pricing" class="pricing-section" :aria-label="copy.nav.pricing">
      <div class="pricing-shell">
        <div class="pricing-heading">
          <p>{{ copy.nav.pricing }}</p>
          <h2>{{ copy.pricing.title }}</h2>
          <span>{{ copy.pricing.lede }}</span>
        </div>
        <div class="pricing-grid">
          <article class="pricing-card free-plan">
            <div class="pricing-card-top">
              <p class="plan-eyebrow">{{ copy.pricing.freePlan }}</p>
              <h3>{{ copy.pricing.freeExports(pricing.freeGenerationsPerMonth) }}</h3>
              <p class="plan-price">
                <span>{{ copy.credit.freeLabel }}</span>
                <small>{{ copy.pricing.perMonth }}</small>
              </p>
              <p class="plan-summary">{{ copy.pricing.freeSummary }}</p>
              <a class="plan-cta" :href="hasAccountData ? launchUrl : signInUrl">{{ hasAccountData ? copy.actions.launch : copy.actions.signInStart }}</a>
            </div>
            <div class="plan-features">
              <p>{{ copy.pricing.includes }}</p>
              <ul>
                <li v-for="feature in copy.pricing.freeFeatures" :key="feature">{{ feature }}</li>
              </ul>
            </div>
          </article>

          <a
            v-for="pack in pricing.creditPacks"
            :key="pack.sku"
            class="pricing-card price-plan"
            :href="productUrl(pack)"
          >
            <div class="pricing-card-top">
              <div class="plan-title-row">
                <p class="plan-eyebrow">{{ pack.name }}</p>
              </div>
              <h3>{{ pack.credits }} {{ copy.credit.credits }}</h3>
              <p class="plan-price">
                <span>{{ formatPrice(pack.priceCents, pack.currency) }}</span>
                <small>{{ pricePerCredit(pack) }} / {{ copy.pricing.exportUnit }}</small>
              </p>
              <span class="plan-cta">{{ copy.actions.buyCredits }}</span>
            </div>
            <div class="plan-features">
              <p>{{ copy.pricing.includes }}</p>
              <ul>
                <li>{{ pack.credits }} {{ copy.pricing.paidExports }}</li>
                <li v-for="feature in copy.pricing.paidFeatures" :key="feature">{{ feature }}</li>
              </ul>
            </div>
          </a>
        </div>
      </div>
    </section>

    <section id="how-it-works" class="landing-band workflow-band" :aria-label="copy.nav.workflow">
      <div class="section-heading">
        <p>{{ copy.nav.workflow }}</p>
        <h2>{{ copy.workflowTitle }}</h2>
      </div>
      <div class="workflow-grid">
        <article v-for="step in workflow" :key="step.title">
          <span>{{ step.number }}</span>
          <h3>{{ step.title }}</h3>
          <p>{{ step.copy }}</p>
        </article>
      </div>
    </section>

    <section id="capabilities" class="landing-band capability-band" :aria-label="copy.nav.capabilities">
      <div class="capability-copy">
        <h2>{{ copy.capabilityTitle }}</h2>
        <p>{{ copy.capabilityCopy }}</p>
      </div>
      <div class="capability-list">
        <div v-for="item in capabilities" :key="item.title">
          <strong>{{ item.title }}</strong>
          <span>{{ item.copy }}</span>
        </div>
      </div>
    </section>

    <section class="landing-cta">
      <div>
        <h2>{{ copy.cta.title }}</h2>
      </div>
      <a class="landing-primary" :href="launchUrl">{{ copy.actions.launch }}</a>
    </section>
  </main>
</template>

<script setup>
import { computed } from 'vue'
import { Sun as SunIcon, Moon as MoonIcon } from '@lucide/vue'
import logoBlack from '../assets/logos/maliev-wordmark-black.svg'
import logoWhite from '../assets/logos/maliev-wordmark-white.svg'
import heroImageUrl from '../assets/mesh-splitter-hero.webp'
import demoPosterUrl from '../assets/mesh-splitter-demo.webp'

// Square promo video, hosted on Shopify's CDN (too large to bundle in the app).
const promoVideoUrl = 'https://cdn.shopify.com/videos/c/o/v/98eb9a0da3d54a8cae7010bcf57fdb9e.mp4'
const props = defineProps({
  pricing: { type: Object, required: true },
  account: { type: Object, required: true },
  hasAccountData: { type: Boolean, default: false },
  creditsLoading: { type: Boolean, default: false },
  storeDomain: { type: String, default: '' },
  homeUrl: { type: String, default: 'https://shop.maliev.com/' },
  launchUrl: { type: String, required: true },
  signInUrl: { type: String, default: '/account/login' },
  locale: { type: String, default: 'en' },
  isDark: { type: Boolean, default: false },
})
const emit = defineEmits(['toggle-locale', 'toggle-theme'])

// The dark wordmark vanishes on the dark-mode header, so swap to the white one.
const shopUrl = computed(() => props.locale === 'th' ? new URL('/th', props.homeUrl).href : props.homeUrl)
const logoSrc = computed(() => (props.isDark ? logoWhite : logoBlack))

const translations = {
  en: {
    nav: { home: 'Home', capabilities: 'Capabilities', workflow: 'How it works', pricing: 'Pricing' },
    actions: { shopHome: 'MALIEV shop', signIn: 'Sign in', signInStart: 'Sign in to start', launch: 'Launch MeshSplitter', viewPricing: 'View pricing', buyCredits: 'Buy credits', toggleTheme: 'Toggle light / dark theme' },
    credit: { free: 'free', credits: 'credits', loading: 'Credits loading', freeLabel: 'Free' },
    hero: {
      kicker: 'MALIEV MeshSplitter',
      alt: 'A rabbit model divided into labeled parts inside the printer build volume.',
      title: 'Split oversized STL files into print-ready, labeled parts.',
      lede: 'Set your printer’s build volume and preview how the model fits together. Download the labeled STL parts and a PDF assembly guide in one ZIP.',
    },
    proof: { free: 'free exports monthly', package: 'export package' },
    video: {
      link: 'Watch the demo',
      title: 'Watch a model split into printable parts',
    },
    pricing: {
      title: 'Start free, then buy export credits only when needed.',
      lede: 'Test the workflow with monthly free exports. Pay only when you download more STL + PDF ZIP packages.',
      freePlan: 'Free monthly plan',
      freeExports: count => `${count} exports`,
      perMonth: 'per month',
      freeSummary: 'Included for every signed-in customer to test real models first.',
      includes: 'Includes',
      exportUnit: 'export',
      paidExports: 'paid exports after free allowance',
      freeFeatures: ['Upload and inspect STL files', 'Scale and define printer build volume', 'Split, label, review, and export packages', 'Resets every calendar month'],
      paidFeatures: ['Credits stay in your customer account', 'One ZIP with labeled STLs and PDF guide', 'Export receipt linked to your account'],
    },
    workflowTitle: 'How to split and export an STL',
    capabilityTitle: 'Inspect the parts before you export',
    capabilityCopy: 'Rotate the split model in 3D to check the labels and connector positions. The app checks the mesh for gaps before export.',
    cta: { title: 'Try it with your STL file' },
    workflow: [
      { number: '01', title: 'Upload and inspect', copy: 'Load STL geometry, read bounds, faces, vertices, and watertight status before splitting.' },
      { number: '02', title: 'Fit the printer', copy: 'Apply scale and build-volume presets for common printers or enter the exact usable chamber.' },
      { number: '03', title: 'Split with connectors', copy: 'Create labeled parts and optional alignment connectors so the assembly stays understandable.' },
      { number: '04', title: 'Download the parts', copy: 'Download labeled STL parts in a ZIP and a PDF assembly instruction sheet for the job.' },
    ],
    capabilities: [
      { title: 'Export receipt', copy: 'Downloads are tied to a signed-in customer account and export receipt.' },
      { title: 'Watertight mesh check', copy: 'The workflow validates watertight meshes and blocks broken exports.' },
      { title: 'Part labels in 3D', copy: 'Inspect split parts and labels before downloading production files.' },
      { title: 'Export allowance', copy: 'Free monthly allowance first, then paid credits through Shopify checkout.' },
    ],
  },
  th: {
    nav: { home: 'หน้าแรก', capabilities: 'ความสามารถ', workflow: 'วิธีใช้งาน', pricing: 'ราคา' },
    actions: { shopHome: 'ร้าน MALIEV', signIn: 'เข้าสู่ระบบ', signInStart: 'เข้าสู่ระบบเพื่อเริ่ม', launch: 'เปิด MeshSplitter', viewPricing: 'ดูราคา', buyCredits: 'ซื้อเครดิต', toggleTheme: 'สลับธีมสว่าง / มืด' },
    credit: { free: 'ฟรี', credits: 'เครดิต', loading: 'กำลังโหลดเครดิต', freeLabel: 'ฟรี' },
    hero: {
      kicker: 'MALIEV MeshSplitter',
      alt: 'โมเดลกระต่ายที่แบ่งเป็นชิ้นพร้อมป้ายกำกับภายในพื้นที่พิมพ์',
      title: 'แยกไฟล์ STL ขนาดใหญ่เป็นชิ้นงานพร้อมพิมพ์และมีป้ายกำกับ',
      lede: 'กำหนดพื้นที่พิมพ์ของเครื่อง แล้วดูว่าชิ้นส่วนแต่ละชิ้นประกอบกันอย่างไร ดาวน์โหลดไฟล์ STL ที่มีป้ายกำกับพร้อมคู่มือประกอบ PDF ในไฟล์ ZIP เดียว',
    },
    proof: { free: 'ส่งออกฟรีทุกเดือน', package: 'แพ็กเกจ STL + PDF' },
    video: {
      link: 'ดูวิดีโอสาธิต',
      title: 'ดูวิธีแบ่งโมเดลเป็นชิ้นสำหรับพิมพ์',
    },
    pricing: {
      title: 'เริ่มใช้ฟรี แล้วซื้อเครดิตเมื่อจำเป็นต้องส่งออกเพิ่ม',
      lede: 'ทดลองขั้นตอนการทำงานด้วยสิทธิ์ส่งออกฟรีรายเดือน จ่ายเงินเฉพาะเมื่อดาวน์โหลดแพ็กเกจ STL + PDF เพิ่ม',
      freePlan: 'แผนใช้ฟรีรายเดือน',
      freeExports: count => `ส่งออก ${count} ครั้ง`,
      perMonth: 'ต่อเดือน',
      freeSummary: 'มีให้ลูกค้าที่เข้าสู่ระบบทุกคน เพื่อทดลองกับโมเดลจริงก่อนจ่ายเงิน',
      includes: 'รวม',
      exportUnit: 'การส่งออก',
      paidExports: 'การส่งออกแบบชำระเงินหลังใช้สิทธิ์ฟรี',
      freeFeatures: ['อัปโหลดและตรวจสอบไฟล์ STL', 'ปรับสเกลและกำหนดพื้นที่พิมพ์', 'แยกชิ้นงาน ใส่ป้าย ตรวจสอบ และส่งออก', 'รีเซ็ตใหม่ทุกเดือน'],
      paidFeatures: ['เครดิตอยู่ในบัญชีลูกค้า', 'ZIP เดียวพร้อม STL ที่ติดป้ายและคู่มือ PDF', 'รหัสอ้างอิงการส่งออกที่ผูกกับบัญชี'],
    },
    workflowTitle: 'วิธีแบ่งโมเดลและส่งออกไฟล์ STL',
    capabilityTitle: 'ตรวจชิ้นงานก่อนส่งออก',
    capabilityCopy: 'หมุนโมเดลในมุมมอง 3 มิติเพื่อตรวจป้ายชิ้นส่วนและตำแหน่งตัวต่อ ระบบตรวจว่าผิวโมเดลปิดสนิทก่อนส่งออก',
    cta: { title: 'ลองแบ่งไฟล์ STL ของคุณ' },
    workflow: [
      { number: '01', title: 'อัปโหลดและตรวจสอบ', copy: 'โหลด STL อ่านขนาด จำนวนหน้า จุดยอด และสถานะ watertight ก่อนแยกชิ้นงาน' },
      { number: '02', title: 'ปรับให้พอดีเครื่องพิมพ์', copy: 'ใช้พรีเซ็ตพื้นที่พิมพ์ของเครื่องยอดนิยม หรือใส่ขนาดพื้นที่ใช้งานจริงเอง' },
      { number: '03', title: 'แยกชิ้นพร้อมตัวต่อ', copy: 'สร้างชิ้นงานมีป้ายกำกับและตัวต่อช่วยจัดแนว เพื่อให้ประกอบง่าย' },
      { number: '04', title: 'ส่งออกแพ็กเกจ', copy: 'ดาวน์โหลด STL ที่ติดป้ายใน ZIP พร้อม PDF คู่มือประกอบสำหรับงานนั้น' },
    ],
    capabilities: [
      { title: 'หลักฐานการส่งออก', copy: 'การดาวน์โหลดผูกกับบัญชีลูกค้าและรหัสอ้างอิงการส่งออก' },
      { title: 'ตรวจผิวโมเดล', copy: 'ระบบตรวจสอบเมช watertight และป้องกันการส่งออกไฟล์ที่เสีย' },
      { title: 'ดูป้ายชิ้นส่วนในมุมมอง 3 มิติ', copy: 'ดูชิ้นงานที่แยกและป้ายกำกับก่อนดาวน์โหลดไฟล์ผลิตจริง' },
      { title: 'สิทธิ์ส่งออก', copy: 'เริ่มจากสิทธิ์ฟรีรายเดือน แล้วซื้อเครดิตผ่าน Shopify checkout' },
    ],
  },
}

const copy = computed(() => translations[props.locale] || translations.en)
const workflow = computed(() => copy.value.workflow)
const capabilities = computed(() => copy.value.capabilities)
const localeLabel = computed(() => (props.locale === 'th' ? 'English' : 'ไทย'))

function productUrl(pack) {
  if (!pack?.handle) return '#pricing'
  const prefix = props.locale === 'th' ? '/th' : ''
  const path = `${prefix}/products/${pack.handle}`
  return props.storeDomain ? `https://${props.storeDomain}${path}` : path
}

function formatPrice(priceCents, currency) {
  const hasFraction = priceCents % 100 !== 0
  return new Intl.NumberFormat(props.locale === 'th' ? 'th-TH' : 'en-US', {
    style: 'currency',
    currency: currency || 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: hasFraction ? 2 : 0,
  }).format(priceCents / 100)
}

function pricePerCredit(pack) {
  if (!pack?.credits || !pack?.priceCents) return '—'
  return formatPrice(Math.round(pack.priceCents / pack.credits), pack.currency)
}

</script>
