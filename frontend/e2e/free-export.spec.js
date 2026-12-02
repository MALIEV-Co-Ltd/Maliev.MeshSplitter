import { expect, test } from '@playwright/test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import { build, preview } from 'vite'

const root = fileURLToPath(new URL('../', import.meta.url))
const cube = fileURLToPath(new URL('../../test-cube.stl', import.meta.url))
let server, origin, outputDirectory

// During rollout an existing deployment may retain its previous environment.
// A guest's local export must work even when its former credit API is offline.
test.beforeAll(async () => {
  outputDirectory = await mkdtemp(join(tmpdir(), 'mesh-guest-export-'))
  await build({
    root, logLevel: 'error', base: '/', build: { outDir: outputDirectory },
    define: {
      'import.meta.env.VITE_CREDITS_ENFORCEMENT': JSON.stringify('required'),
      'import.meta.env.VITE_MESH_API_BASE_URL': JSON.stringify('/legacy-api'),
    },
  })
  server = await preview({
    root, base: '/', logLevel: 'error', build: { outDir: outputDirectory },
    preview: { host: '127.0.0.1', port: 0 },
  })
  origin = 'http://127.0.0.1:' + server.httpServer.address().port
})
test.afterAll(async () => {
  await server?.close()
  if (outputDirectory) await rm(outputDirectory, { recursive: true, force: true })
})

async function openEditor(page, lang) {
  const accountRequests = []
  await page.route(/\/(?:legacy-api|api|customer_authentication)\//, route => {
    accountRequests.push(route.request().url())
    return route.abort()
  })
  await page.goto(origin + (lang === 'th' ? '/th' : '') + '/tools/mesh-splitter/app')
  return accountRequests
}

async function verifyPackage(page, button, partCount) {
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 45000 }), button.click()])
  const zip = await JSZip.loadAsync(await readFile(await download.path()))
  const parts = zip.file(/^parts\/part_.*\.stl$/)
  expect(parts).toHaveLength(partCount)
  for (const part of parts) {
    const data = await part.async('nodebuffer')
    const triangles = data.readUInt32LE(80)
    expect(triangles).toBeGreaterThan(0)
    expect(data.length).toBe(84 + triangles * 50)
  }
  expect(zip.file(/^original\/.+\.stl$/)).toHaveLength(1)
  const pdf = await zip.file('mesh-splitter-assembly.pdf').async('nodebuffer')
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
}

test('a guest exports and recuts a desktop model without contacting the credit service', async ({ page }) => {
  test.setTimeout(90000)
  const accountRequests = await openEditor(page, 'en')
  await page.getByTestId('mesh-file-input').setInputFiles(cube)
  await expect(page.locator('.canvas-inspector')).toContainText('test-cube.stl', { timeout: 20000 })
  await page.getByText('Cut plane', { exact: true }).click()
  const cut = page.getByRole('button', { name: 'Cut with plane', exact: true })
  expect(accountRequests).toEqual([])
  const download = page.getByRole('button', { name: /Download package/ })
  await cut.click()
  await expect(page.locator('.parts-panel')).toContainText('2 total', { timeout: 20000 })
  await verifyPackage(page, download, 2)
  await page.locator('.pl-row').first().click()
  await cut.click()
  await expect(page.locator('.parts-panel')).toContainText('3 total', { timeout: 20000 })
  await verifyPackage(page, download, 3)
  expect(accountRequests).toEqual([])
})

test('Thai mobile guests can export the sample straight from the action bar', async ({ page }) => {
  test.setTimeout(90000)
  await page.setViewportSize({ width: 390, height: 844 })
  const accountRequests = await openEditor(page, 'th')
  await page.getByRole('button', { name: /แผ่นต่อชิ้นงาน/ }).click()
  const split = page.getByTestId('bar-split')
  await expect(split).toBeEnabled({ timeout: 20000 })
  await split.click()
  await expect(page.locator('.parts-panel .pl-row')).toHaveCount(3, { timeout: 20000 })
  await verifyPackage(page, page.getByTestId('bar-export'), 2)
  expect(accountRequests).toEqual([])
})

test('a package generation failure explains the problem and keeps the split available', async ({ page }) => {
  test.setTimeout(90000)
  await page.setViewportSize({ width: 390, height: 844 })
  const accountRequests = await openEditor(page, 'th')
  await page.getByRole('button', { name: /แผ่นต่อชิ้นงาน/ }).click()
  const split = page.getByTestId('bar-split')
  await expect(split).toBeEnabled({ timeout: 20000 })
  await split.click()
  await expect(page.locator('.parts-panel .pl-row')).toHaveCount(3, { timeout: 20000 })
  const downloads = []
  page.on('download', file => downloads.push(file))
  await page.route('**/*jspdf*.js*', route => route.abort())
  await page.getByTestId('bar-export').click()
  await expect(page.getByRole('alert')).toContainText('สร้างแพ็กเกจไม่สำเร็จ', { timeout: 20000 })
  await expect(page.getByTestId('bar-export')).toBeEnabled()
  await expect(page.locator('.parts-panel .pl-row')).toHaveCount(3)
  expect(downloads).toEqual([])
  expect(accountRequests).toEqual([])
})
