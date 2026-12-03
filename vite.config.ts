import { defineConfig } from 'vite-plus'

export default defineConfig({
  // Mirror biome.json formatting so `vp fmt`/`vp check` don't fight the
  // established Biome style (single quotes, no semicolons, no trailing commas).
  fmt: {
    singleQuote: true,
    semi: false,
    printWidth: 100,
    trailingComma: 'none',
    ignorePatterns: [
      '**/dist/**',
      '**/build/**',
      '**/coverage/**',
      '**/.output/**',
      '**/.tanstack/**',
      'packages/db/drizzle/**',
      'apps/platform/src/styles/tokens.generated.css',
      'apps/marketing/src/styles/tokens.generated.css',
      'apps/marketing/src/routeTree.gen.ts'
    ]
  },
  // Biome remains the repo formatter, so `vp check` skips the format step.
  // `vp fmt` is still available standalone and is configured to match Biome style.
  check: {
    fmt: false
  },
  // This repo's tests run on bun:test (`turbo run test`) and Playwright e2e
  // (`bun run test:e2e`), not Vitest — every existing *.test.ts/*.spec.ts file
  // belongs to one of those runners and fails under Vitest. `vp test` therefore
  // only picks up files explicitly named *.vitest.test.ts as an opt-in
  // convention; widen this when Vitest is deliberately adopted.
  test: {
    passWithNoTests: true,
    include: ['**/*.vitest.{test,spec}.?(c|m)[jt]s?(x)']
  },
  lint: {
    jsPlugins: [{ name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin' }],
    rules: { 'vite-plus/prefer-vite-plus-imports': 'error' },
    options: { typeAware: true, typeCheck: true }
  }
})
