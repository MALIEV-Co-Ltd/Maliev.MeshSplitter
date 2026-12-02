import { createServer as createHttpServer } from 'node:http'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { CreditLedger } from './creditLedger.js'
import { serializePricing } from './pricing.js'
import { applyPaidOrderCredits } from './shopifyOrders.js'
import {
  createOAuthState,
  createSignedSession,
  isValidShop,
  verifyAppProxyIdentity,
  verifyAppProxySignature,
  verifyOAuthState,
  verifyShopifyOAuthCallback,
  verifyShopifyWebhookHmac,
  verifySignedSession,
} from './shopifySecurity.js'
import { MemoryCreditStore } from './stores/memoryCreditStore.js'
import { DatastoreCreditStore } from './stores/datastoreCreditStore.js'
import { PostgresCreditStore } from './stores/postgresCreditStore.js'

export function createServer(options = {}) {
  const now = options.now || (() => new Date())
  let legacyLedger
  function getLegacyLedger() {
    legacyLedger ??= new CreditLedger({ store: options.store || createDefaultStore(), now })
    return legacyLedger
  }
  const devCustomerBypass = options.devCustomerBypass ?? process.env.DEV_CUSTOMER_BYPASS === 'true'
  const shopifyAppProxySecret = options.shopifyAppProxySecret || process.env.SHOPIFY_APP_PROXY_SECRET
  const shopifyWebhookSecret = options.shopifyWebhookSecret || process.env.SHOPIFY_WEBHOOK_SECRET
  const shopifyApiKey = options.shopifyApiKey || process.env.SHOPIFY_API_KEY
  const shopifyApiSecret = options.shopifyApiSecret || process.env.SHOPIFY_API_SECRET || shopifyAppProxySecret
  const shopifyScopes = options.shopifyScopes || process.env.SHOPIFY_SCOPES || 'read_orders'
  const appUrl = options.appUrl || process.env.SHOPIFY_APP_URL || process.env.APPLICATION_URL
  const storefrontUrl = options.storefrontUrl || process.env.STOREFRONT_URL || 'https://shop.maliev.com/tools/mesh-splitter'
  const adminSecret = options.adminSecret || process.env.CREDIT_ADMIN_TOKEN
  const exchangeShopifyCode = options.exchangeShopifyCode || exchangeShopifyAccessToken
  const sessionSecret = options.sessionSecret || process.env.SESSION_SECRET || shopifyAppProxySecret
  const exportAuthSecret = options.exportAuthSecret || process.env.EXPORT_AUTH_SECRET || sessionSecret || shopifyApiSecret || shopifyAppProxySecret
  const frontendDistDir = options.frontendDistDir || process.env.FRONTEND_DIST_DIR || defaultFrontendDistDir()
  const caseworkDistDir = options.caseworkDistDir || fileURLToPath(new URL('../../casework/', import.meta.url))
  const meshProxyPrefix = normalizeProxyPrefix(
    options.meshProxyPrefix || process.env.MESH_PROXY_PREFIX || '/tools/mesh-splitter',
  )

  return createHttpServer(async (request, response) => {
    try {
      await route({
        request,
        response,
        getLegacyLedger,
        adminSecret,
        devCustomerBypass,
        shopifyAppProxySecret,
        shopifyWebhookSecret,
        shopifyApiKey,
        shopifyApiSecret,
        shopifyScopes,
        appUrl,
        storefrontUrl,
        exchangeShopifyCode,
        meshProxyPrefix,
        sessionSecret,
        exportAuthSecret,
        frontendDistDir,
        caseworkDistDir,
        now,
      })
    } catch (error) {
      sendError(response, error)
    }
  })
}

