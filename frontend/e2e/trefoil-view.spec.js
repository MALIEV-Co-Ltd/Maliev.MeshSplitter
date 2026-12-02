import { expect, test } from '@playwright/test'
import { gunzipSync } from 'node:zlib'

const landing = '/tools/mesh-splitter?lang=en'

test('loads the four exported printable bodies, scrubs their separation, and orbits by mouse and keyboard', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const asset = page.waitForResponse(response => /trefoil-parts.*\.glb.*\.gz/.test(response.url()) && !response.url().includes('import'))
  await page.goto(landing)
  const model = page.locator('.sample .sculpture-viewport')
  await expect(model).toHaveAttribute('data-renderer', 'webgl', { timeout: 15000 })
  const response = await asset
  const packed = await response.body()
  const glb = packed[0] === 31 ? gunzipSync(packed) : packed
  expect(glb.subarray(0, 4).toString()).toBe('glTF')
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString())
  expect(json.meshes.map(mesh => mesh.name)).toEqual([
    'part_00_P01-X0Y0Z0-B1', 'part_01_P02-X0Y0Z0-B2', 'part_02_P03-X1Y0Z0-B1', 'part_03_P04-X1Y0Z0-B2',
  ])
  expect(json.meshes.map(mesh => mesh.primitives.reduce((n, part) => n + json.accessors[part.indices].count / 3, 0))).toEqual([5732, 5916, 5512, 5248])
  const original = await model.screenshot()
  const range = page.getByRole('slider', { name: 'Part separation' })
  await range.fill('46')
  await expect(range).toHaveValue('46')
  await expect.poll(async () => (await model.screenshot()).equals(original)).toBe(false)
  await page.getByRole('button', { name: 'Split parts', exact: true }).click()
  await expect.poll(async () => (await model.screenshot()).equals(original)).toBe(true)
  await model.focus()
  await page.keyboard.press('ArrowRight')
  // Move focus outside the view to compare rendered pixels without a focus ring.
  await range.focus()
  await expect.poll(async () => (await model.screenshot()).equals(original)).toBe(false)
  await page.getByRole('button', { name: 'Reset 3D view' }).click()
  await expect.poll(async () => (await model.screenshot()).equals(original)).toBe(true)
  const box = await model.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.68, box.y + box.height * 0.43, { steps: 7 })
  await page.mouse.up()
  await expect.poll(async () => (await model.screenshot()).equals(original)).toBe(false)
})

test('keeps the Blender assembly choices usable after a real WebGL context loss', async ({ page }) => {
  await page.goto(landing)
  const model = page.locator('.sample .sculpture-viewport')
  await expect(model).toHaveAttribute('data-renderer', 'webgl', { timeout: 15000 })
  await model.locator('canvas').evaluate(canvas => canvas.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext())
  await expect(model).toHaveAttribute('data-renderer', 'fallback')
  await expect(page.getByRole('slider', { name: 'Part separation' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Assembled', exact: true }).click()
  await expect(model.locator('img')).toHaveAttribute('src', /trefoil-assembled/)
  await page.getByRole('button', { name: 'Split parts', exact: true }).click()
  await expect(model.locator('img')).toHaveAttribute('src', /trefoil-split/)
})

test.describe('mobile 3D sample', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  test('orbits with a horizontal swipe and exposes the controls in Thai', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'The native swipe uses the Chromium DevTools Protocol.')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/tools/mesh-splitter?lang=th')
    const model = page.locator('.sample .sculpture-viewport')
    await expect(model).toHaveAttribute('data-renderer', 'webgl', { timeout: 15000 })
    await model.scrollIntoViewIfNeeded()
    await expect(page.getByRole('slider', { name: 'ระยะห่างระหว่างชิ้น' })).toHaveValue('100')
    const before = await model.screenshot()
    const box = await model.boundingBox()
    const y = box.y + box.height / 2
    const session = await page.context().newCDPSession(page)
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width * 0.3, y }] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + box.width * 0.65, y }] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await session.detach()
    await expect.poll(async () => (await model.screenshot()).equals(before)).toBe(false)
    await page.getByRole('button', { name: 'คืนค่ามุมมอง 3 มิติ' }).tap()
    await expect.poll(async () => (await model.screenshot()).equals(before)).toBe(true)
  })
})
