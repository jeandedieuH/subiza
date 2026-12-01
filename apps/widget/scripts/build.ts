import { mkdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'

const rootDir = resolve(import.meta.dir, '..')
const distDir = resolve(rootDir, 'dist')

await rm(distDir, { recursive: true, force: true })
await mkdir(distDir, { recursive: true })

const loaderBuild = await Bun.build({
  entrypoints: [resolve(rootDir, 'src/loader.ts')],
  outdir: distDir,
  target: 'browser',
  format: 'esm',
  minify: true,
  sourcemap: 'none'
})

if (!loaderBuild.success) {
  console.error('Failed to build widget loader:', loaderBuild.logs)
  process.exit(1)
}

const chatBuild = await Bun.build({
  entrypoints: [resolve(rootDir, 'src/chat.tsx')],
  outdir: distDir,
  target: 'browser',
  format: 'esm',
  minify: true,
  sourcemap: 'none'
})

if (!chatBuild.success) {
  console.error('Failed to build widget chat:', chatBuild.logs)
  process.exit(1)
}

console.log('Built @subiza/widget into dist/loader.js and dist/chat.js')
