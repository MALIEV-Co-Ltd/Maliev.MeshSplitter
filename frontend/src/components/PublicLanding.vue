<template>
  <main class="landing-shell" :lang="locale" :class="{ 'landing-dark': isDark, 'motion-on': running }">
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
          <MotionButton :running="running" :locale="locale" @toggle="emit('toggle-motion')" />
          <button type="button" :aria-label="copy.theme" @click="emit('toggle-theme')">
            <SunIcon v-if="isDark" :size="18" /><MoonIcon v-else :size="18" />
          </button>
          <button type="button" :lang="locale === 'th' ? 'en' : 'th'" @click="emit('toggle-locale')">{{ localeLabel }}</button>
        </div>
      </div>
    </header>

    <section id="overview" class="studio">
      <div class="frame studio-layout">
        <div class="hero-copy">
          <h1>{{ copy.headline }}</h1>
          <p class="lede">{{ copy.lede }}</p>
          <div class="hero-actions">
            <a class="action primary" :href="editorUrl">{{ copy.launch }} <ArrowUpRight :size="19" /></a>
            <a class="action watch" href="#demo"><Play :size="16" />{{ copy.watch }}</a>
          </div>
          <p class="free-note">{{ copy.freeNote }}</p>
        </div>
        <TrefoilStudy :locale="locale" :copy="copy" :running="running" @request-play="emit('toggle-motion')" />
      </div>
    </section>

    <section id="how-it-works" class="frame chapter workflow">
      <div>
        <MotionStudy phase="cut" :running="running" />
        <h2>{{ copy.workflowTitle }}</h2>
        <ol id="walkthrough-steps" class="steps">
          <li v-for="(step, i) in copy.steps" :key="i">
            <h3>{{ step[0] }}</h3>
            <p>{{ step[1] }}</p>
          </li>
        </ol>
      </div>
      <figure id="demo" class="demo">
        <video :key="locale" :poster="demo.poster" width="1000" height="800" muted playsinline controls preload="none"
          :aria-label="copy.demo" aria-describedby="walkthrough-steps">
          <source :src="demo.webm" type="video/webm" />
          <source :src="demo.mp4" type="video/mp4" />
          <track kind="captions" :src="demo.captions" :srclang="locale" :label="locale === 'th' ? 'ไทย' : 'English'" />
        </video>
        <figcaption>{{ copy.demo }} <span>0:20</span></figcaption>
      </figure>
    </section>

    <AdPlacement placement="after-walkthrough" :locale="locale" />

    <section id="capabilities" class="inspection">
      <div class="frame chapter inspect-layout">
        <figure class="workspace">
          <img :src="locale === 'th' ? workspaceThImage : workspaceImage" loading="lazy" width="1440" height="960" :alt="copy.workspaceAlt" />
        </figure>
        <div>
          <MotionStudy phase="inspect" :running="running" />
          <h2>{{ copy.inspectTitle }}</h2>
          <p>{{ copy.inspectBody }}</p>
          <ul class="feature-list">
            <li v-for="feature in copy.checks" :key="feature"><Check :size="18" />{{ feature }}</li>
          </ul>
          <a class="inline-link" :href="`${launchUrl}?sample=folded-column&lang=${locale}`">{{ copy.trySculpture }} <ArrowUpRight :size="16" /></a>
        </div>
      </div>
    </section>

    <section id="pricing" class="frame chapter free-access" :aria-label="copy.prices">
      <div>
        <MotionStudy phase="join" :running="running" />
        <h2>{{ copy.freeTitle }}</h2>
        <p>{{ copy.freeBody }}</p>
      </div>
      <a class="action primary" :href="editorUrl">{{ copy.openFree }} <ArrowUpRight :size="18" /></a>
    </section>
    <footer class="frame footer">
      <a :href="shopUrl">{{ copy.shop }}</a>
      <a href="#overview">{{ copy.top }} ↑</a>
    </footer>
  </main>
</template>

