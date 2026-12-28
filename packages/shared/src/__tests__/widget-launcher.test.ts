import { describe, expect, test } from 'bun:test'
import { DEFAULT_LAUNCHER_LABEL, LAUNCHER_LABELS, resolveLauncherLabel } from '../widget-launcher'

describe('resolveLauncherLabel', () => {
  test('resolves labels for supported locales including region tags', () => {
    expect(resolveLauncherLabel('en')).toBe(DEFAULT_LAUNCHER_LABEL)
    expect(resolveLauncherLabel('en-US')).toBe(DEFAULT_LAUNCHER_LABEL)
    expect(resolveLauncherLabel('fr')).toBe(LAUNCHER_LABELS.fr)
    expect(resolveLauncherLabel('fr-CA')).toBe(LAUNCHER_LABELS.fr)
    expect(resolveLauncherLabel('de')).toBe(LAUNCHER_LABELS.de)
    expect(resolveLauncherLabel('pt')).toBe(LAUNCHER_LABELS.pt)
    expect(resolveLauncherLabel('pt-BR')).toBe(LAUNCHER_LABELS.pt)
    expect(resolveLauncherLabel('rw')).toBe(LAUNCHER_LABELS.rw)
    expect(resolveLauncherLabel('sw')).toBe(LAUNCHER_LABELS.sw)
    expect(resolveLauncherLabel('sw-KE')).toBe(LAUNCHER_LABELS.sw)
  })

  test('handles case, underscores, and whitespace', () => {
    expect(resolveLauncherLabel(' FR ')).toBe(LAUNCHER_LABELS.fr)
    expect(resolveLauncherLabel('en_US')).toBe(DEFAULT_LAUNCHER_LABEL)
  })

  test('falls back to English for missing or unknown locales', () => {
    expect(resolveLauncherLabel(undefined)).toBe(DEFAULT_LAUNCHER_LABEL)
    expect(resolveLauncherLabel('')).toBe(DEFAULT_LAUNCHER_LABEL)
    expect(resolveLauncherLabel('xx')).toBe(DEFAULT_LAUNCHER_LABEL)
    expect(resolveLauncherLabel('ja-JP')).toBe(DEFAULT_LAUNCHER_LABEL)
  })

  test('ships a label for every widget locale', () => {
    // locales.ts in the widget bundles fr/es/de/pt/rw/sw/ar/he — keep the maps aligned.
    for (const locale of ['fr', 'es', 'de', 'pt', 'rw', 'sw', 'ar', 'he'] as const) {
      expect(LAUNCHER_LABELS[locale]).toBeTruthy()
    }
  })
})
