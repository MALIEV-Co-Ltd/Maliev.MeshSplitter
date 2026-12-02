import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import { STLLoader } from 'three/addons/loaders/STLLoader.js'

const model = fileURLToPath(new URL('../../test-cube.stl', import.meta.url))

test('places an angled cut on the surface, cuts a chosen part again, and exports the three solids', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('mesh-file-input').setInputFiles(model)
  await expect(page.locator('.canvas-inspector')).toContainText('test-cube.stl')
  await page.getByText('Cut plane', { exact: true }).click()
  await page.getByTestId('plane-tilt').fill('35')
  await page.getByTestId('plane-rotation').fill('48')
  await page.getByRole('button', { name: 'Place on surface' }).click()
  await page.locator('.preview-canvas canvas').click()
  await expect(page.getByRole('status').filter({ hasText: 'Surface point' })).toBeVisible()
  await page.getByTestId('plane-offset').fill('-30')
  const cut = page.getByRole('button', { name: 'Cut with plane', exact: true })
  await cut.click()
  await expect(page.locator('.parts-panel')).toContainText('2 total', { timeout: 20000 })
  await expect(cut).toBeDisabled()
  const untouched = page.locator('.pl-row').filter({ hasText: 'P02' })
  const before = await untouched.innerText()
  await page.getByTestId('plane-target').selectOption('source')
  await page.locator('.pl-row').filter({ hasText: 'P01' }).click()
  await expect(page.getByTestId('plane-target')).toHaveValue('0')
  await page.getByTestId('plane-tilt').fill('0')
  await page.getByTestId('plane-offset').fill('9999')
  await cut.click()
  await expect(page.locator('.plane-config').locator('..')).toContainText('Move the plane through the model')
  await expect(page.locator('.parts-panel')).toContainText('2 total')
  await page.getByRole('button', { name: 'Recenter plane' }).click()
  await cut.click()
  await expect(page.locator('.parts-panel')).toContainText('3 total', { timeout: 20000 })

  expect(await untouched.innerText()).toBe(before)

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: /Download package/ }).click()
  const zip = await JSZip.loadAsync(await readFile(await (await download).path()))
  const stls = zip.file(/^parts\/.*\.stl$/)
  expect(stls).toHaveLength(3)
  for (const file of stls) {
    const geometry = new STLLoader().parse(await file.async('arraybuffer'))
    expect(geometry.attributes.position.count).toBeGreaterThanOrEqual(12)
  }
  expect(zip.file('mesh-splitter-assembly.pdf')).toBeTruthy()
  expect(zip.file('UNEXPORTABLE-PARTS.txt')).toBeNull()

  await page.getByTestId('mesh-file-input').setInputFiles({
    name: 'replacement.stl', mimeType: 'model/stl', buffer: await readFile(model),
  })
  await expect(page.locator('.canvas-inspector')).toContainText('replacement.stl')
  await expect(page.locator('.parts-panel')).toContainText('0 total')
  await expect(page.getByTestId('plane-target')).toHaveCount(0)
  await expect(cut).toBeEnabled()
})

test('runs a free-plane cut with the Thai mobile controls', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?lang=th')
  await page.locator('.canvas-upload input').first().setInputFiles(model)
  await expect(page.getByTestId('canvas-replace')).toBeVisible()
  await page.getByRole('button', { name: 'แยกชิ้นงานและตัวต่อ' }).click()
  await page.getByText('ระนาบตัด', { exact: true }).click()
  await page.getByTestId('plane-tilt').fill('51')
  await page.getByTestId('bar-split').click()
  await expect(page.locator('.parts-panel')).toContainText('2 ทั้งหมด', { timeout: 20000 })
  await expect(page.getByTestId('bar-split')).toBeDisabled()
  await expect(page.getByTestId('bar-export')).toBeEnabled()
})

async function downloadParts(page) {
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: /Download package/ }).click()
  const zip = await JSZip.loadAsync(await readFile(await (await download).path()))
  expect(zip.file('UNEXPORTABLE-PARTS.txt')).toBeNull()
  const files = await Promise.all(zip.file(/^parts\/.*\.stl$/).map(async file => [file.name, await file.async('nodebuffer')]))
  return Object.fromEntries(files)
}

