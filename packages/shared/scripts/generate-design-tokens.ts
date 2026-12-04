import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import {
  BRAND_COLORS,
  MOTION_TOKENS,
  NEUTRAL_COLORS,
  RADIUS_TOKENS,
  SEMANTIC_COLOR_TOKENS,
  SHADOW_TOKENS,
  STATUS_COLORS,
  TYPOGRAPHY_TOKENS
} from '../src/design-tokens'

const outputPaths = [
  resolve(import.meta.dir, '../../../apps/platform/src/styles/tokens.generated.css'),
  resolve(import.meta.dir, '../../../apps/marketing/src/styles/tokens.generated.css'),
  resolve(import.meta.dir, '../../../apps/admin/src/styles/tokens.generated.css')
]
const isCheckMode = process.argv.includes('--check')

function toKebabCase(key: string): string {
  return key.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)
}

function appendTokenObject(
  lines: string[],
  tokens: Record<string, unknown>,
  prefix: string,
  indent = '  '
): void {
  for (const [key, value] of Object.entries(tokens)) {
    const name = `${prefix}${toKebabCase(key)}`
    if (typeof value === 'string') {
      lines.push(`${indent}--${name}: ${value};`)
      continue
    }

    if (value && typeof value === 'object') {
      appendTokenObject(lines, value as Record<string, unknown>, `${name}-`, indent)
    }
  }
}

function renderGeneratedCss(): string {
  const lines: string[] = [
    '/* AUTO-GENERATED FILE — DO NOT EDIT DIRECTLY.',
    '   Source of truth: packages/shared/src/design-tokens.ts.',
    '   Update with: bun run generate:tokens. */',
    '',
    ':root {',
    '  color-scheme: light;',
    '',
    '  /* Primitive color scales */'
  ]

  appendTokenObject(lines, BRAND_COLORS, 'brand-')
  appendTokenObject(lines, NEUTRAL_COLORS, 'neutral-')
  appendTokenObject(lines, STATUS_COLORS, 'status-')

  lines.push('', '  /* Typography */')
  appendTokenObject(
    lines,
    {
      fontSans: TYPOGRAPHY_TOKENS.fontSans,
      fontMono: TYPOGRAPHY_TOKENS.fontMono,
      typeMicroSize: TYPOGRAPHY_TOKENS.microSize,
      typeMicroLineHeight: TYPOGRAPHY_TOKENS.microLineHeight,
      typeCaptionSize: TYPOGRAPHY_TOKENS.captionSize,
      typeCaptionLineHeight: TYPOGRAPHY_TOKENS.captionLineHeight
    },
    'sbz-'
  )

  lines.push('', '  /* Radius, elevation, and motion */')
  appendTokenObject(lines, RADIUS_TOKENS, 'sbz-radius-')
  appendTokenObject(lines, SHADOW_TOKENS, 'sbz-shadow-')
  appendTokenObject(lines, MOTION_TOKENS, 'sbz-motion-')

  lines.push('', '  /* Semantic light-mode colors */')
  appendTokenObject(lines, SEMANTIC_COLOR_TOKENS.light, '')

  lines.push(
    '',
    '  /* Tailwind transition defaults */',
    '  --default-transition-duration: var(--sbz-motion-duration-base);',
    '  --default-transition-timing-function: var(--sbz-motion-ease-out);',
    '}',
    '',
    '.dark {',
    '  color-scheme: dark;',
    ''
  )

  appendTokenObject(lines, SEMANTIC_COLOR_TOKENS.dark, '')
  lines.push('}', '')

  return lines.join('\n')
}

async function main(): Promise<void> {
  const generated = renderGeneratedCss()

  if (isCheckMode) {
    for (const outputPath of outputPaths) {
      const current = await readFile(outputPath, 'utf8').catch(() => null)
      if (current !== generated) {
        console.error(
          `Design token CSS is stale at ${outputPath}. Run \`bun run generate:tokens\` and commit the generated files.`
        )
        process.exit(1)
      }
    }
    console.log('Design token CSS is up to date.')
    return
  }

  for (const outputPath of outputPaths) {
    await mkdir(dirname(outputPath), { recursive: true })
    await writeFile(outputPath, generated, 'utf8')
    console.log(`Generated ${outputPath}`)
  }
}

await main()
