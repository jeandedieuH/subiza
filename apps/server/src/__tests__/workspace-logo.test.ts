import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LocalDiskStorage } from '../libs/storage'
import {
  buildWorkspaceLogoPublicUrl,
  extractManagedWorkspaceLogoKey,
  loadPublicWorkspaceLogo,
  storeWorkspaceLogoFile,
  WORKSPACE_LOGO_MAX_BYTES
} from '../modules/workspaces/logo'

const tempDir = mkdtempSync(join(tmpdir(), 'subiza-workspace-logo-test-'))
const storage = new LocalDiskStorage(tempDir)
const WORKSPACE_ID = '01955555-5555-7555-8555-555555555555'
const OTHER_WORKSPACE_ID = '01966666-6666-7666-8666-666666666666'

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37])

afterAll(() => {
  rmSync(tempDir, { recursive: true, force: true })
})

describe('workspace live chat icon storage helpers', () => {
  test('stores a valid PNG icon and loads it back with the expected MIME type', async () => {
    const file = new File([PNG_BYTES], 'brand-icon.png', { type: 'image/png' })
    const stored = await storeWorkspaceLogoFile({
      storageDriver: storage,
      workspaceId: WORKSPACE_ID,
      file
    })
    expect(stored.ok).toBe(true)
    if (!stored.ok) return

    expect(stored.mimeType).toBe('image/png')
    expect(stored.filename.endsWith('.png')).toBe(true)

    const loaded = await loadPublicWorkspaceLogo({
      storageDriver: storage,
      workspaceId: WORKSPACE_ID,
      filename: stored.filename
    })
    expect(loaded).not.toBeNull()
    expect(loaded?.mimeType).toBe('image/png')
    expect(loaded?.bytes).toEqual(PNG_BYTES)

    const publicUrl = buildWorkspaceLogoPublicUrl({
      appUrl: 'https://api.subiza.example///',
      workspaceId: WORKSPACE_ID,
      filename: stored.filename
    })
    expect(publicUrl).toBe(
      `https://api.subiza.example/api/v1/widget/logos/${WORKSPACE_ID}/${stored.filename}`
    )
    expect(extractManagedWorkspaceLogoKey({ logoUrl: publicUrl, workspaceId: WORKSPACE_ID })).toBe(
      stored.storageKey
    )
  })

  test('rejects non-image uploads, SVG payloads, empty files, and files over 2 MB', async () => {
    const emptyFile = new File([], 'empty.png', { type: 'image/png' })
    const emptyRes = await storeWorkspaceLogoFile({
      storageDriver: storage,
      workspaceId: WORKSPACE_ID,
      file: emptyFile
    })
    expect(emptyRes.ok).toBe(false)

    const pdfFile = new File([PDF_BYTES], 'doc.pdf', { type: 'application/pdf' })
    const pdfRes = await storeWorkspaceLogoFile({
      storageDriver: storage,
      workspaceId: WORKSPACE_ID,
      file: pdfFile
    })
    expect(pdfRes.ok).toBe(false)

    const svgFile = new File(['<svg onload="alert(1)"></svg>'], 'icon.svg', {
      type: 'image/svg+xml'
    })
    const svgRes = await storeWorkspaceLogoFile({
      storageDriver: storage,
      workspaceId: WORKSPACE_ID,
      file: svgFile
    })
    expect(svgRes.ok).toBe(false)

    const oversized = new Uint8Array(WORKSPACE_LOGO_MAX_BYTES + 1)
    oversized.set(PNG_BYTES)
    const bigFile = new File([oversized], 'huge.png', { type: 'image/png' })
    const bigRes = await storeWorkspaceLogoFile({
      storageDriver: storage,
      workspaceId: WORKSPACE_ID,
      file: bigFile
    })
    expect(bigRes.ok).toBe(false)
  })

  test('ignores external URLs, other workspaces, and invalid filenames', async () => {
    expect(
      extractManagedWorkspaceLogoKey({
        logoUrl: 'https://cdn.example.com/logo.png',
        workspaceId: WORKSPACE_ID
      })
    ).toBeNull()

    const otherUrl = buildWorkspaceLogoPublicUrl({
      appUrl: 'https://api.subiza.example',
      workspaceId: OTHER_WORKSPACE_ID,
      filename: '01955555-5555-7555-8555-555555555555.png'
    })
    expect(
      extractManagedWorkspaceLogoKey({ logoUrl: otherUrl, workspaceId: WORKSPACE_ID })
    ).toBeNull()

    expect(
      await loadPublicWorkspaceLogo({
        storageDriver: storage,
        workspaceId: WORKSPACE_ID,
        filename: '../secret.png'
      })
    ).toBeNull()
  })
})