async function route(context) {
  const { request, response, getLegacyLedger, shopifyWebhookSecret, adminSecret, meshProxyPrefix } = context
  const url = new URL(request.url, 'http://localhost')
  const requestPath = normalizeRequestPath(url.pathname, meshProxyPrefix)

  if (requestPath === '/casework' || requestPath.startsWith('/casework/')) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' })
      return response.end()
    }
    if (requestPath === '/casework') {
      // Relative redirects resolve against the storefront's active locale and proxy prefix.
      // Shopify also appends signed backend parameters that must stay out of public URLs.
      const language = url.searchParams.get('locale')
      const localeQuery = ['th', 'en'].includes(language) ? `?locale=${language}` : ''
      response.writeHead(308, { Location: `casework/${localeQuery}`, 'Cache-Control': 'no-store' })
      return response.end()
    }
    const filename = requestPath.slice('/casework/'.length) || 'index.html'
    return serveCasework(request, response, context.caseworkDistDir, filename)
  }

  if (request.method === 'GET' && requestPath === '/auth') {
    return startShopifyOAuth(context, url)
  }

  if (request.method === 'GET' && requestPath === '/auth/callback') {
    return finishShopifyOAuth(context, url)
  }

  if (request.method === 'GET' && requestPath === '/health') {
    return sendJson(response, 200, { ok: true })
  }

  if (request.method === 'GET' && requestPath === '/api/pricing') {
    return sendJson(response, 200, serializePricing())
  }

  if (request.method === 'POST' && requestPath === '/api/admin/reset-credits') {
    const adminBody = await readJson(request)
    return resetCredits({
      request,
      response,
      getLegacyLedger,
      adminSecret,
      adminBody,
    })
  }

  if (request.method === 'GET' && requestPath === '/api/account') {
    const identity = resolveOptionalIdentity(context, url)
    if (!identity) {
      return sendJson(response, 200, { authenticated: false, account: null })
    }
    // Retained for customers reading their historical credit balance.
    const account = await getLegacyLedger().getAccount(identity.customerId)
    return sendJson(response, 200, { authenticated: true, account, unlimitedExports: true })
  }

  if (request.method === 'POST' && requestPath === '/api/exports/complete') {
    const body = await readJson(request)
    const token = body.authorizationToken || body.token
    if (typeof token === 'string' && token.startsWith('free.')) {
      const encoded = token.slice('free.'.length)
      const exportId = Buffer.from(encoded, 'base64url').toString('utf8')
      if (!exportId || Buffer.from(exportId).toString('base64url') !== encoded) {
        return sendJson(response, 400, { error: 'Invalid free export receipt' })
      }
      const fingerprint = exportFingerprint(token)
      const transaction = { type: 'export_complete', source: 'free_unlimited', exportId, fingerprint }
      return sendJson(response, 200, { ok: true, exportId, fingerprint, transaction, exportCost: 0 })
    }

    // Pre-transition signed receipts still require the original customer's identity.
    const identity = resolveIdentity(context, url)
    const authorization = verifyExportAuthorization(token, {
      secret: context.exportAuthSecret,
      now: context.now,
    })
    if (authorization.customerHash !== exportCustomerHash(identity.customerId, context.exportAuthSecret)) {
      const error = new Error('Export authorization does not match the signed-in customer')
      error.statusCode = 403
      throw error
    }

    const receipt = await getLegacyLedger().recordExportCompletion(identity.customerId, {
      idempotencyKey: `export-complete:${authorization.exportId}`,
      authorization,
      metadata: body.metadata || {},
    })
    // Older releases used a global completion key. Only return an archived
    // receipt's metadata when it belongs to this signed-in customer.
    const transaction = receipt.customerId === identity.customerId && receipt.type === 'export_complete'
      ? receipt
      : { type: 'export_complete', source: 'authorized_export', exportId: authorization.exportId, fingerprint: authorization.fingerprint }
    return sendJson(response, 200, {
      ok: true,
      exportId: authorization.exportId,
      fingerprint: authorization.fingerprint,
      transaction,
    })
  }

  if (
    request.method === 'POST'
    && (requestPath === '/api/exports' || requestPath === '/api/generations')
  ) {
    // v1 clients expect a receipt-shaped response before writing their ZIP. A
    // free receipt carries only the caller's public ID and never touches a ledger.
    const body = await readJson(request)
    const exportId = body.idempotencyKey ?? randomBytes(16).toString('hex')
    if (typeof exportId !== 'string' || !exportId) return sendJson(response, 400, { error: 'Invalid export ID' })
    const token = 'free.' + Buffer.from(exportId).toString('base64url')
    const authorization = { token, exportId, fingerprint: exportFingerprint(token) }
    const requestType = requestPath === '/api/exports' ? 'export' : 'generation'
    const transaction = {
      type: 'export', source: 'free_unlimited', idempotencyKey: exportId,
      metadata: { ...body.metadata, requestType },
    }
    return sendJson(response, 201, {
      ...serializePricing(), transaction, authorization, account: { unlimitedExports: true },
    })
  }

  if (request.method === 'POST' && requestPath === '/webhooks/shopify/orders-paid') {
    const rawBody = await readRaw(request)
    const hmac = request.headers['x-shopify-hmac-sha256']
    if (!verifyShopifyWebhookHmac(rawBody, hmac, shopifyWebhookSecret)) {
      return sendJson(response, 401, { error: 'Invalid Shopify webhook HMAC' })
    }

    const order = JSON.parse(rawBody.toString('utf8'))
    const result = await applyPaidOrderCredits(getLegacyLedger(), order)
    return sendJson(response, 200, result)
  }

  if (request.method === 'GET' && !requestPath.startsWith('/api/')) {
    const query = Object.fromEntries(url.searchParams.entries())
    if (query.shop && !query.signature && !requestPath.startsWith('/assets/')) {
      return startShopifyOAuth(context, url)
    }
    if (query.signature) {
      verifyAppProxySignature(query, context.shopifyAppProxySecret)
      if (query.logged_in_customer_id) {
        const identity = verifyAppProxyIdentity(query, context.shopifyAppProxySecret)
        const session = createSignedSession(identity, context.sessionSecret)
        response.setHeader('Set-Cookie', serializeSessionCookie(session))
      }
    }
    return serveFrontend(response, context.frontendDistDir, requestPath, request.headers.range)
  }

  return sendJson(response, 404, { error: 'Not found' })
}

