import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createServer } from './server.js'
import { MemoryCreditStore } from './stores/memoryCreditStore.js'
import { createHmac } from 'node:crypto'
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { signAppProxyQuery, signShopifyOAuthQuery } from './shopifySecurity.js'

describe('HTTP API', () => {
  let baseUrl
  let server
  let store

  beforeEach(async () => {
    store = new MemoryCreditStore()
    server = createServer({
      store,
      devCustomerBypass: true,
      shopifyAppProxySecret: 'proxy-secret',
      shopifyWebhookSecret: 'webhook-secret',
      shopifyApiKey: 'api-key',
      shopifyApiSecret: 'api-secret',
      shopifyScopes: 'read_orders',
      appUrl: 'https://mesh.example.com',
      storefrontUrl: 'https://shop.example.com/tools/mesh-splitter',
      customerLoginUrl: 'https://shop.example.com/account/login?return_url=%2Ftools%2Fmesh-splitter',
      now: () => new Date('2026-06-21T12:00:00.000Z'),
    })
    await new Promise(resolve => server.listen(0, resolve))
    const address = server.address()
    baseUrl = `http://127.0.0.1:${address.port}`
  })

  afterEach(async () => {
    await new Promise(resolve => server.close(resolve))
  })

  it('returns pricing plans', async () => {
    const response = await fetch(`${baseUrl}/api/pricing`)
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body).toMatchObject({ unlimitedExports: true, requiresLogin: false, exportCost: 0, freeGenerationsPerMonth: null, creditPacks: [] })
  })

  it('supports a custom mesh proxy prefix from options', async () => {
    const prefixedServer = createServer({
      devCustomerBypass: true,
      shopifyAppProxySecret: 'proxy-secret',
      shopifyWebhookSecret: 'webhook-secret',
      shopifyApiKey: 'api-key',
      shopifyApiSecret: 'api-secret',
      shopifyScopes: 'read_orders',
      meshProxyPrefix: '/mesh-splitter',
      appUrl: 'https://mesh.example.com',
      storefrontUrl: 'https://shop.example.com/tools/mesh-splitter',
      customerLoginUrl: 'https://shop.example.com/account/login?return_url=%2Ftools%2Fmesh-splitter',
      now: () => new Date('2026-06-21T12:00:00.000Z'),
    })
    await new Promise(resolve => prefixedServer.listen(0, resolve))

    try {
      const response = await fetch(`http://127.0.0.1:${prefixedServer.address().port}/mesh-splitter/health`)
      expect(response.status).toBe(200)
      await expect(response.json()).resolves.toEqual({ ok: true })
    } finally {
      await new Promise(resolve => prefixedServer.close(resolve))
    }
  })

  it('returns the current customer credit account', async () => {
    const response = await fetch(`${baseUrl}/api/account`, {
      headers: { 'x-mesh-customer-id': 'local-customer' },
    })
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body.authenticated).toBe(true)
    expect(body.account).toMatchObject({ customerId: 'local-customer', freeRemaining: 3 })
  })

  it('returns anonymous account state for signed app-proxy visitors without customer login', async () => {
    const query = {
      shop: 'example.myshopify.com',
      path_prefix: '/tools/mesh-splitter',
      timestamp: '1782050000',
    }
    const signature = signAppProxyQuery(query, 'proxy-secret')
    const response = await fetch(`${baseUrl}/api/account?shop=${query.shop}&path_prefix=${encodeURIComponent(query.path_prefix)}&timestamp=${query.timestamp}&signature=${signature}`)
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body).toEqual({ authenticated: false, account: null })
  })

  it('sets a signed customer session from a Shopify app-proxy page request', async () => {
    const query = {
      shop: 'example.myshopify.com',
      logged_in_customer_id: '12345',
      timestamp: '1782050000',
    }
    const signature = signAppProxyQuery(query, 'proxy-secret')
    const pageResponse = await fetch(`${baseUrl}/?shop=${query.shop}&logged_in_customer_id=${query.logged_in_customer_id}&timestamp=${query.timestamp}&signature=${signature}`)
    const cookie = pageResponse.headers.get('set-cookie')

    const accountResponse = await fetch(`${baseUrl}/api/account`, {
      headers: { cookie },
    })
    const body = await accountResponse.json()

    expect(cookie).toContain('mesh_splitter_session=')
    expect(accountResponse.status).toBe(200)
    expect(body.account).toMatchObject({ customerId: 'shopify:12345', freeRemaining: 3 })
  })

  it('serves public landing for anonymous app-proxy visitors', async () => {
    const query = {
      shop: 'example.myshopify.com',
      path_prefix: '/tools/mesh-splitter',
      timestamp: '1782050000',
    }
    const signature = signAppProxyQuery(query, 'proxy-secret')
    const response = await fetch(`${baseUrl}/?shop=${query.shop}&path_prefix=${encodeURIComponent(query.path_prefix)}&timestamp=${query.timestamp}&signature=${signature}`, {
      redirect: 'manual',
    })

    expect(response.status).toBe(200)
    expect(response.headers.get('location')).toBeNull()
  })

  it('serves the app for anonymous app-proxy visitors so they can test before export', async () => {
    const query = {
      shop: 'example.myshopify.com',
      path_prefix: '/tools/mesh-splitter',
      timestamp: '1782050000',
    }
    const signature = signAppProxyQuery(query, 'proxy-secret')
    const response = await fetch(`${baseUrl}/app?shop=${query.shop}&path_prefix=${encodeURIComponent(query.path_prefix)}&timestamp=${query.timestamp}&signature=${signature}`, {
      redirect: 'manual',
    })

    expect(response.status).toBe(200)
    expect(response.headers.get('location')).toBeNull()
  })

  it('serves the prefixed mesh splitter app route for anonymous visitors', async () => {
    const query = {
      shop: 'example.myshopify.com',
      path_prefix: '/tools/mesh-splitter',
      timestamp: '1782050000',
    }
    const signature = signAppProxyQuery(query, 'proxy-secret')
    const response = await fetch(`${baseUrl}/tools/mesh-splitter/app?shop=${query.shop}&path_prefix=${encodeURIComponent(query.path_prefix)}&timestamp=${query.timestamp}&signature=${signature}`, {
      redirect: 'manual',
    })

    expect(response.status).toBe(200)
    expect(response.headers.get('location')).toBeNull()
  })

  it('starts Shopify OAuth installation', async () => {
    const response = await fetch(`${baseUrl}/auth?shop=example.myshopify.com`, {
      redirect: 'manual',
    })
    const location = new URL(response.headers.get('location'))

    expect(response.status).toBe(302)
    expect(location.origin).toBe('https://example.myshopify.com')
    expect(location.pathname).toBe('/admin/oauth/authorize')
    expect(location.searchParams.get('client_id')).toBe('api-key')
    expect(location.searchParams.get('scope')).toBe('read_orders')
    expect(location.searchParams.get('redirect_uri')).toBe('https://mesh.example.com/auth/callback')
    expect(response.headers.get('set-cookie')).toContain('mesh_splitter_oauth_state=')
  })

  it('finishes Shopify OAuth installation after HMAC and state validation', async () => {
    let exchange
    const installServer = createServer({
      devCustomerBypass: true,
      shopifyAppProxySecret: 'proxy-secret',
      shopifyWebhookSecret: 'webhook-secret',
      shopifyApiKey: 'api-key',
      shopifyApiSecret: 'api-secret',
      shopifyScopes: 'read_orders',
      appUrl: 'https://mesh.example.com',
      storefrontUrl: 'https://shop.example.com/tools/mesh-splitter',
      customerLoginUrl: 'https://shop.example.com/account/login?return_url=%2Ftools%2Fmesh-splitter',
      exchangeShopifyCode: async payload => {
        exchange = payload
        return { access_token: 'token' }
      },
    })
    await new Promise(resolve => installServer.listen(0, resolve))
    const installBaseUrl = `http://127.0.0.1:${installServer.address().port}`

    try {
      const startResponse = await fetch(`${installBaseUrl}/auth?shop=example.myshopify.com`, {
        redirect: 'manual',
      })
      const state = new URL(startResponse.headers.get('location')).searchParams.get('state')
      const query = {
        shop: 'example.myshopify.com',
        code: 'install-code',
        state,
        timestamp: '1782050000',
      }
      const hmac = signShopifyOAuthQuery(query, 'api-secret')

      const callbackResponse = await fetch(`${installBaseUrl}/auth/callback?shop=${query.shop}&code=${query.code}&state=${query.state}&timestamp=${query.timestamp}&hmac=${hmac}`, {
        headers: { cookie: startResponse.headers.get('set-cookie') },
        redirect: 'manual',
      })

      expect(callbackResponse.status).toBe(302)
      expect(callbackResponse.headers.get('location')).toBe('https://shop.example.com/tools/mesh-splitter')
      expect(exchange).toEqual({
        shop: 'example.myshopify.com',
        code: 'install-code',
        clientId: 'api-key',
        clientSecret: 'api-secret',
      })
    } finally {
      await new Promise(resolve => installServer.close(resolve))
    }
  })

  it.each(['/api/exports', '/api/generations'])('allows unlimited public downloads through %s', async route => {
    const query = { shop: 'example.myshopify.com', path_prefix: '/tools/mesh-splitter', timestamp: '1782050000' }
    const signed = new URLSearchParams({ ...query, signature: signAppProxyQuery(query, 'proxy-secret') })
    for (let n = 0; n < 12; n++) {
      const response = await fetch(baseUrl + route + (n % 2 ? '?' + signed : ''), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idempotencyKey: 'sample-' + n }),
      })
      expect(response.status).toBe(201)
      const body = await response.json()
      expect(body).toMatchObject({ exportCost: 0, unlimitedExports: true, transaction: { source: 'free_unlimited', idempotencyKey: 'sample-' + n } })
      const completed = await fetch(baseUrl + '/api/exports/complete', {
        method: 'POST', body: JSON.stringify({ authorizationToken: body.authorization.token }),
      })
      expect(completed.status).toBe(200)
      expect(await completed.json()).toMatchObject({ ok: true, exportId: 'sample-' + n })
    }
    expect(store.accounts.size).toBe(0)
    expect(store.transactions.size).toBe(0)
  })

  it('keeps previously purchased credits and usage intact for signed-in native clients', async () => {
    const customerId = 'legacy-account'
    const account = await store.getAccount(customerId, '2026-06')
    await store.saveAccount({ ...account, freeUsed: 3, paidCredits: 17 })
    for (const path of ['/api/exports', '/api/generations', '/api/exports']) {
      const res = await fetch(baseUrl + path, {
        method: 'POST', headers: { 'x-mesh-customer-id': customerId }, body: JSON.stringify({ idempotencyKey: 'my-cut' }),
      })
      expect(res.status).toBe(201)
      expect((await res.json()).transaction.source).toBe('free_unlimited')
    }
    const read = await fetch(baseUrl + '/api/account', { headers: { 'x-mesh-customer-id': customerId } })
    expect((await read.json()).account).toMatchObject({ freeUsed: 3, paidCredits: 17 })
    expect(store.transactions.size).toBe(0)
  })

  it('finalizes a still-valid legacy receipt for its owner and preserves existing completions', async () => {
    const exportId = 'existing-package'
    const secret = 'proxy-secret'
    const customerHash = createHmac('sha256', secret).update('original').digest('base64url')
    const payload = Buffer.from(JSON.stringify({
      v: 1, customerHash, exportId, source: 'paid_credit', issuedAt: '2026-06-21T11:55:00Z', expiresAt: '2026-06-21T12:10:00Z',
    })).toString('base64url')
    const signature = createHmac('sha256', secret).update(payload).digest('base64url')
    const complete = customerId => fetch(baseUrl + '/api/exports/complete', {
      method: 'POST', headers: { 'x-mesh-customer-id': customerId },
      body: JSON.stringify({ authorizationToken: payload + '.' + signature }),
    })
    expect((await complete('other')).status).toBe(403)
    const first = await complete('original')
    expect(first.status).toBe(200)
    const receipt = (await first.json()).transaction
    expect(receipt).toMatchObject({ customerId: 'original', type: 'export_complete', exportId })
    expect((await (await complete('original')).json()).transaction).toEqual(receipt)
    expect(await store.getTransaction('export-complete:' + exportId)).toEqual(receipt)

    // Historical receipts shared a global key. A collision must never disclose
    // a different customer's stored account or package metadata.
    const unrelated = { ...receipt, customerId: 'another-owner', metadata: { filename: 'private.stl' } }
    await store.saveTransaction(unrelated)
    const collision = await complete('original')
    expect(collision.status).toBe(200)
    const result = await collision.json()
    expect(result.transaction.exportId).toBe(exportId)
    expect(result.transaction.metadata).toBeUndefined()
    expect(await store.getTransaction('export-complete:' + exportId)).toEqual(unrelated)
  })

  it('rejects invalid legacy export credentials', async () => {
    const res = await fetch(baseUrl + '/api/exports/complete', {
      method: 'POST', headers: { 'x-mesh-customer-id': 'maker' },
      body: JSON.stringify({ authorizationToken: 'not-a-token' }),
    })
    expect(res.status).toBe(401)
  })

  it('rejects reset requests when admin reset is disabled', async () => {
    const response = await fetch(`${baseUrl}/api/admin/reset-credits`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ customerId: 'local-customer' }),
    })
    const body = await response.json()

    expect(response.status).toBe(403)
    expect(body.error).toBe('Credit reset is disabled')
  })

  it('rejects reset credit requests without admin token', async () => {
    const secretServer = createServer({
      devCustomerBypass: true,
      shopifyAppProxySecret: 'proxy-secret',
      shopifyWebhookSecret: 'webhook-secret',
      appUrl: 'https://mesh.example.com',
      storefrontUrl: 'https://shop.example.com/tools/mesh-splitter',
      customerLoginUrl: 'https://shop.example.com/account/login?return_url=%2Ftools%2Fmesh-splitter',
      adminSecret: 'admin-reset-token',
      now: () => new Date('2026-06-21T12:00:00.000Z'),
    })
    await new Promise(resolve => secretServer.listen(0, resolve))
    const secretBaseUrl = `http://127.0.0.1:${secretServer.address().port}`

    try {
      const response = await fetch(`${secretBaseUrl}/api/admin/reset-credits`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ customerId: 'local-customer' }),
      })
      const body = await response.json()

      expect(response.status).toBe(401)
      expect(body.error).toBe('Unauthorized')
    } finally {
      await new Promise(resolve => secretServer.close(resolve))
    }
  })

  it('resets all customer accounts when admin token is valid', async () => {
    const serverWithSecret = createServer({
      store,
      devCustomerBypass: true,
      shopifyAppProxySecret: 'proxy-secret',
      shopifyWebhookSecret: 'webhook-secret',
      appUrl: 'https://mesh.example.com',
      storefrontUrl: 'https://shop.example.com/tools/mesh-splitter',
      customerLoginUrl: 'https://shop.example.com/account/login?return_url=%2Ftools%2Fmesh-splitter',
      adminSecret: 'admin-reset-token',
      now: () => new Date('2026-06-21T12:00:00.000Z'),
    })
    await new Promise(resolve => serverWithSecret.listen(0, resolve))
    const secretBaseUrl = `http://127.0.0.1:${serverWithSecret.address().port}`

    try {
      for (const customerId of ['local-customer-1', 'local-customer-2']) {
        const account = await store.getAccount(customerId, '2026-06')
        await store.saveAccount({ ...account, freeUsed: 1, paidCredits: 12 })
      }

      const beforeReset = await Promise.all([
        fetch(`${secretBaseUrl}/api/account`, { headers: { 'x-mesh-customer-id': 'local-customer-1' } }),
        fetch(`${secretBaseUrl}/api/account`, { headers: { 'x-mesh-customer-id': 'local-customer-2' } }),
      ])
      expect((await beforeReset[0].json()).account.freeRemaining).toBe(2)
      expect((await beforeReset[1].json()).account.freeRemaining).toBe(2)

      const resetResponse = await fetch(`${secretBaseUrl}/api/admin/reset-credits`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-reset-token',
        },
        body: JSON.stringify({ all: true }),
      })
      const resetBody = await resetResponse.json()

      expect(resetResponse.status).toBe(200)
      expect(resetBody.ok).toBe(true)
    } finally {
      await new Promise(resolve => serverWithSecret.close(resolve))
    }
  })

  it('resets a customer account when admin token is valid', async () => {
    const serverWithSecret = createServer({
      store,
      devCustomerBypass: true,
      shopifyAppProxySecret: 'proxy-secret',
      shopifyWebhookSecret: 'webhook-secret',
      appUrl: 'https://mesh.example.com',
      storefrontUrl: 'https://shop.example.com/tools/mesh-splitter',
      customerLoginUrl: 'https://shop.example.com/account/login?return_url=%2Ftools%2Fmesh-splitter',
      adminSecret: 'admin-reset-token',
      now: () => new Date('2026-06-21T12:00:00.000Z'),
    })
    await new Promise(resolve => serverWithSecret.listen(0, resolve))
    const secretBaseUrl = `http://127.0.0.1:${serverWithSecret.address().port}`

    try {
      for (const customerId of ['local-customer']) {
        const account = await store.getAccount(customerId, '2026-06')
        await store.saveAccount({ ...account, freeUsed: 1, paidCredits: 12 })
      }

      const beforeReset = await fetch(`${secretBaseUrl}/api/account`, {
        headers: { 'x-mesh-customer-id': 'local-customer' },
      })
      expect((await beforeReset.json()).account.freeRemaining).toBe(2)

      const resetResponse = await fetch(`${secretBaseUrl}/api/admin/reset-credits`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-reset-token',
        },
        body: JSON.stringify({ customerId: 'local-customer' }),
      })
      const resetBody = await resetResponse.json()

      expect(resetResponse.status).toBe(200)
      expect(resetBody.account).toMatchObject({ customerId: 'local-customer', freeRemaining: 3, paidCredits: 0 })
    } finally {
      await new Promise(resolve => serverWithSecret.close(resolve))
    }
  })

  it('credits paid Shopify order webhooks', async () => {
    const rawBody = JSON.stringify({
      id: 8001,
      customer: { id: 991 },
      line_items: [{ sku: 'MS-CREDITS-10', quantity: 1 }],
    })
    const hmac = createHmac('sha256', 'webhook-secret').update(Buffer.from(rawBody)).digest('base64')

    const response = await fetch(`${baseUrl}/webhooks/shopify/orders-paid`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-shopify-hmac-sha256': hmac,
      },
      body: rawBody,
    })
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body).toMatchObject({ customerId: 'shopify:991', creditsAdded: 10 })
  })

  it('serves the workspace, assets and free policy at localized Shopify app URLs', async () => {
    const distDir = await mkdtemp(path.join(os.tmpdir(), 'mesh-locale-'))
    await mkdir(path.join(distDir, 'assets'))
    await writeFile(path.join(distDir, 'index.html'), '<main>Workspace</main>')
    await writeFile(path.join(distDir, 'assets', 'sample.stl'), 'solid practice')
    const localServer = createServer({ frontendDistDir: distDir })
    await new Promise(resolve => localServer.listen(0, '127.0.0.1', resolve))
    try {
      for (const language of ['th', 'en']) {
        const app = `http://127.0.0.1:${localServer.address().port}/${language}/tools/mesh-splitter`
        expect(await (await fetch(app + '/app')).text()).toBe('<main>Workspace</main>')
        expect(await (await fetch(app + '/assets/sample.stl')).text()).toBe('solid practice')
        expect(await (await fetch(app + '/api/pricing')).json()).toMatchObject({ unlimitedExports: true, requiresLogin: false })
      }
    } finally {
      await new Promise(resolve => localServer.close(resolve))
      await rm(distDir, { recursive: true, force: true })
    }
  })

  it('serves animation formats and single byte ranges for browser video playback', async () => {
    const distDir = await mkdtemp(path.join(os.tmpdir(), 'mesh-film-'))
    const assets = path.join(distDir, 'assets')
    const media = Buffer.from('0123456789')
    await mkdir(assets)
    await Promise.all(['mp4', 'webm'].map(ext => writeFile(path.join(assets, `film.${ext}`), media)))
    const mediaServer = createServer({ frontendDistDir: distDir })
    await new Promise(resolve => mediaServer.listen(0, resolve))
    const url = `http://127.0.0.1:${mediaServer.address().port}/tools/mesh-splitter/assets/film`
    try {
      for (const ext of ['mp4', 'webm']) {
        const response = await fetch(`${url}.${ext}`)
        expect(response.headers.get('content-type')).toBe(`video/${ext}`)
        expect(await response.text()).toBe('0123456789')
      }
      for (const [range, expected] of [['0-1', '01'], ['7-', '789'], ['-2', '89']]) {
        const response = await fetch(`${url}.mp4`, { headers: { Range: `bytes=${range}` } })
        expect(response.status).toBe(206)
        expect(response.headers.get('accept-ranges')).toBe('bytes')
        expect(await response.text()).toBe(expected)
      }
      const invalid = await fetch(`${url}.mp4`, { headers: { Range: 'bytes=20-' } })
      expect(invalid.status).toBe(416)
      expect(invalid.headers.get('content-range')).toBe('bytes */10')
    } finally {
      await new Promise(resolve => mediaServer.close(resolve))
      await rm(distDir, { recursive: true, force: true })
    }
  })

  it('serves current entry assets for stale hashed index asset requests', async () => {
    const distDir = await mkdtemp(path.join(os.tmpdir(), 'mesh-splitter-dist-'))
    const assetDir = path.join(distDir, 'assets')
    await mkdir(assetDir)
    await writeFile(path.join(distDir, 'index.html'), '<div id="app"></div>')
    await writeFile(path.join(assetDir, 'index-current.js'), 'console.log("current")')
    await writeFile(path.join(assetDir, 'index-current.css'), '.current{}')

    const assetServer = createServer({
      devCustomerBypass: true,
      shopifyAppProxySecret: 'proxy-secret',
      shopifyWebhookSecret: 'webhook-secret',
      frontendDistDir: distDir,
    })
    await new Promise(resolve => assetServer.listen(0, resolve))
    const assetBaseUrl = `http://127.0.0.1:${assetServer.address().port}`

    try {
      const jsResponse = await fetch(`${assetBaseUrl}/assets/index-stale.js`)
      const cssResponse = await fetch(`${assetBaseUrl}/assets/index-stale.css`)
      const missingResponse = await fetch(`${assetBaseUrl}/assets/vendor-stale.js`)

      expect(jsResponse.status).toBe(200)
      expect(jsResponse.headers.get('content-type')).toContain('text/javascript')
      await expect(jsResponse.text()).resolves.toContain('current')
      expect(cssResponse.status).toBe(200)
      expect(cssResponse.headers.get('content-type')).toContain('text/css')
      expect(missingResponse.status).toBe(404)
    } finally {
      await new Promise(resolve => assetServer.close(resolve))
      await rm(distDir, { recursive: true, force: true })
    }
  })
})
