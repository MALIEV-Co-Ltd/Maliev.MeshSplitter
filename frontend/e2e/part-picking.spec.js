import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'

const cubeFile = fileURLToPath(new URL('../../test-cube.stl', import.meta.url))

async function splitCube(page, { mobile = false, dowel = false } = {}) {
  await page.goto('/')
  if (mobile) {
    const chooser = page.waitForEvent('filechooser')
    await page.getByTestId('canvas-dropzone').tap()
    await (await chooser).setFiles(cubeFile)
    const volume = page.getByRole('button', { name: /Build volume/ })
    if (await volume.getAttribute('aria-expanded') !== 'true') await volume.tap()
  } else {
    await page.getByTestId('mesh-file-input').setInputFiles(cubeFile)
  }
  await page.locator('#build-volume-X').fill('100')
  if (dowel) {
    await page.locator('.conn-select-trigger').click()
    await page.getByRole('option', { name: 'Dowel' }).click()
    await page.locator('.conn-field select').selectOption('1')
  }
  // The 100 mm cube now needs two pieces on X. Other axes fit their build volumes.
  const split = mobile ? page.getByTestId('bar-split') : page.getByRole('button', { name: 'Split mesh' })
  await split.click()
  await expect(split).toBeEnabled({ timeout: 20000 })
  // The default connector also produces a loose-key group after the two main
  // pieces appear. Wait for both finished solids without relying on row count.
  await expect(page.locator('.pl-row').filter({ hasText: /P0[12]-/ })).toHaveCount(2)
}

async function cubePoints(page) {
  const canvas = await page.locator('.preview-canvas canvas').boundingBox()
  const span = Math.min(canvas.width, canvas.height)
  // The default view looks toward the cube from positive XYZ. These positions
  // are safely inside opposite colored faces, away from their shared seam.
  return {
    front: [canvas.x + canvas.width / 2, canvas.y + canvas.height / 2],
    side: [canvas.x + canvas.width / 2 + span * 0.215, canvas.y + canvas.height / 2 - span * 0.073],
    empty: [canvas.x + canvas.width - 22, canvas.y + canvas.height * 0.6],
  }
}

test('picks the clicked 3D part, preserves selection during orbit, and synchronizes keyboard selection', async ({ page }) => {
  await splitCube(page)
  const { front, side, empty } = await cubePoints(page)
  const first = page.locator('.pl-row').filter({ hasText: 'P01-' })
  const second = page.locator('.pl-row').filter({ hasText: 'P02-' })

  await page.mouse.click(...front)
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await page.mouse.click(...side)
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  await expect(second).toHaveAttribute('aria-pressed', 'false')
  await page.mouse.click(...side)
  await expect(first).toHaveAttribute('aria-pressed', 'false')

  await second.focus()
  await page.keyboard.press('Space')
  await expect(second).toHaveAttribute('aria-pressed', 'true')

  await page.mouse.move(...front)
  await page.mouse.down()
  await page.mouse.move(front[0] + 52, front[1] + 8, { steps: 5 })
  await page.mouse.move(...front, { steps: 5 })
  await page.mouse.up()
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await page.mouse.click(...empty)
  await expect(second).toHaveAttribute('aria-pressed', 'false')
})

// Locate the visible cyan dowel in the rendered image so the regression uses
// the same visual target as a customer. No access to component or camera state.
async function dowelCenter(page) {
  const canvas = page.locator('.preview-canvas canvas')
  const image = (await canvas.screenshot({ scale: 'css' })).toString('base64')
  const point = await page.evaluate(async (png) => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + png
    await image.decode()
    const surface = document.createElement('canvas')
    surface.width = image.width
    surface.height = image.height
    const context = surface.getContext('2d')
    context.drawImage(image, 0, 0)
    const { data } = context.getImageData(0, 0, image.width, image.height)
    let x = 0, y = 0, count = 0
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] < 100 && data[i + 1] > 180 && data[i + 2] > 200) {
        x += (i / 4) % image.width
        y += Math.floor(i / 4 / image.width)
        count++
      }
    }
    return count ? [x / count, y / count] : null
  }, image)
  expect(point, 'visible dowel marker').not.toBeNull()
  const box = await canvas.boundingBox()
  return [box.x + point[0], box.y + point[1]]
}

test('dragging a connector moves its marker while the same part stays isolated', async ({ page }) => {
  await splitCube(page, { dowel: true })
  const first = page.locator('.pl-row').filter({ hasText: 'P01-' })
  await first.click()
  const start = await dowelCenter(page)
  await page.mouse.click(...start)
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  const end = [start[0] + 15, start[1] - 9]
  await page.mouse.move(...start)
  await page.mouse.down()
  await page.mouse.move(...end, { steps: 6 })
  await page.mouse.up()
  await expect(page.getByRole('button', { name: /Download package/ })).toBeEnabled()
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => {
    const marker = await dowelCenter(page)
    return Math.hypot(marker[0] - end[0], marker[1] - end[1])
  }).toBeLessThan(3)
})

test.describe('touch input', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })
  test('selects both split pieces by tap and clears selection on the background', async ({ page, browserName }) => {
    await splitCube(page, { mobile: true })
    const { front, side, empty } = await cubePoints(page)
    await page.touchscreen.tap(...front)
    await expect(page.locator('.pl-row[aria-pressed="true"]')).toContainText('P02-')
    await page.touchscreen.tap(...side)
    await expect(page.locator('.pl-row[aria-pressed="true"]')).toContainText('P01-')
    if (browserName === 'chromium') {
      // A second finger turns the gesture into a pinch, even when the first
      // finger remains exactly on the selected part.
      const session = await page.context().newCDPSession(page)
      const stationary = { id: 1, x: side[0], y: side[1] }
      const other = { id: 2, x: side[0] + 16, y: side[1] }
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [stationary] })
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [stationary, other] })
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [stationary, { ...other, x: other.x + 4 }] })
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await expect(page.locator('.pl-row[aria-pressed="true"]')).toContainText('P01-')
      await session.detach()
    }
    await page.touchscreen.tap(...empty)
    await expect(page.locator('.pl-row[aria-pressed="true"]')).toHaveCount(0)
  })
})
