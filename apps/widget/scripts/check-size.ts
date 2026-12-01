import { resolve } from 'node:path'

const distDir = resolve(import.meta.dir, '../dist')
const loaderBytes = new Uint8Array(await Bun.file(resolve(distDir, 'loader.js')).arrayBuffer())
const chatBytes = new Uint8Array(await Bun.file(resolve(distDir, 'chat.js')).arrayBuffer())

const loaderGzip = Bun.gzipSync(loaderBytes).byteLength
const chatGzip = Bun.gzipSync(chatBytes).byteLength
const totalGzip = loaderGzip + chatGzip

const MAX_LOADER = 3 * 1024
const MAX_CHAT = 12 * 1024
const MAX_TOTAL = 15 * 1024

console.log(
  `@subiza/widget gzip sizes -> loader.js: ${loaderGzip} B (limit ${MAX_LOADER} B), chat.js: ${chatGzip} B (limit ${MAX_CHAT} B), total: ${totalGzip} B (limit ${MAX_TOTAL} B)`
)

if (loaderGzip >= MAX_LOADER || chatGzip >= MAX_CHAT || totalGzip >= MAX_TOTAL) {
  console.error('Widget bundle size budget exceeded!')
  process.exit(1)
}
