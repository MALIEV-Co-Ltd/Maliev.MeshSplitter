<template>
  <main class="landing-shell" :lang="locale" :class="{ 'landing-dark': isDark }">
    <header class="lnd-header">
      <div class="frame masthead">
        <a class="lnd-logo" :href="shopUrl" :aria-label="copy.shop"><img :src="logoSrc" alt="MALIEV" /></a>
        <a class="product-name" href="#overview">MeshSplitter</a>
        <nav class="site-nav" :aria-label="copy.navigation">
          <a href="#how-it-works">{{ copy.workflow }}</a>
          <a href="#capabilities">{{ copy.features }}</a>
          <a href="#pricing">{{ copy.prices }}</a>
        </nav>
        <div class="utilities">
          <button type="button" :aria-label="copy.theme" @click="emit('toggle-theme')">
            <SunIcon v-if="isDark" :size="18" /><MoonIcon v-else :size="18" />
          </button>
          <button type="button" :lang="locale === 'th' ? 'en' : 'th'" @click="emit('toggle-locale')">{{ localeLabel }}</button>
          <span v-if="hasAccountData" class="balance">{{ copy.balance(account.freeRemaining, account.paidCredits) }}</span>
          <span v-else-if="creditsLoading" class="balance">{{ copy.loading }}</span>
          <a v-else class="sign-in" :href="signInUrl">{{ copy.signIn }}</a>
        </div>
      </div>
    </header>

    <section id="overview" class="studio">
      <div class="frame studio-layout">
        <div class="hero-copy">
          <h1>{{ copy.headline }}</h1>
          <p class="lede">{{ copy.lede }}</p>
          <div class="hero-actions">
            <a class="action primary" :href="launchUrl">{{ copy.launch }} <ArrowUpRight :size="19" /></a>
            <a class="action watch" href="#demo"><Play :size="16" />{{ copy.watch }}</a>
          </div>
          <p class="allowance">{{ copy.allowance(pricing.freeGenerationsPerMonth) }} <a href="#pricing">{{ copy.prices }}</a></p>
        </div>
        <figure class="sample">
          <div class="sample-stage">
            <img class="sample-image" :src="splitView ? splitImage : assembledImage" :alt="splitView ? copy.splitAlt : copy.assembledAlt"
              width="1200" height="900" fetchpriority="high" />
          </div>
          <figcaption>
            <span class="sample-name">{{ copy.sample }}</span>
            <div class="view-switch" role="group" :aria-label="copy.view">
              <button type="button" :aria-pressed="!splitView" @click="splitView = false">{{ copy.assembled }}</button>
              <button type="button" :aria-pressed="splitView" @click="splitView = true">{{ copy.split }}</button>
            </div>
          </figcaption>
        </figure>
      </div>
    </section>

    <section id="how-it-works" class="frame chapter workflow">
      <div>
        <h2>{{ copy.workflowTitle }}</h2>
        <ol class="steps">
          <li v-for="(step, i) in copy.steps" :key="i">
            <h3>{{ step[0] }}</h3>
            <p>{{ step[1] }}</p>
          </li>
        </ol>
      </div>
      <figure id="demo" class="demo">
        <video :src="promoVideoUrl" :poster="demoPosterUrl" muted playsinline controls preload="none" :aria-label="copy.demo"></video>
        <figcaption>{{ copy.demo }} <span>0:43</span></figcaption>
      </figure>
    </section>

    <section id="capabilities" class="inspection">
      <div class="frame chapter inspect-layout">
        <figure class="workspace">
          <img :src="workspaceImage" loading="lazy" width="1440" height="1050" :alt="copy.workspaceAlt" />
        </figure>
        <div>
          <h2>{{ copy.inspectTitle }}</h2>
          <p>{{ copy.inspectBody }}</p>
          <ul class="feature-list">
            <li v-for="feature in copy.checks" :key="feature"><Check :size="18" />{{ feature }}</li>
          </ul>
          <a class="inline-link" :href="launchUrl">{{ copy.launch }} <ArrowUpRight :size="16" /></a>
        </div>
      </div>
    </section>

    <section id="pricing" class="frame chapter pricing" :aria-label="copy.prices">
      <div class="pricing-intro">
        <h2>{{ copy.pricingTitle }}</h2>
        <p>{{ copy.pricingBody }}</p>
      </div>
      <div class="plans">
        <article class="free-plan">
          <div>
            <p>{{ copy.monthly }}</p>
            <h3>{{ copy.freeExports(pricing.freeGenerationsPerMonth) }}</h3>
            <span>{{ copy.freeBody }}</span>
          </div>
          <a class="plan-cta action" :href="hasAccountData ? launchUrl : signInUrl">{{ hasAccountData ? copy.launch : copy.start }} <ArrowUpRight :size="17" /></a>
        </article>
        <a v-for="pack in pricing.creditPacks" :key="pack.sku" class="price-plan" :href="productUrl(pack)">
          <div><p class="pack-name">{{ pack.name }}</p><h3>{{ pack.credits }} {{ copy.credits }}</h3></div>
          <div class="plan-price"><span>{{ formatPrice(pack.priceCents, pack.currency) }}</span><small>{{ pricePerCredit(pack) }} / {{ copy.exportUnit }}</small></div>
          <span class="buy">{{ copy.buy }} <ArrowUpRight :size="17" /></span>
        </a>
      </div>
    </section>
    <footer class="frame footer">
      <a :href="shopUrl">{{ copy.shop }}</a>
      <a href="#overview">{{ copy.top }} ↑</a>
    </footer>
  </main>
