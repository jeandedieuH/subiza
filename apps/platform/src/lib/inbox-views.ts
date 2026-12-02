import { INBOX_VIEW_VALUES, type InboxView } from '@subiza/shared'

export const DEFAULT_INBOX_VIEW: InboxView = 'all_open'

export function isInboxView(value: string): value is InboxView {
  return (INBOX_VIEW_VALUES as readonly string[]).includes(value)
}
