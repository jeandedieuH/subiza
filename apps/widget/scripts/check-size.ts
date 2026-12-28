import { resolve } from 'node:path'

const distDir = resolve(import.meta.dir, '../dist')

async function gzipSize(filename: string): Promise<number> {
  const bytes = new Uint8Array(await Bun.file(resolve(distDir, filename)).arrayBuffer())
  return Bun.gzipSync(bytes).byteLength
}

const loaderGzip = await gzipSize('loader.js')
const chatGzip = await gzipSize('chat.js')
const totalGzip = loaderGzip + chatGzip
const voiceGzip = await gzipSize('voice.js')
const markdownGzip = await gzipSize('markdown.js')
const extrasGzip = await gzipSize('extras.js')
const localesGzip = await gzipSize('locales.js')
const prechatGzip = await gzipSize('prechat.js')
const helpGzip = await gzipSize('help.js')
const interactiveGzip = await gzipSize('interactive.js')
const visibilityGzip = await gzipSize('visibility.js')

const MAX_LOADER = 3.5 * 1024
const MAX_CHAT = 12.5 * 1024
const MAX_TOTAL = 16 * 1024

console.log(
  `@subiza/widget gzip sizes -> loader.js: ${loaderGzip} B (limit ${MAX_LOADER} B), chat.js: ${chatGzip} B (limit ${MAX_CHAT} B), total: ${totalGzip} B (limit ${MAX_TOTAL} B)`
)
console.log(
  `@subiza/widget lazy chunks -> voice.js: ${voiceGzip} B, markdown.js: ${markdownGzip} B, extras.js: ${extrasGzip} B, locales.js: ${localesGzip} B, prechat.js: ${prechatGzip} B, help.js: ${helpGzip} B, interactive.js: ${interactiveGzip} B, visibility.js: ${visibilityGzip} B`
)

if (loaderGzip >= MAX_LOADER || chatGzip >= MAX_CHAT || totalGzip >= MAX_TOTAL) {
  console.error('Widget bundle size budget exceeded!')
  process.exit(1)
}
