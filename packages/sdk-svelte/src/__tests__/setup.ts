import { GlobalRegistrator } from '@happy-dom/global-registrator'
import { plugin } from 'bun'
import { compile } from 'svelte/compiler'

// Happy DOM must exist before Svelte's client runtime is evaluated.
if (!globalThis.document) {
  GlobalRegistrator.register()
}

// Bun does not compile .svelte modules natively. This small test-only plugin
// uses the real Svelte compiler so tests exercise the same component source
// that consumers compile in their own applications.
plugin({
  name: 'subiza-svelte-test-compiler',
  setup(build) {
    build.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
      const source = await Bun.file(path).text()
      const compiled = compile(source, {
        filename: path,
        generate: 'client',
        dev: true
      })
      return {
        contents: compiled.js.code,
        loader: 'js'
      }
    })
  }
})
