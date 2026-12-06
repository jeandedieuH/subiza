import type { AttachmentItem, WidgetStrings } from '../types'

/** Dynamically loads sibling feature chunks without bundling them into chat.js. */
export function loadWidgetChunk<T>(moduleBaseUrl: string, file: string): Promise<T> {
  const url = new URL(`./${file}`, moduleBaseUrl).toString()
  return import(url) as Promise<T>
}

export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function apiJson<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  if (!res.ok) {
    const errBody = (await res.json().catch(() => null)) as { error?: string } | null
    throw new HttpError(res.status, errBody?.error ?? `Request failed (${res.status})`)
  }
  return (await res.json()) as T
}

export function hasMarkdownSyntax(text: string): boolean {
  return /[*_~`#>[\]]|https?:\/\/|^\s*[-*]\s+|^\s*\d+\.\s+/m.test(text)
}

export function resolveWidgetAttachmentUrl(
  apiUrl: string,
  att: AttachmentItem,
  token: string | null,
  download = false
): string {
  const base = `${apiUrl.replace(/\/+$/, '')}/api/v1/widget/attachments/${encodeURIComponent(att.id)}`
  const params = new URLSearchParams()
  if (token) params.set('token', token)
  if (download) params.set('download', '1')
  const qs = params.toString()
  return qs ? `${base}?${qs}` : base
}

export function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  } catch {
    return ''
  }
}

export function formatDayLabel(iso: string, strings: WidgetStrings): string {
  try {
    const date = new Date(iso)
    const now = new Date()
    if (date.toDateString() === now.toDateString()) return strings.today
    const y = new Date(now)
    y.setDate(now.getDate() - 1)
    if (date.toDateString() === y.toDateString()) return strings.yesterday
    return date.toLocaleDateString([], { month: 'short', day: 'numeric' })
  } catch {
    return ''
  }
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1048576).toFixed(1)} MB`
}