<script setup>
import { computed } from 'vue'
import { Sun as SunIcon, Moon as MoonIcon, ArrowUpRight, Play, Check } from '@lucide/vue'
import logoBlack from '../assets/logos/maliev-wordmark-black.svg'
import logoWhite from '../assets/logos/maliev-wordmark-white.svg'
import AdPlacement from './AdPlacement.vue'
import MotionButton from './MotionButton.vue'
import MotionStudy from './MotionStudy.vue'
import TrefoilStudy from './TrefoilStudy.vue'
import workspaceImage from '../assets/mesh-splitter-workspace.webp'
import workspaceThImage from '../assets/mesh-splitter-workspace-th.webp'
import demoEnPoster from '../assets/mesh-splitter-demo-en.webp'
import demoThPoster from '../assets/mesh-splitter-demo-th.webp'
import demoEnWebm from '../assets/walkthrough-en.webm'
import demoThWebm from '../assets/walkthrough-th.webm'
import demoEnMp4 from '../assets/walkthrough-en.mp4'
import demoThMp4 from '../assets/walkthrough-th.mp4'
import demoEnCaptions from '../assets/walkthrough-en.vtt?url&no-inline'
import demoThCaptions from '../assets/walkthrough-th.vtt?url&no-inline'

const walkthroughs = {
  en: { poster: demoEnPoster, webm: demoEnWebm, mp4: demoEnMp4, captions: demoEnCaptions },
  th: { poster: demoThPoster, webm: demoThWebm, mp4: demoThMp4, captions: demoThCaptions },
}
const props = defineProps({
  homeUrl: { type: String, default: 'https://shop.maliev.com/' },
  launchUrl: { type: String, required: true },
  locale: { type: String, default: 'en' },
  running: Boolean,
  isDark: { type: Boolean, default: false },
})
const emit = defineEmits(['toggle-locale', 'toggle-theme', 'toggle-motion'])

// The dark wordmark vanishes on the dark-mode header, so swap to the white one.
const shopUrl = computed(() => props.locale === 'th' ? new URL('/th', props.homeUrl).href : props.homeUrl)
const demo = computed(() => walkthroughs[props.locale] || walkthroughs.en)
const editorUrl = computed(() => `${props.launchUrl}?lang=${props.locale}`)
const logoSrc = computed(() => (props.isDark ? logoWhite : logoBlack))

