import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { createServer as createCreditServer } from '../../backend/src/server.js'
import { MemoryCreditStore } from '../../backend/src/stores/memoryCreditStore.js'
import { CreditLedger } from '../../backend/src/creditLedger.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const model = fileURLToPath(new URL('../../test-cube.stl', import.meta.url))
let server, origin

// Exercise production credit enforcement with a local store and a simulated
// customer sign-in. Other browser specs use the editor's offline demo mode.
test.beforeAll(async () => {
  server = await createServer({
    root, logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false },
    define: {
      'import.meta.env.VITE_CREDITS_ENFORCEMENT': JSON.stringify('required'),
      'import.meta.env.VITE_MESH_API_BASE_URL': JSON.stringify('/api'),
      'import.meta.env.VITE_SHOPIFY_STORE_DOMAIN': JSON.stringify('guide-test.invalid'),
    },
  })
  await server.listen()
  origin = 'http://127.0.0.1:' + server.httpServer.address().port
})
test.afterAll(async () => server?.close())

async function prepareExport(page, context, locale = 'en') {
  const state = { signedIn: false, exports: 0, completed: 0 }
  const account = { freeLimit: 10, freeRemaining: 10, paidCredits: 0, availableGenerations: 10 }
  await context.route('**/api/pricing', route => route.fulfill({ json: { freeGenerationsPerMonth: 10, creditPacks: [] } }))
  await context.route('**/api/account', route => route.fulfill({ json: { authenticated: state.signedIn, account: state.signedIn ? account : null } }))
  await context.route('**/api/exports', route => {
    state.exports++
    expect(state.signedIn).toBe(true)
    return route.fulfill({ json: { transaction: {}, account, authorization: { token: 'test-receipt', exportId: 'test-export', fingerprint: 'test-fingerprint' } } })
  })
  await context.route('**/api/exports/complete', route => {
    expect(route.request().postDataJSON().authorizationToken).toBe('test-receipt')
    state.completed++
    return route.fulfill({ json: { ok: true } })
  })
  await context.route('https://guide-test.invalid/customer_authentication/login?**', route => {
    const returnPath = new URL(route.request().url()).searchParams.get('return_to')
    return route.fulfill({ contentType: 'text/html', body: '<a href="' + origin + returnPath + '">Complete test sign-in</a>' })
  })
  await page.goto(origin + '/tools/mesh-splitter/app?lang=' + locale)
  await page.getByTestId('mesh-file-input').setInputFiles(model)
  await expect(page.locator('.canvas-inspector')).toContainText('test-cube.stl', { timeout: 20000 })
  await page.locator('#build-volume-X').fill('100')
  await page.locator('.split-btn').click()
  await expect(page.locator('.parts-panel .pl-row')).toHaveCount(3, { timeout: 20000 })
  await page.locator('.parts-panel .pl-row').last().click()
  await page.locator('.export-btn').click()
  return state
}

test('sign-in returns to the existing cut and authorizes only the subsequent download', async ({ page, context }) => {
  test.setTimeout(90000)
  const state = await prepareExport(page, context)
  const dialog = page.getByRole('dialog')
  const signIn = dialog.getByRole('link', { name: 'Sign in (new tab)' })
  await expect(signIn).toBeFocused()
  const tabPromise = context.waitForEvent('page')
  await signIn.press('Enter')
  const login = await tabPromise
  await expect(login.getByRole('link', { name: 'Complete test sign-in' })).toBeVisible()
  state.signedIn = true
  await login.getByRole('link', { name: 'Complete test sign-in' }).click()
  await expect(login.getByRole('heading', { name: 'You’re signed in' })).toBeVisible({ timeout: 20000 })
  await login.getByRole('button', { name: 'Close this tab' }).click()
  await page.bringToFront()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('.export-btn')).toBeFocused()
  await expect(page.locator('.parts-panel .pl-row').last()).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#build-volume-X')).toHaveValue('100')
  expect(state.exports).toBe(0)
  const downloadPromise = page.waitForEvent('download')
  await page.locator('.export-btn').press('Enter')
  expect((await downloadPromise).suggestedFilename()).toContain('test-cube')
  expect(state.exports).toBe(1)
  expect(state.completed).toBe(1)
})

test('cancelled Thai sign-in keeps the cut and provides a retry without consuming an export', async ({ page, context }) => {
  const state = await prepareExport(page, context, 'th')
  const dialog = page.getByRole('dialog')
  const tabPromise = context.waitForEvent('page')
  await dialog.getByRole('link', { name: 'เข้าสู่ระบบในแท็บใหม่' }).click()
  const login = await tabPromise
  await login.close()
  await page.bringToFront()
  await dialog.getByRole('button', { name: 'ตรวจสอบการเข้าสู่ระบบ' }).click()
  await expect(dialog.getByRole('status')).toContainText('ยังไม่ได้เข้าสู่ระบบ')
  await dialog.getByRole('button', { name: 'กลับไปตรวจสอบต่อ' }).click()
  await expect(page.locator('.export-btn')).toBeFocused()
  await expect(page.locator('.canvas-inspector')).toContainText('test-cube.stl', { timeout: 20000 })
  await page.locator('.export-btn').click()
  await expect(dialog.getByRole('link', { name: 'เข้าสู่ระบบในแท็บใหม่' })).toBeVisible()
  expect(state.exports).toBe(0)
})