test('recuts a grid part with its pockets, keeps the sibling and loose keys, and restores the paid package on undo', async ({ page }) => {
  test.slow() // This scenario renders and downloads three complete assembly packages.
  await page.goto('/')
  await page.getByTestId('mesh-file-input').setInputFiles(model)
  await expect(page.locator('.canvas-inspector')).toContainText('test-cube.stl')
  await page.locator('#build-volume-X').fill('85')
  await page.getByRole('button', {name: 'Split mesh', exact: true}).click()
  const partsPanel = page.locator('.parts-panel')
  await expect(partsPanel).toContainText('3 total', { timeout: 20000 })
  const original = await downloadParts(page)
  await expect(page.getByText('Already paid · re-download is free')).toBeVisible()
  const savedNames = Object.keys(original).filter(name => name.includes('P02-') || name.includes('Key-'))
  expect(savedNames).toHaveLength(2)
  await page.getByText('Cut plane', { exact: true }).click()
  await partsPanel.locator('.pl-row').filter({ hasText: 'Key x' }).click()
  await expect(page.getByRole('button', { name: 'Cut with plane', exact: true })).toBeDisabled()
  await expect(page.getByText('Loose keys are exported together.', { exact: false })).toBeVisible()
  await partsPanel.locator('.pl-row').filter({ hasText: 'P01-' }).click()
  await page.getByTestId('plane-tilt').fill('19')
  await page.getByRole('button', { name: 'Cut with plane', exact: true }).click()
  await expect(partsPanel).toContainText('4 total', { timeout: 20000 })
  await expect(page.getByText('Already paid · re-download is free')).toHaveCount(0)
  const edited = await downloadParts(page)
  expect(Object.keys(edited)).toHaveLength(4)
  for (const name of savedNames) expect(edited[name].equals(original[name]), name).toBe(true)
  // A cut in the pristine box also closes, but erases the two key sockets.
  // Signed STL volume must include those same voids across both new caps.
  const editedPieces = Object.keys(edited).filter(name => !savedNames.includes(name))
  const target = Object.keys(original).find(name => !savedNames.includes(name))
  expect(editedPieces.reduce((v, name) => v + closedVolume(edited[name]), 0)).toBeCloseTo(closedVolume(original[target]), 1)

  await page.getByRole('button', { name: 'Undo last cut' }).click()
  await expect(partsPanel).toContainText('3 total')
  await expect(page.getByText('Already paid · re-download is free')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Undo last cut' })).toHaveCount(0)
  const restored = await downloadParts(page)
  expect(Object.keys(restored)).toEqual(Object.keys(original))
  for (const name of Object.keys(original)) expect(restored[name].equals(original[name]), name).toBe(true)
})

function closedVolume(stl) {
  const positions = new STLLoader().parse(stl.buffer.slice(stl.byteOffset, stl.byteOffset + stl.byteLength)).attributes.position
  const edges = new Map()
  let volume = 0
  for (let i = 0; i < positions.count; i += 3) {
    const tri = [i, i + 1, i + 2].map(v => [positions.getX(v), positions.getY(v), positions.getZ(v)])
    const [a, b, c] = tri
    volume += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])
    for (let edge = 0; edge < 3; edge++) {
      const key = [tri[edge].join(','), tri[(edge + 1) % 3].join(',')].sort().join('|')
      edges.set(key, (edges.get(key) || 0) + 1)
    }
  }
  expect([...edges.values()].every(count => count === 2)).toBe(true)
  return Math.abs(volume / 6)
}

test('keeps the paid manual split and its undo when a color-boundary connector cannot fit', async ({ page }) => {
  test.slow() // Compare both exported packages, including their full-resolution STLs.
  await page.goto('/')
  const column = fileURLToPath(new URL('../src/assets/projects/folded-column.3mf', import.meta.url))
  await page.getByTestId('mesh-file-input').setInputFiles(column)
  await expect(page.locator('.canvas-inspector')).toContainText('folded-column.3mf')
  await page.locator('#scale-size-z').fill('6')
  await page.getByText('Cut plane', { exact: true }).click()
  await page.getByTestId('plane-offset').fill('-0.75')
  await page.getByRole('button', {name: 'Cut with plane', exact: true}).click()
  await expect(page.locator('.parts-panel')).toContainText('2 total')
  const original = await downloadParts(page)
  await page.getByText('Color', { exact: true }).click()
  const split = page.getByRole('button', {name: 'Split mesh', exact: true})
  await expect(split).toBeEnabled()
  await split.click()
  await expect(page.getByText('No safe square-taper alignment pocket fits this split boundary.')).toBeVisible()
  await expect(page.getByText('Already paid · re-download is free')).toBeVisible()
  const restored = await downloadParts(page)
  expect(Object.keys(restored)).toEqual(Object.keys(original))
  for (const name of Object.keys(original)) expect(restored[name].equals(original[name]), name).toBe(true)
  await page.getByText('Cut plane', { exact: true }).click()
  const undo = page.getByRole('button', { name: 'Undo last cut' })
  await undo.click()
  await expect(page.locator('.parts-panel')).toContainText('0 total')
})
