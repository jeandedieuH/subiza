import { describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const repoRoot = resolve(import.meta.dir, '../../../..')

function collectSourceFiles(dir: string): string[] {
  const files: string[] = []
  if (!existsSync(dir)) return files
  for (const entry of readdirSync(dir)) {
    if (['node_modules', 'dist', '.turbo'].includes(entry)) continue
    const fullPath = join(dir, entry)
    if (statSync(fullPath).isDirectory()) {
      files.push(...collectSourceFiles(fullPath))
    } else if (/\.(ts|tsx)$/.test(entry) && !entry.endsWith('.test.ts')) {
      files.push(fullPath)
    }
  }
  return files
}

/**
 * M7 exit-criteria guard: the OSS core must never statically depend on /ee.
 * The only legal reference is the dynamic, license-gated import inside ee-loader.
 */
describe('ee isolation', () => {
  test('no core source file statically imports the /ee module', () => {
    const offenders: string[] = []
    for (const scope of ['apps', 'packages']) {
      for (const file of collectSourceFiles(join(repoRoot, scope))) {
        if (file.includes('ee-loader')) continue
        const source = readFileSync(file, 'utf8')
        if (/from\s+['"][^'"]*\bee\//.test(source) || /require\(['"][^'"]*\bee\//.test(source)) {
          offenders.push(file)
        }
      }
    }
    expect(offenders).toEqual([])
  })

  test('core operates with /ee absent or license key unset', async () => {
    const { loadEnterprisePlugins } = await import('../libs/ee-loader')
    const warnings: string[] = []
    const logger = {
      warn: (message: string) => warnings.push(message),
      info: () => undefined,
      error: () => undefined,
      debug: () => undefined
    } as never
    // Neither absence of a key nor absence of the /ee directory may throw —
    // core operates 100% independently when SUBIZA_LICENSE_KEY is unset.
    await expect(
      loadEnterprisePlugins({ app: {} as never, licenseKey: undefined, logger })
    ).resolves.toBeUndefined()
    await expect(
      loadEnterprisePlugins({
        app: {} as never,
        licenseKey: 'test-key',
        logger,
        eeEntryPath: resolve(repoRoot, 'ee/src/non-existent-entry.ts')
      })
    ).resolves.toBeUndefined()
    expect(warnings.length).toBeGreaterThan(0)
  })
})
