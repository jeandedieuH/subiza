import { defineConfig } from 'vite-plus'

export default defineConfig({
  pack: {
    entry: ['src/index.ts', 'src/embed.ts'],
    dts: true,
    format: ['esm', 'cjs'],
    sourcemap: true,
    minify: false
  }
})
