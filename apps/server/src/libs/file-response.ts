function isInlineMediaMime(mimeType: string): boolean {
  if (mimeType === 'image/svg+xml') return false
  return mimeType.startsWith('image/') || mimeType.startsWith('audio/') || mimeType === 'video/mp4'
}

/** Streams stored media with RFC 7233 byte-range support so MP4 playback can seek. */
export function buildDownloadResponse({
  bytes,
  filename,
  mimeType,
  request,
  forceDownload = false,
  cacheControl = 'private, max-age=3600'
}: {
  bytes: Uint8Array
  filename: string
  mimeType: string
  request?: Request
  forceDownload?: boolean
  cacheControl?: string
}): Response {
  const safeName = filename.replace(/"/g, '')
  const disposition = !forceDownload && isInlineMediaMime(mimeType) ? 'inline' : 'attachment'
  const total = bytes.byteLength
  const baseHeaders: Record<string, string> = {
    'Content-Type': mimeType,
    'Content-Disposition': `${disposition}; filename="${safeName}"`,
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': 'sandbox',
    'Cache-Control': cacheControl
  }

  const rangeHeader = request?.headers.get('range')
  if (rangeHeader && total > 0) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim())
    if (match) {
      const startStr = match[1]
      const endStr = match[2]
      let start = startStr ? Number.parseInt(startStr, 10) : 0
      let end = endStr ? Number.parseInt(endStr, 10) : total - 1

      if (!startStr && endStr) {
        const suffixLength = Number.parseInt(endStr, 10)
        start = Math.max(0, total - suffixLength)
        end = total - 1
      }

      if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start >= total || start > end) {
        return new Response(null, {
          status: 416,
          headers: { ...baseHeaders, 'Content-Range': `bytes */${total}` }
        })
      }

      end = Math.min(end, total - 1)
      const chunk = bytes.subarray(start, end + 1)
      const chunkBuffer = chunk.buffer.slice(
        chunk.byteOffset,
        chunk.byteOffset + chunk.byteLength
      ) as ArrayBuffer
      return new Response(chunkBuffer, {
        status: 206,
        headers: {
          ...baseHeaders,
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Content-Length': String(chunk.byteLength)
        }
      })
    }
  }

  const bodyBuffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer
  return new Response(bodyBuffer, {
    status: 200,
    headers: {
      ...baseHeaders,
      'Content-Length': String(total)
    }
  })
}
