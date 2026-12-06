import type { InboxView } from '@subiza/shared'

export interface InboxViewOption {
  id: InboxView
  label: string
  shortLabel: string
}

export const INBOX_VIEW_OPTIONS: InboxViewOption[] = [
  { id: 'my_inbox', label: 'My Inbox', shortLabel: 'Mine' },
  { id: 'unassigned', label: 'Unassigned', shortLabel: 'Unassigned' },
  { id: 'participating', label: 'Participating', shortLabel: 'Participating' },
  { id: 'pending_ai', label: 'Pending AI', shortLabel: 'AI' },
  { id: 'all_open', label: 'All Open', shortLabel: 'All Open' },
  { id: 'snoozed', label: 'Snoozed', shortLabel: 'Snoozed' }
]

export function formatRelativeTime(isoDate: string): string {
  const diffMs = Date.now() - new Date(isoDate).getTime()
  if (Number.isNaN(diffMs) || diffMs < 0) return 'now'
  const secs = Math.floor(diffMs / 1000)
  if (secs < 60) return 'now'
  const mins = Math.floor(secs / 60)
  if (mins < 60) return `${mins}m`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d`
  return new Date(isoDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function formatMessageTimestamp(isoDate: string): string {
  const date = new Date(isoDate)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}

export function formatDurationSeconds(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds))
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${mins}:${secs.toString().padStart(2, '0')}`
}

export function getInitials(name: string | null | undefined): string {
  if (!name) return '?'
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return (parts[0] ?? '?').slice(0, 2).toUpperCase()
  return `${parts[0]?.[0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase()
}

export function formatChannelLabel(channel: string): string {
  const map: Record<string, string> = {
    web_widget: 'Web Widget',
    email: 'Email',
    whatsapp: 'WhatsApp',
    instagram: 'Instagram',
    facebook_messenger: 'Messenger',
    telegram: 'Telegram',
    twilio_sms: 'SMS',
    api_channel: 'API'
  }
  return map[channel] ?? channel
}
