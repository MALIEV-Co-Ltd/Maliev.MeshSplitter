import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const cube = fileURLToPath(new URL('../../test-cube.stl', import.meta.url))

async function openPlane(page, mobile = false) {
  await page.goto('/')
  if (mobile) {
    await page.locator('.canvas-upload input').first().setInputFiles(cube)
    await expect(page.getByTestId('canvas-replace')).toBeVisible()
    await page.locator('.acc-head').filter({ hasText: /split/i }).click()
  } else {
    await page.getByTestId('mesh-file-input').setInputFiles(cube)
    await expect(page.locator('.canvas-inspector')).toContainText('test-cube.stl')
  }
  await page.getByText('Cut plane', { exact: true }).click()
}

async function dragPoints(page) {
  const preview = page.locator('.preview-canvas canvas')
  await expect(preview).toBeVisible()
  const canvas = await preview.boundingBox()
  const center = { x: canvas.x + canvas.width / 2, y: canvas.y + canvas.height / 2 }
  const span = Math.min(canvas.width, canvas.height)
  return {
    start: { x: center.x - 0.27 * span, y: center.y + 0.10 * span },
    end: { x: center.x + 0.27 * span, y: center.y - 0.10 * span },
    center,
  }
}

test('previews a drawn line from an orbited view, cancels with Escape, then cuts the solid on request', async ({ page }) => {
  await openPlane(page)
  const draw = page.getByRole('button', { name: 'Draw cut line', exact: true })
  const apply = page.getByRole('button', { name: 'Cut with plane', exact: true })
  const preview = page.locator('.cut-stroke')
  const { start, end, center } = await dragPoints(page)
  await page.mouse.move(center.x, center.y)
  await page.mouse.down()
  await page.mouse.move(center.x + 62, center.y + 21, { steps: 6 })
  await page.mouse.up()

  const placePoint = page.getByRole('button', { name: 'Place on surface', exact: true })
  const pointStatus = page.getByRole('status').filter({ hasText: 'Surface point' })
  await placePoint.click()
  await page.mouse.click(center.x, center.y)
  const orbitedPoint = await pointStatus.innerText()
  // Keep the chosen view of a sculpture when changing the type of cut.
  await page.locator('input[name="split-mode"][value="build-volume"]').locator('..').click()
  await page.getByText('Cut plane', { exact: true }).click()
  await placePoint.click()
  await page.mouse.click(center.x, center.y)
  await expect(pointStatus).toHaveText(orbitedPoint)
  await page.getByRole('button', { name: 'Recenter plane' }).click()
  await draw.click()
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 6 })
  await expect(preview).toBeVisible()
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(preview).toHaveCount(0)
  await expect(page.getByTestId('plane-tilt')).toHaveValue('0')

  await draw.click()
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 6 })
  await page.mouse.up()
  await expect(draw).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(async () => Number(await page.getByTestId('plane-tilt').inputValue())).toBeGreaterThan(0)
  await expect(page.locator('.parts-panel')).toContainText('0 total')
  await apply.click()
  await expect(page.locator('.parts-panel')).toContainText('2 total', { timeout: 20000 })

  const sibling = page.locator('.pl-row').filter({ hasText: 'P02' })
  const siblingDetails = await sibling.innerText()
  await page.locator('.pl-row').filter({ hasText: 'P01' }).click()
  await draw.click()
  await page.mouse.move(start.x, end.y)
  await page.mouse.down()
  await page.mouse.move(end.x, start.y, { steps: 6 })
  await page.mouse.up()
  await expect(draw).toHaveAttribute('aria-pressed', 'false')
  await apply.click()
  await expect(page.locator('.parts-panel')).toContainText('3 total', { timeout: 20000 })
  expect(await sibling.innerText()).toBe(siblingDetails)
})

test.describe('drawing with touch', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })
  test('a one-finger stroke positions a plane and the mobile action cuts the piece', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Native continuous touch input uses the Chromium DevTools Protocol.')
    await openPlane(page, true)
    const draw = page.getByRole('button', { name: 'Draw cut line', exact: true })
    await draw.tap()
    const { start, end } = await dragPoints(page)
    const session = await page.context().newCDPSession(page)
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] })
    await expect(page.locator('.cut-stroke')).toBeVisible()
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await session.detach()
    await expect(draw).toHaveAttribute('aria-pressed', 'false')
    await expect(page.locator('.parts-panel')).toContainText('0 total')
    await page.getByTestId('bar-split').tap()
    await expect(page.locator('.parts-panel')).toContainText('2 total', { timeout: 20000 })
  })
})