</template>

<script setup>
import { computed, ref } from 'vue'
import { Sun as SunIcon, Moon as MoonIcon, ArrowUpRight, Play, Check } from '@lucide/vue'
import logoBlack from '../assets/logos/maliev-wordmark-black.svg'
import logoWhite from '../assets/logos/maliev-wordmark-white.svg'
import splitImage from '../assets/trefoil-split.webp'
import assembledImage from '../assets/trefoil-assembled.webp'
import workspaceImage from '../assets/mesh-splitter-workspace.webp'
const splitView = ref(true)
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
    shop: 'MALIEV shop', navigation: 'MeshSplitter navigation', workflow: 'How it works', features: 'Inside the app',
    prices: 'Pricing', theme: 'Switch light or dark theme', signIn: 'Sign in', launch: 'Launch MeshSplitter',
    loading: 'Loading credits', balance: (free, paid) => `${free} free · ${paid} credits`,
    headline: 'Print larger than your build plate.',
    lede: 'Split an oversized STL to fit your printer. Download the labeled parts and a PDF guide to put them back together.',
    watch: 'Watch the demo', allowance: n => `${n} free exports each month when you sign in.`,
    sample: 'Trefoil knot', view: 'Model view', assembled: 'Assembled', split: 'Split parts',
    splitAlt: 'Four copper-colored pieces of a trefoil knot, separated to show their cut faces.',
    assembledAlt: 'The same four pieces joined into a continuous trefoil knot.',
    workflowTitle: 'From one STL to a set of parts',
    steps: [
      ['Set the print volume', 'Load your STL, set the scale, and choose a printer preset or enter your usable print dimensions.'],
      ['Choose the split', 'Preview the sections in 3D. Add alignment connectors where the printed pieces will meet.'],
      ['Export and assemble', 'Download one ZIP with the labeled STL files and a PDF assembly guide.'],
    ],
    demo: 'MeshSplitter walkthrough',
    inspectTitle: 'Check the fit before you export',
    inspectBody: 'Rotate the model and inspect individual parts in the workspace. Mesh processing runs in your browser.',
    checks: ['Review model dimensions and part labels', 'Inspect mesh integrity before export', 'Check the position of alignment connectors'],
    workspaceAlt: 'MeshSplitter workspace showing a cube divided into red and blue parts, with part controls and printer dimensions.',
    pricingTitle: 'Export credits', pricingBody: 'Your monthly allowance is used first. One additional credit covers one ZIP download with the STL parts and assembly guide.',
    monthly: 'Monthly allowance', freeExports: n => `${n} free exports`, freeBody: 'Included with a signed-in customer account.',
    start: 'Sign in to start', credits: 'credits', exportUnit: 'export', buy: 'Buy credits', top: 'Back to top',
  },
  th: {
    shop: 'ร้าน MALIEV', navigation: 'เมนู MeshSplitter', workflow: 'วิธีใช้', features: 'ดูตัวอย่างในแอป',
    prices: 'ราคา', theme: 'สลับธีมสว่างหรือมืด', signIn: 'เข้าสู่ระบบ', launch: 'เปิด MeshSplitter',
    loading: 'กำลังโหลดเครดิต', balance: (free, paid) => `สิทธิ์ฟรี ${free} ครั้ง · ${paid} เครดิต`,
    headline: 'พิมพ์โมเดลใหญ่กว่าฐานพิมพ์',
    lede: 'แบ่งไฟล์ STL ให้แต่ละชิ้นพอดีกับเครื่องพิมพ์ของคุณ ดาวน์โหลดไฟล์ชิ้นส่วนพร้อมหมายเลขและคู่มือ PDF สำหรับประกอบกลับเป็นโมเดลเดียว',
    watch: 'ดูวิดีโอสาธิต', allowance: n => `เข้าสู่ระบบเพื่อส่งออกไฟล์ฟรีเดือนละ ${n} ครั้ง`,
    sample: 'โมเดลปมสามแฉก', view: 'มุมมองโมเดล', assembled: 'ประกอบแล้ว', split: 'แยกชิ้น',
    splitAlt: 'โมเดลปมสามแฉกสีทองแดงแยกเป็นสี่ชิ้นให้เห็นหน้าตัด',
    assembledAlt: 'ชิ้นส่วนทั้งสี่ประกอบกลับเป็นปมสามแฉก',
    workflowTitle: 'จากไฟล์ STL สู่ชิ้นส่วนพร้อมพิมพ์',
    steps: [
      ['กำหนดพื้นที่พิมพ์', 'เปิดไฟล์ STL ปรับขนาดโมเดล แล้วเลือกเครื่องพิมพ์จากรายการ หรือระบุขนาดพื้นที่พิมพ์เอง'],
      ['เลือกแนวแบ่งชิ้นงาน', 'ดูชิ้นส่วนในมุมมอง 3 มิติ และเพิ่มตัวต่อช่วยจัดแนวตรงรอยประกบ'],
      ['ส่งออกไฟล์และประกอบ', 'ดาวน์โหลดไฟล์ ZIP ที่รวมไฟล์ STL ของแต่ละชิ้นพร้อมหมายเลข และคู่มือประกอบแบบ PDF'],
    ],
    demo: 'วิดีโอสาธิตการใช้ MeshSplitter',
    inspectTitle: 'ตรวจชิ้นส่วนก่อนส่งออก',
    inspectBody: 'หมุนโมเดลและตรวจชิ้นส่วนทีละชิ้นในแอป ระบบประมวลผลโมเดลในเบราว์เซอร์ของคุณ',
    checks: ['ดูขนาดโมเดลและหมายเลขชิ้นส่วน', 'ตรวจความสมบูรณ์ของผิวโมเดลก่อนส่งออก', 'ตรวจตำแหน่งตัวต่อที่รอยประกบ'],
    workspaceAlt: 'หน้าจอ MeshSplitter แสดงลูกบาศก์ที่แบ่งเป็นชิ้นสีแดงและสีน้ำเงิน พร้อมรายการชิ้นส่วนและขนาดพื้นที่พิมพ์',
    pricingTitle: 'เครดิตส่งออกไฟล์', pricingBody: 'ระบบใช้สิทธิ์ฟรีประจำเดือนก่อน เมื่อใช้ครบแล้ว การดาวน์โหลดไฟล์ ZIP ที่รวมไฟล์ STL และคู่มือประกอบจะใช้ครั้งละ 1 เครดิต',
    monthly: 'สิทธิ์ประจำเดือน', freeExports: n => `ส่งออกฟรี ${n} ครั้ง`, freeBody: 'สำหรับลูกค้าที่เข้าสู่ระบบ',
    start: 'เข้าสู่ระบบเพื่อเริ่มใช้', credits: 'เครดิต', exportUnit: 'ครั้ง', buy: 'ซื้อเครดิต', top: 'กลับขึ้นด้านบน',
  },
}

const copy = computed(() => translations[props.locale] || translations.en)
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

<style scoped src="./public-landing.css"></style>
