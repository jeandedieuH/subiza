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

    expect(() =>
      validateAttachmentUpload({
        filename: 'spoofed.webm',
        mimeType: 'audio/webm',
        bytes: exeBytes,
        maxBytes: 1024
      })
    ).toThrow()

    // UTF-16 LE BOM must not pass as MP3 audio/mpeg, and active extensions must be rejected
    const utf16BomHtml = new Uint8Array([0xff, 0xfe, 0x3c, 0x00, 0x73, 0x00])
    expect(() =>
      validateAttachmentUpload({
        filename: 'payload.mp3',
        mimeType: 'audio/mpeg',
        bytes: utf16BomHtml,
        maxBytes: 1024
      })
    ).toThrow()

    expect(() =>
      validateAttachmentUpload({
        filename: 'payload.html',
        mimeType: 'text/plain',
        bytes: plainBytes,
        maxBytes: 1024
      })
    ).toThrow()
  })

  test('accepts browser voice-note formats (WebM, OGG, WAV, M4A)', () => {
    const webmBytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42])
    expect(
      validateAttachmentUpload({
        filename: 'voice-note.webm',
        mimeType: 'audio/webm;codecs=opus',
        bytes: webmBytes,
        maxBytes: 1024
      }).mimeType
    ).toBe('audio/webm')

    const oggBytes = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0x00])
    expect(
      validateAttachmentUpload({
        filename: 'voice-note.ogg',
        mimeType: 'audio/ogg;codecs=opus',
        bytes: oggBytes,
        maxBytes: 1024
      }).mimeType
    ).toBe('audio/ogg')

    const wavBytes = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45
    ])
    expect(
      validateAttachmentUpload({
        filename: 'voice-note.wav',
        mimeType: 'audio/wav',
        bytes: wavBytes,
        maxBytes: 1024
      }).mimeType
    ).toBe('audio/wav')

    const m4aBytes = new Uint8Array([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20
    ])
    expect(
      validateAttachmentUpload({
        filename: 'voice-note.m4a',
        mimeType: 'audio/mp4',
        bytes: m4aBytes,
        maxBytes: 1024
      }).mimeType
    ).toBe('audio/mp4')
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
