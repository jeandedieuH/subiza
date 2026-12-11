import { defineConfig } from 'vite-plus'

export default defineConfig({
  pack: {
    entry: ['src/index.ts', 'src/embed.ts', 'src/client.ts', 'src/server.ts'],
    dts: true,
    format: ['esm', 'cjs'],
    sourcemap: true,
    minify: false
  }
})
