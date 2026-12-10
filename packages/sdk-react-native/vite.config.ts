import { defineConfig } from 'vite-plus'

export default defineConfig({
  pack: {
    entry: ['src/index.ts', 'src/chat-sheet.tsx'],
    dts: true,
    format: ['esm', 'cjs'],
    sourcemap: true,
    minify: false
  }
})