const translations = {
  en: {
    shop: 'MALIEV shop', navigation: 'MeshSplitter navigation', workflow: 'How it works', features: 'Inside the app',
    prices: 'Free access', theme: 'Switch light or dark theme', launch: 'Launch MeshSplitter',
    headline: 'Print larger than your build plate.',
    lede: 'Cut an STL, OBJ or 3MF model into pieces that fit your printer. Download the labeled parts with a PDF guide to put them back together.',
    watch: 'Watch the demo', freeNote: 'Free to use · Unlimited exports',
    sample: 'Trefoil knot · 4 parts', loop: 'Loop',
    filmAlt: 'A violet trefoil is cut into four parts, exposing their peach cut faces. The pieces then fit back together.', view: 'Model view', assembled: 'Assembled', split: 'Split parts',
    splitAlt: 'Four violet pieces of a trefoil knot, separated to show their cut faces.',
    assembledAlt: 'The same four pieces joined into a continuous trefoil knot.',
    workflowTitle: 'From one STL to a set of parts',
    steps: [
      ['Set the print volume', 'Load your STL, set the scale, and choose a printer preset or enter your usable print dimensions.'],
      ['Choose the split', 'Draw a straight cut across your sculpture, then select a piece to cut again. For regular parts, split to fit your printer’s build volume.'],
      ['Export and assemble', 'Download one ZIP with the labeled STL files and a PDF assembly guide.'],
    ],
    demo: 'MeshSplitter walkthrough',
    inspectTitle: 'Check the fit before you export',
    trySculpture: 'Try the folded-column sculpture',
    inspectBody: 'Select a cut piece directly on the model. Inspect it from any angle or cut it again while the other pieces stay in place.',
    checks: ['Review model dimensions and part labels', 'Inspect mesh integrity before export', 'Check the position of alignment connectors'],
    workspaceAlt: 'MeshSplitter workspace showing a trefoil knot split into four labeled, color-coded parts for a 135 × 245 × 200 mm build volume.',
    freeTitle: 'Every cut and download is free.',
    freeBody: 'Open the editor as a guest. Split your model as many times as you like and download the labeled STLs and assembly PDF together.',
    openFree: 'Open the free editor', top: 'Back to top',
  },
  th: {
    shop: 'ร้าน MALIEV', navigation: 'เมนู MeshSplitter', workflow: 'วิธีใช้', features: 'ดูตัวอย่างในแอป',
    prices: 'ใช้งานฟรี', theme: 'สลับธีมสว่างหรือมืด', launch: 'เปิด MeshSplitter',
    headline: 'พิมพ์โมเดลใหญ่กว่าฐานพิมพ์',
    lede: 'แบ่งโมเดล STL, OBJ หรือ 3MF ให้แต่ละชิ้นพอดีกับเครื่องพิมพ์ของคุณ ดาวน์โหลดไฟล์ชิ้นส่วนที่มีหมายเลขกำกับ พร้อมคู่มือประกอบ PDF',
    watch: 'ดูวิดีโอสาธิต', freeNote: 'ใช้งานฟรี · ส่งออกไฟล์ได้ไม่จำกัด',
    sample: 'ปมสามแฉก · 4 ชิ้น', loop: 'เล่นวน',
    filmAlt: 'ปมสามแฉกสีม่วงถูกตัดเป็นสี่ชิ้น เห็นหน้าตัดสีพีช ก่อนที่ชิ้นส่วนจะประกอบกลับเข้าที่', view: 'มุมมองโมเดล', assembled: 'ประกอบแล้ว', split: 'แยกชิ้น',
    splitAlt: 'โมเดลปมสามแฉกสีม่วงแยกเป็นสี่ชิ้นให้เห็นหน้าตัด',
    assembledAlt: 'ชิ้นส่วนทั้งสี่ประกอบกลับเป็นปมสามแฉก',
    workflowTitle: 'จากไฟล์ STL สู่ชิ้นส่วนพร้อมพิมพ์',
    steps: [
      ['กำหนดพื้นที่พิมพ์', 'เปิดไฟล์ STL ปรับขนาดโมเดล แล้วเลือกเครื่องพิมพ์จากรายการ หรือระบุขนาดพื้นที่พิมพ์เอง'],
      ['เลือกแนวแบ่งชิ้นงาน', 'ลากเส้นตรงผ่านงานประติมากรรมในตำแหน่งที่ต้องการตัด แล้วเลือกชิ้นที่ต้องการตัดต่อ สำหรับชิ้นงานทรงเรียบง่าย เลือกแบ่งตามพื้นที่พิมพ์ของเครื่องได้'],
      ['ส่งออกไฟล์และประกอบ', 'ดาวน์โหลดไฟล์ ZIP ที่รวมไฟล์ STL ของแต่ละชิ้นพร้อมหมายเลข และคู่มือประกอบแบบ PDF'],
    ],
    demo: 'วิดีโอสาธิตการใช้ MeshSplitter',
    inspectTitle: 'ตรวจชิ้นส่วนก่อนส่งออก',
    trySculpture: 'ลองตัดประติมากรรมเสาพับ',
    inspectBody: 'แตะบนโมเดลเพื่อเลือกชิ้นส่วนที่ตัดแล้ว หมุนดูรอบชิ้น หรือตัดชิ้นนั้นซ้ำได้โดยชิ้นอื่นยังอยู่ที่เดิม',
    checks: ['ดูขนาดโมเดลและหมายเลขชิ้นส่วน', 'ตรวจความสมบูรณ์ของผิวโมเดลก่อนส่งออก', 'ตรวจตำแหน่งตัวต่อที่รอยประกบ'],
    workspaceAlt: 'หน้าจอ MeshSplitter แสดงโมเดลปมสามแฉกที่แบ่งเป็นสี่ชิ้นสำหรับพื้นที่พิมพ์ 135 × 245 × 200 มม. แต่ละชิ้นมีชื่อกำกับและสีต่างกัน',
    freeTitle: 'แบ่งชิ้นงานและดาวน์โหลดฟรี',
    freeBody: 'เปิดแอปแล้วเริ่มตัดโมเดลได้ทันทีโดยไม่ต้องสมัครสมาชิก จะปรับแนวตัดกี่ครั้งก็ได้ เมื่อพร้อมพิมพ์ ดาวน์โหลดไฟล์ STL ที่มีหมายเลขกำกับพร้อมคู่มือประกอบ PDF ได้ในไฟล์เดียว',
    openFree: 'เปิดแอปฟรี', top: 'กลับขึ้นด้านบน',
  },
}

const copy = computed(() => translations[props.locale] || translations.en)
const localeLabel = computed(() => (props.locale === 'th' ? 'English' : 'ไทย'))

</script>

<style scoped src="./public-landing.css"></style>
