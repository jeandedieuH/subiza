import { afterAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { LocalDiskStorage, validateAttachmentUpload } from '../libs/storage'

const tempDir = mkdtempSync(join(tmpdir(), 'subiza-storage-test-'))

afterAll(() => {
  rmSync(tempDir, { recursive: true, force: true })
})

describe('@subiza/server attachment validation & LocalDiskStorage', () => {
  test('accepts valid PNG magic bytes and sanitizes filename', () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
    const validated = validateAttachmentUpload({
      filename: '../../evil screenshot (1).png',
      mimeType: 'image/png',
      bytes: pngBytes,
      maxBytes: 1024 * 1024
    })
    expect(validated.mimeType).toBe('image/png')
    expect(validated.safeFilename).toBe('evil_screenshot__1_.png')
    expect(validated.sizeBytes).toBe(pngBytes.byteLength)
  })

  test('rejects SVG, HTML, oversized payloads, and spoofed binaries', () => {
    const svgBytes = new TextEncoder().encode('<svg onload="alert(1)"></svg>')
    expect(() =>
      validateAttachmentUpload({
        filename: 'xss.svg',
        mimeType: 'image/svg+xml',
        bytes: svgBytes,
        maxBytes: 1024
      })
    ).toThrow()

    const exeBytes = new Uint8Array([0x4d, 0x5a, 0x90, 0x00])
    expect(() =>
      validateAttachmentUpload({
        filename: 'fake.png',
        mimeType: 'image/png',
        bytes: exeBytes,
        maxBytes: 1024
      })
    ).toThrow()

    const plainBytes = new TextEncoder().encode('hello')
    expect(() =>
      validateAttachmentUpload({
        filename: 'big.txt',
        mimeType: 'text/plain',
        bytes: plainBytes,
        maxBytes: 2
      })
    ).toThrow()
  })

  test('stores, retrieves, deletes, and blocks path traversal on LocalDiskStorage', async () => {
    const storage = new LocalDiskStorage(tempDir)
    const payload = new TextEncoder().encode('subiza-attachment-payload')

    await storage.putObject({
      key: 'ws-1/att-1.txt',
      bytes: payload,
      contentType: 'text/plain'
    })

    const loaded = await storage.getObject('ws-1/att-1.txt')
    expect(loaded).not.toBeNull()
    expect(new TextDecoder().decode(loaded?.bytes)).toBe('subiza-attachment-payload')

    await expect(storage.getObject('../outside.txt')).rejects.toThrow()

    await storage.deleteObject('ws-1/att-1.txt')
    expect(await storage.getObject('ws-1/att-1.txt')).toBeNull()
  })
})
