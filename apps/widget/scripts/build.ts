import { mkdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'

const rootDir = resolve(import.meta.dir, '..')
const distDir = resolve(rootDir, 'dist')

await rm(distDir, { recursive: true, force: true })
await mkdir(distDir, { recursive: true })

const entrypoints = [
  resolve(rootDir, 'src/loader.ts'),
  resolve(rootDir, 'src/chat.ts'),
  resolve(rootDir, 'src/voice.ts'),
  resolve(rootDir, 'src/markdown.ts'),
  resolve(rootDir, 'src/extras.ts'),
  resolve(rootDir, 'src/prechat.ts'),
  resolve(rootDir, 'src/help.ts'),
  resolve(rootDir, 'src/interactive.ts'),
  resolve(rootDir, 'src/locales.ts'),
  resolve(rootDir, 'src/visibility.ts')
]

for (const entry of entrypoints) {
  const result = await Bun.build({
    entrypoints: [entry],
    outdir: distDir,
    target: 'browser',
    format: 'esm',
    minify: true,
    sourcemap: 'none',
    define: { 'process.env.NODE_ENV': '"production"' }
  })

  if (!result.success) {
    console.error(`Failed to build ${entry}:`, result.logs)
    process.exit(1)
  }
}

console.log(
  'Built @subiza/widget into dist/{loader,chat,voice,markdown,extras,prechat,help,interactive,locales,visibility}.js'
)
