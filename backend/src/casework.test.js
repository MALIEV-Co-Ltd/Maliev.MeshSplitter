import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createServer } from './server.js'

describe('Casework storefront delivery', () => {
  const shell = '<title>Casework</title><script src="./startup.js?v=36"></script>'
  const wasm = Buffer.from([0, 97, 115, 109, 1, 0, 0, 0])
  let server, baseUrl, dir

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'casework-'))
    await mkdir(path.join(dir, 'vendor'))
    await writeFile(path.join(dir, 'index.html'), shell)
    await writeFile(path.join(dir, 'startup.js'), 'export const ready = true')
    await writeFile(path.join(dir, 'style.css'), 'html { margin: 0 }')
    await writeFile(path.join(dir, 'maliev-logo.png'), Buffer.from([137, 80, 78, 71]))
    await writeFile(path.join(dir, 'vendor', 'manifold.wasm'), wasm)
    server = createServer({ caseworkDistDir: dir })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    baseUrl = 'http://127.0.0.1:' + server.address().port
  })

  afterAll(async () => {
    await new Promise(resolve => server.close(resolve))
    await rm(dir, { recursive: true, force: true })
  })

  it.each(['/casework', '/tools/mesh-splitter/casework', '/th/tools/mesh-splitter/casework'])(
    'opens the editor and relative versioned modules at %s', async mount => {
      const response = await fetch(baseUrl + mount + '/')
      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toContain('text/html')
      expect(response.headers.get('cache-control')).toBe('no-store')
      expect(await response.text()).toBe(shell)
      const module = await fetch(new URL('./startup.js?v=36', response.url))
      expect(module.headers.get('content-type')).toContain('javascript')
      expect(await module.text()).toBe('export const ready = true')
    },
  )

  it('keeps slash redirects on the storefront, with the requested language', async () => {
    const entry = baseUrl + '/th/tools/mesh-splitter/casework'
    const redirect = await fetch(entry + '?locale=th&shop=test.myshopify.com&signature=example', { redirect: 'manual' })
    expect(redirect.status).toBe(308)
    expect(new URL(redirect.headers.get('location'), redirect.url).href).toBe(entry + '/?locale=th')
  })

  it('serves WASM bytes, styles and logo with their browser MIME types', async () => {
    const response = await fetch(baseUrl + '/casework/vendor/manifold.wasm')
    expect(response.headers.get('content-type')).toBe('application/wasm')
    expect(Buffer.from(await response.arrayBuffer())).toEqual(wasm)
    const cached = await fetch(response.url, { headers: { 'If-None-Match': response.headers.get('etag') } })
    expect(cached.status).toBe(304)
    expect(await cached.text()).toBe('')
    for (const [asset, type] of [['style.css?v=36', 'text/css'], ['maliev-logo.png', 'image/png']]) {
      const head = await fetch(baseUrl + '/casework/' + asset, { method: 'HEAD' })
      expect(head.status).toBe(200)
      expect(head.headers.get('content-type')).toContain(type)
      expect(Number(head.headers.get('content-length'))).toBeGreaterThan(0)
      expect(await head.text()).toBe('')
    }
  })

  it('returns 404 for unpublished files, including missing modules and directories', async () => {
    for (const file of ['app-missing.js', 'vendor/', 'qa', 'unpublished.html']) {
      const response = await fetch(baseUrl + '/tools/mesh-splitter/casework/' + file)
      expect(response.status).toBe(404)
      expect(response.headers.get('content-type')).toContain('text/plain')
      expect(response.headers.get('cache-control')).toBe('no-store')
    }
  })
})