function startShopifyOAuth({ request, response, shopifyApiKey, shopifyApiSecret, shopifyScopes, appUrl, sessionSecret }, url) {
  const shop = url.searchParams.get('shop')
  if (!isValidShop(shop)) {
    return sendHtml(response, 400, 'Invalid Shopify shop domain.')
  }
  if (!shopifyApiKey || !shopifyApiSecret) {
    return sendHtml(response, 500, 'Shopify OAuth is not configured.')
  }

  const publicAppUrl = appUrl || inferPublicAppUrl(request)
  const redirectUri = new URL('/auth/callback', publicAppUrl).toString()
  const state = createOAuthState({
    shop,
    nonce: randomBytes(16).toString('base64url'),
    timestamp: Date.now(),
  }, sessionSecret || shopifyApiSecret)
  const installUrl = new URL(`https://${shop}/admin/oauth/authorize`)
  installUrl.searchParams.set('client_id', shopifyApiKey)
  installUrl.searchParams.set('scope', shopifyScopes)
  installUrl.searchParams.set('redirect_uri', redirectUri)
  installUrl.searchParams.set('state', state)

  response.writeHead(302, {
    Location: installUrl.toString(),
    'Set-Cookie': serializeOAuthStateCookie(state),
  })
  response.end()
}

async function finishShopifyOAuth(context, url) {
  const {
    request,
    response,
    shopifyApiKey,
    shopifyApiSecret,
    sessionSecret,
    storefrontUrl,
    exchangeShopifyCode,
  } = context
  if (!shopifyApiKey || !shopifyApiSecret) {
    return sendHtml(response, 500, 'Shopify OAuth is not configured.')
  }

  const query = Object.fromEntries(url.searchParams.entries())
  const { shop, code } = verifyShopifyOAuthCallback(query, shopifyApiSecret)
  const state = verifyOAuthState(query.state, sessionSecret || shopifyApiSecret)
  const stateCookie = parseCookies(request.headers.cookie || '').mesh_splitter_oauth_state
  if (state.shop !== shop || (stateCookie && stateCookie !== query.state)) {
    return sendHtml(response, 400, 'Invalid Shopify OAuth state.')
  }

  await exchangeShopifyCode({ shop, code, clientId: shopifyApiKey, clientSecret: shopifyApiSecret })
  response.writeHead(302, {
    Location: storefrontUrl,
    'Set-Cookie': 'mesh_splitter_oauth_state=; Path=/auth/callback; Max-Age=0; HttpOnly; SameSite=Lax; Secure',
  })
  response.end()
}

async function exchangeShopifyAccessToken({ shop, code, clientId, clientSecret }) {
  const response = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code,
    }),
  })
  if (!response.ok) {
    throw new Error(`Shopify OAuth token exchange failed with ${response.status}`)
  }
  return response.json()
}

