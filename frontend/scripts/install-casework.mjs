import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import JSZip from 'jszip'

const release = JSON.parse(await readFile(new URL('./casework-release.json', import.meta.url), 'utf8'))
const destination = path.resolve(process.argv[2])
const response = await fetch(release.url)
if (!response.ok) throw new Error(`Casework release download returned HTTP ${response.status}`)

const bytes = Buffer.from(await response.arrayBuffer())
if (createHash('sha256').update(bytes).digest('hex') !== release.sha256) {
  throw new Error('Casework release checksum mismatch')
}
const archive = await JSZip.loadAsync(bytes)
if (!/^[a-f0-9]{40}$/.test(release.sourceCommit) || archive.comment !== release.sourceCommit) {
  throw new Error('Casework release commit does not match the Git archive')
}
for (const name of ['dist/index.html', 'dist/startup.js', 'dist/vendor/manifold.wasm']) {
  if (!archive.file(name)) throw new Error(`Missing Casework runtime file: ${name}`)
}

// The private product release contains browser files and its vendor notices.
const allowed = /^dist\/(?:[\w-]+\/)*(?:[a-zA-Z0-9][\w.-]*\.(?:html|css|js|wasm|webp|png)|(?:[\w-]+-)?LICENSE(?:-[\w-]+)?(?:\.txt)?)$/
const files = Object.values(archive.files).filter(file => !file.dir)
for (const file of files) {
  if (!allowed.test(file.name) || file.name !== file.unsafeOriginalName) {
    throw new Error(`Unexpected Casework release path: ${file.name}`)
  }
}
await mkdir(destination)
for (const file of files) {
  const output = path.join(destination, file.name.slice('dist/'.length))
  await mkdir(path.dirname(output), { recursive: true })
  await writeFile(output, await file.async('nodebuffer'))
}
console.log(`Installed Casework runtime ${release.sourceCommit}`)
