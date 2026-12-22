import { aot } from 'elysia/plugin/aot/bun'

const result = await Bun.build({
  entrypoints: ['src/index.ts'],
  outdir: 'dist',
  target: 'bun',
  minify: {
    whitespace: true,
    syntax: true
  },
  plugins: [
    aot('src/index.ts', {
      target: 'bun',
      // Enterprise (/ee) modules load at runtime as TypeScript source outside the
      // bundle (see Dockerfile), and docs/static routes depend on runtime config.
      // Keep runtime compilation available for routes absent from the build manifest.
      strip: false
    })
  ]
})

if (!result.success) {
  console.error(result.logs)
  process.exit(1)
}

process.exit(0)