function resolveIdentity({ request, devCustomerBypass, shopifyAppProxySecret, sessionSecret }, url) {
  const devCustomerId = request.headers['x-mesh-customer-id']
  if (devCustomerBypass && devCustomerId) {
    return { customerId: String(devCustomerId), shop: 'local-dev' }
  }

  const sessionCookie = parseCookies(request.headers.cookie || '').mesh_splitter_session
  if (sessionCookie) {
    return verifySignedSession(sessionCookie, sessionSecret)
  }

  const query = Object.fromEntries(url.searchParams.entries())
  return verifyAppProxyIdentity(query, shopifyAppProxySecret)
}

function resolveOptionalIdentity({ request, devCustomerBypass, shopifyAppProxySecret, sessionSecret }, url) {
  const devCustomerId = request.headers['x-mesh-customer-id']
  if (devCustomerBypass && devCustomerId) {
    return { customerId: String(devCustomerId), shop: 'local-dev' }
  }

  const sessionCookie = parseCookies(request.headers.cookie || '').mesh_splitter_session
  if (sessionCookie) {
    return verifySignedSession(sessionCookie, sessionSecret)
  }

  const query = Object.fromEntries(url.searchParams.entries())
  if (query.signature) {
    verifyAppProxySignature(query, shopifyAppProxySecret)
    if (!query.logged_in_customer_id) return null
    return verifyAppProxyIdentity(query, shopifyAppProxySecret)
  }

  return null
}

function verifyExportAuthorization(token, { secret, now }) {
  requireExportAuthSecret(secret)
  if (!token || typeof token !== 'string') {
    const error = new Error('Export authorization is required')
    error.statusCode = 401
    throw error
  }

  const parts = token.split('.')
  if (parts.length !== 2) {
    const error = new Error('Invalid export authorization')
    error.statusCode = 401
    throw error
  }
  const [encodedPayload, signature] = parts
  if (!encodedPayload || !signature) {
    const error = new Error('Invalid export authorization')
    error.statusCode = 401
    throw error
  }

  const expected = createHmac('sha256', secret).update(encodedPayload).digest('base64url')
  const expectedBuffer = Buffer.from(expected)
  const signatureBuffer = Buffer.from(signature)
  if (expectedBuffer.length !== signatureBuffer.length || !timingSafeEqual(expectedBuffer, signatureBuffer)) {
    const error = new Error('Invalid export authorization')
    error.statusCode = 401
    throw error
  }

  let payload
  try {
    payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'))
  } catch {
    const error = new Error('Invalid export authorization')
    error.statusCode = 401
    throw error
  }
  if (payload.v !== 1 || !payload.customerHash || !payload.exportId || !payload.expiresAt) {
    const error = new Error('Invalid export authorization')
    error.statusCode = 401
    throw error
  }

  if (new Date(payload.expiresAt).getTime() <= now().getTime()) {
    const error = new Error('Export authorization has expired')
    error.statusCode = 401
    throw error
  }

  return {
    ...payload,
    fingerprint: exportFingerprint(token),
  }
}

function exportFingerprint(token) {
  return createHash('sha256').update(token).digest('hex').slice(0, 16).toUpperCase()
}

function exportCustomerHash(customerId, secret) {
  return createHmac('sha256', secret).update(String(customerId)).digest('base64url')
}

function requireExportAuthSecret(secret) {
  if (secret) return
  const error = new Error('Export authorization is not configured')
  error.statusCode = 500
  throw error
}

function createDefaultStore() {
  if (process.env.CREDIT_STORE === 'datastore') {
    return new DatastoreCreditStore({
      projectId: process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT,
      namespace: process.env.DATASTORE_NAMESPACE,
    })
  }
  if (process.env.DATABASE_URL) {
    return new PostgresCreditStore({ connectionString: process.env.DATABASE_URL })
  }
  return new MemoryCreditStore()
}

async function resetCredits({ request, response, getLegacyLedger, adminSecret, adminBody }) {
  if (!adminSecret) {
    return sendJson(response, 403, { error: 'Credit reset is disabled' })
  }

  const authHeader = request.headers.authorization || ''
  const token = request.headers['x-mesh-reset-token']
    || (authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '')

  if (token !== adminSecret) {
    return sendJson(response, 401, { error: 'Unauthorized' })
  }

  if (adminBody?.all === true) {
    const result = await getLegacyLedger().resetAllAccounts()
    return sendJson(response, 200, result)
  }

  const targetCustomerId = adminBody?.customerId
  if (!targetCustomerId) {
    return sendJson(response, 400, { error: 'customerId is required' })
  }

  const account = await getLegacyLedger().resetCustomerAccount(targetCustomerId)
  return sendJson(response, 200, { account })
}