test('zero balance restores a prior export and opens a separate store tab for a new split', async ({ page, context }) => {
  test.setTimeout(120000)
  const store = new MemoryCreditStore()
  const customerId = 'test-repeat-exports'
  const backend = createCreditServer({
    store, devCustomerBypass: true, exportAuthSecret: 'local-test-secret',
    staffEmailDomains: ['test.invalid'], staffFreeGenerations: 1,
    fetchCustomerEmail: async () => 'test@test.invalid',
  })
  await new Promise(resolve => backend.listen(0, '127.0.0.1', resolve))
  const requests = []
  try {
    await context.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname
      const response = await route.fetch({
        url: 'http://127.0.0.1:' + backend.address().port + path,
        headers: { ...route.request().headers(), 'x-mesh-customer-id': customerId },
      })
      if (path === '/api/exports') requests.push({ key: route.request().postDataJSON().idempotencyKey, status: response.status() })
      return route.fulfill({ response })
    })
    await context.route('https://guide-test.invalid/**/products/**', route => route.fulfill({ contentType: 'text/html', body: '<h1>Test store</h1>' }))
    await page.goto(origin + '/tools/mesh-splitter/app?lang=en')
    async function splitModel(width) {
      await page.getByTestId('mesh-file-input').setInputFiles(model)
      await expect(page.locator('.canvas-inspector')).toContainText('test-cube.stl', { timeout: 20000 })
      await page.locator('#build-volume-X').fill(width)
      await page.locator('.split-btn').click()
      await expect(page.locator('.parts-panel .pl-row')).toHaveCount(3, { timeout: 20000 })
    }
    const desktopExport = page.locator('.export-btn')
    await splitModel('100')
    await Promise.all([page.waitForEvent('download'), desktopExport.click()])
    expect(requests).toHaveLength(1)

    await page.reload()
    await splitModel('100')
    await expect(desktopExport).toBeEnabled()
    await expect(desktopExport).toContainText('Free if previously exported')
    await Promise.all([page.waitForEvent('download', { timeout: 25000 }), desktopExport.click()])
    expect(requests[1]).toEqual(requests[0])
    const ledger = new CreditLedger({ store })
    expect((await ledger.getAccount(customerId, { freeLimit: 1 })).availableGenerations).toBe(0)

    await page.locator('#build-volume-X').fill('256')
    await page.locator('.split-btn').click()
    await expect(page.locator('.parts-panel .pl-row')).toHaveCount(1, { timeout: 20000 })
    await page.locator('.parts-panel .pl-row').last().click()
    await page.getByRole('button', { name: 'ไทย', exact: true }).click()
    await page.setViewportSize({ width: 390, height: 844 })
    const mobileExport = page.getByTestId('bar-export')
    await expect(mobileExport).toBeEnabled()
    await expect(mobileExport).toContainText('ฟรีหากเคยส่งออกแล้ว')
    await mobileExport.click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'ซื้อเครดิตเพิ่ม' })).toBeVisible()
    await expect(dialog).toContainText('แพ็กเกจนี้ยังไม่เคยส่งออก')
    expect(requests[2].status).toBe(402)
    expect(requests[2].key).not.toBe(requests[0].key)

    const storePromise = context.waitForEvent('page')
    await dialog.locator('.credit-pack-card').first().click()
    const storefront = await storePromise
    await expect(storefront.getByRole('heading', { name: 'Test store' })).toBeVisible()
    await ledger.addCredits(customerId, 2, { source: 'test order', idempotencyKey: 'test-order' })
    await storefront.close()
    await page.bringToFront()
    // Headless multi-tab browsers may keep both tabs focused. Simulate the
    // browser focus notification that a person gets on returning to the editor.
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(dialog.getByRole('status')).toContainText('2')
    await expect(dialog.getByRole('button', { name: 'ตรวจสอบยอดเครดิต' })).toBeEnabled()
    await dialog.getByRole('button', { name: 'ปิด', exact: true }).click()
    await expect(page.locator('.parts-panel .pl-row').last()).toHaveAttribute('aria-pressed', 'true')
    expect(requests).toHaveLength(3)
    await Promise.all([page.waitForEvent('download'), mobileExport.click()])
    expect(requests[3].status).toBe(201)
    expect((await ledger.getAccount(customerId, { freeLimit: 1 })).paidCredits).toBe(1)
  } finally {
    await new Promise(resolve => backend.close(resolve))
  }
})