async function readJson(request) {
  const raw = await readRaw(request)
  if (!raw.length) return {}
  return JSON.parse(raw.toString('utf8'))
}

function readRaw(request) {
  return new Promise((resolve, reject) => {
    const chunks = []
    request.on('data', chunk => chunks.push(chunk))
    request.on('error', reject)
    request.on('end', () => resolve(Buffer.concat(chunks)))
  })
}

function sendJson(response, statusCode, body) {
  response.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': process.env.CORS_ALLOW_ORIGIN || '*',
  })
  response.end(JSON.stringify(body))
}

function sendHtml(response, statusCode, body) {
  response.writeHead(statusCode, {
    'Content-Type': 'text/html; charset=utf-8',
  })
  response.end(body)
}

function inferPublicAppUrl(request) {
  const proto = request.headers['x-forwarded-proto'] || 'https'
  const host = request.headers['x-forwarded-host'] || request.headers.host
  return `${proto}://${host}`
}

async function serveCasework(request, response, directory, filename) {
  // Release paths contain ASCII names and regular files only.
  if (/^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*$/i.test(filename)) {
    try {
      const file = await readFile(path.join(directory, filename))
      const tag = '"' + createHash('sha256').update(file).digest('base64url') + '"'
      const headers = {
        ETag: tag,
        'Cache-Control': filename.endsWith('.html') ? 'no-store' : 'public, no-cache',
        'X-Content-Type-Options': 'nosniff',
      }
      if (request.headers['if-none-match'] === tag) {
        response.writeHead(304, headers)
        return response.end()
      }
      response.writeHead(200, { ...headers, 'Content-Type': contentType(filename), 'Content-Length': file.length })
      return response.end(file)
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR', 'EISDIR'].includes(error.code)) throw error
    }
  }
  response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
  response.end('File not found')
}

async function serveFrontend(response, frontendDistDir, requestPath, range) {
  if (requestPath === '/favicon.ico') {
    response.writeHead(204, { 'Cache-Control': 'public, max-age=3600' })
    response.end()
    return
  }

  const normalizedPath = requestPath === '/' ? '/index.html' : requestPath
  const normalizedAssetPath = normalizedPath.startsWith('/')
    ? normalizedPath.slice(1)
    : normalizedPath
  const candidate = path.normalize(path.join(frontendDistDir, normalizedAssetPath))
  const distRoot = path.normalize(frontendDistDir)
  const candidateRelative = path.relative(distRoot, candidate)
  const isValidCandidate = candidateRelative && !candidateRelative.startsWith('..') && !path.isAbsolute(candidateRelative)
  const filePath = isValidCandidate ? candidate : path.join(distRoot, 'index.html')
  const assetRequest = normalizedPath.startsWith('/assets/')

  try {
    const file = await readFile(filePath)
    if (assetRequest && /\.(webm|mp4)$/.test(filePath)) {
      return sendVideo(response, filePath, file, range)
    }
    response.writeHead(200, {
      'Content-Type': contentType(filePath),
      'Cache-Control': cacheControl(filePath),
    })
    response.end(file)
  } catch {
    if (assetRequest) {
      const fallbackAsset = await resolveFallbackAsset(distRoot, normalizedPath)
      if (fallbackAsset) {
        const file = await readFile(fallbackAsset)
        response.writeHead(200, {
          'Content-Type': contentType(fallbackAsset),
          'Cache-Control': cacheControl(fallbackAsset),
        })
        response.end(file)
        return
      }
      response.writeHead(404, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      })
      response.end('Asset not found')
      return
    }

    try {
      const fallback = await readFile(path.join(distRoot, 'index.html'))
      response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      })
      response.end(fallback)
    } catch {
      sendHtml(response, 200, appShellHtml())
    }
  }
}

async function resolveFallbackAsset(distRoot, normalizedPath) {
  const filename = path.basename(normalizedPath)
  const extension = path.extname(filename)
  if (!['.css', '.js'].includes(extension) || !filename.startsWith('index-')) {
    return null
  }

  const assetsDir = path.join(distRoot, 'assets')
  const files = await readdir(assetsDir).catch(() => [])
  const currentEntry = files
    .filter(file => file.startsWith('index-') && file.endsWith(extension))
    .sort()
    .at(-1)
  return currentEntry ? path.join(assetsDir, currentEntry) : null
}

function sendError(response, error) {
  const statusCode = error.statusCode || 400
  return sendJson(response, statusCode, { error: error.message || 'Request failed' })
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000)
  const server = createServer()
  server.listen(port, () => {
    console.log(`MeshSplitter backend listening on :${port}`)
  })
}

function normalizeRequestPath(pathname, meshProxyPrefix = '/') {
  if (!pathname || typeof pathname !== 'string') return '/'
  if (meshProxyPrefix === '/') return pathname
  const storefrontPath = pathname.replace(/^\/(?:en|th)(?=\/)/, '')
  for (const candidate of [pathname, storefrontPath]) {
    if (candidate === meshProxyPrefix) return '/'
    if (candidate.startsWith(`${meshProxyPrefix}/`)) return candidate.slice(meshProxyPrefix.length)
  }
  return pathname
}

function normalizeProxyPrefix(rawPrefix) {
  if (typeof rawPrefix !== 'string') return '/tools/mesh-splitter'
  const trimmed = rawPrefix.trim()
  if (!trimmed || trimmed === '/') return '/'
  const withLeadingSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`
  return withLeadingSlash.endsWith('/') ? withLeadingSlash.slice(0, -1) : withLeadingSlash
}

function serializeSessionCookie(value) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  return `mesh_splitter_session=${value}; Path=/; HttpOnly; SameSite=Lax${secure}`
}

function serializeOAuthStateCookie(value) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  return `mesh_splitter_oauth_state=${value}; Path=/auth/callback; HttpOnly; SameSite=Lax${secure}`
}

function parseCookies(cookieHeader) {
  return cookieHeader.split(';').reduce((cookies, part) => {
    const [name, ...value] = part.trim().split('=')
    if (name) cookies[name] = value.join('=')
    return cookies
  }, {})
}

function appShellHtml() {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Mesh Splitter</title>
  </head>
  <body>
    <div id="app"></div>
    <p>Mesh Splitter frontend is served by the deployed static bundle.</p>
  </body>
</html>`
}

function defaultFrontendDistDir() {
  const __dirname = path.dirname(fileURLToPath(import.meta.url))
  return path.resolve(__dirname, '..', '..', 'frontend', 'dist')
}

function sendVideo(response, filePath, file, range) {
  const headers = {
    'Accept-Ranges': 'bytes',
    'Content-Type': contentType(filePath),
    'Cache-Control': cacheControl(filePath),
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(range || '')
  if (!match || (!match[1] && !match[2])) {
    response.writeHead(200, { ...headers, 'Content-Length': file.length })
    return response.end(file)
  }
  const start = match[1] ? Number(match[1]) : Math.max(0, file.length - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), file.length - 1) : file.length - 1
  if (start > end) {
    response.writeHead(416, { ...headers, 'Content-Range': `bytes */${file.length}` })
    return response.end()
  }
  response.writeHead(206, {
    ...headers,
    'Content-Range': `bytes ${start}-${end}/${file.length}`,
    'Content-Length': end - start + 1,
  })
  return response.end(file.subarray(start, end + 1))
}

function contentType(filePath) {
  if (filePath.endsWith('.js')) return 'text/javascript; charset=utf-8'
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8'
  if (filePath.endsWith('.html')) return 'text/html; charset=utf-8'
  if (filePath.endsWith('.webm')) return 'video/webm'
  if (filePath.endsWith('.mp4')) return 'video/mp4'
  if (filePath.endsWith('.vtt')) return 'text/vtt; charset=utf-8'
  if (filePath.endsWith('.png')) return 'image/png'
  if (filePath.endsWith('.txt') || path.basename(filePath) === 'LICENSE') return 'text/plain; charset=utf-8'
  if (filePath.endsWith('.webp')) return 'image/webp'
  if (filePath.endsWith('.svg')) return 'image/svg+xml'
  if (filePath.endsWith('.ico')) return 'image/x-icon'
  if (filePath.endsWith('.json')) return 'application/json'
  if (filePath.endsWith('.wasm')) return 'application/wasm'
  return 'application/octet-stream'
}

function cacheControl(filePath) {
  if (filePath.endsWith('.html')) return 'no-store'
  if (filePath.includes(`${path.sep}assets${path.sep}`)) return 'public, max-age=31536000, immutable'
  return 'public, max-age=3600'
}
