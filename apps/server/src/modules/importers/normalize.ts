import { htmlToPlainMarkdown, sanitizeEmailHtml } from '@subiza/channels'
import type {
  CanonicalMigrationPayload,
  ImportedContact,
  ImportedConversation,
  ImportedKbArticle,
  ImportedMessage
} from './types'

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function nestedList(input: unknown, keys: string[]): unknown[] {
  if (Array.isArray(input)) return input
  const obj = record(input)
  for (const key of keys) {
    const candidate = obj[key]
    if (Array.isArray(candidate)) return candidate
    const nested = record(candidate)
    if (Array.isArray(nested.data)) return nested.data
    if (Array.isArray(nested.items)) return nested.items
  }
  if (Array.isArray(obj.data)) return obj.data
  if (Array.isArray(obj.items)) return obj.items
  return []
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function numDate(value: unknown): Date | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value > 10_000_000_000 ? value : value * 1000)
  }
  if (typeof value === 'string') {
    const parsed = new Date(value)
    if (!Number.isNaN(parsed.getTime())) return parsed
  }
  return undefined
}

/** Provider IDs may be numeric (Chatwoot) or strings (Intercom) — coerce both. */
function strId(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return str(value)
}

function idOf(value: unknown, fallback: string): string {
  const obj = record(value)
  return strId(obj.id) ?? strId(obj.external_id) ?? strId(obj.conversation_id) ?? fallback
}

function markdownFromBody(value: unknown): string {
  const raw = str(value) ?? ''
  if (!raw) return ''
  return raw.includes('<') ? htmlToPlainMarkdown(sanitizeEmailHtml(raw)) : raw
}

function emptyPayload(): CanonicalMigrationPayload {
  return { contacts: [], conversations: [], kbArticles: [] }
}

function normalizeTags(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === 'string' ? item : str(record(item).name)))
      .filter((item): item is string => Boolean(item))
  }
  const obj = record(value)
  return list(obj.data)
    .map((item) => str(record(item).name))
    .filter((item): item is string => Boolean(item))
}

function normalizeStatus(value: unknown): ImportedConversation['status'] {
  const status = (str(value) ?? 'open').toLowerCase()
  if (['closed', 'resolved', 'done'].includes(status)) return 'resolved'
  if (['snoozed', 'pending'].includes(status)) return status === 'pending' ? 'open' : 'snoozed'
  return 'open'
}

function normalizePriority(value: unknown): ImportedConversation['priority'] {
  const priority = (str(value) ?? 'normal').toLowerCase()
  return ['urgent', 'high', 'low'].includes(priority)
    ? (priority as ImportedConversation['priority'])
    : 'normal'
}

function authorType(value: unknown): ImportedMessage['authorType'] {
  const type = (str(value) ?? '').toLowerCase()
  if (['admin', 'agent', 'teammate', 'user'].includes(type)) return 'agent'
  if (['bot', 'system', 'automation'].includes(type)) return 'system'
  return 'contact'
}

function intercomContact(item: unknown, index: number): ImportedContact | null {
  const obj = record(item)
  const externalId = idOf(obj, `contact-${index}`)
  if (!externalId) return null
  return {
    externalId,
    name: str(obj.name),
    email: str(obj.email),
    phone: str(obj.phone),
    locale: str(obj.locale),
    timezone: str(obj.timezone),
    attributes: {
      ...(record(obj.custom_attributes) as Record<string, unknown>),
      intercomType: str(obj.type) ?? 'contact'
    }
  }
}

function intercomMessage(raw: unknown, fallbackId: string): ImportedMessage | null {
  const obj = record(raw)
  const author = record(obj.author)
  const body = markdownFromBody(obj.body ?? obj.text ?? obj.message)
  if (!body) return null
  return {
    externalId: idOf(obj, fallbackId),
    authorType: authorType(author.type ?? obj.author_type),
    authorName: str(author.name) ?? str(obj.author_name),
    body,
    visibility: (str(obj.part_type) ?? str(obj.type)) === 'note' ? 'internal' : 'public',
    createdAt: numDate(obj.created_at ?? obj.createdAt) ?? new Date()
  }
}

/** Normalizes common Intercom export and REST API shapes into Subiza's canonical import model. */
export function normalizeIntercomPayload(payload: unknown): CanonicalMigrationPayload {
  const result = emptyPayload()
  const root = record(payload)
  const contactsInput = nestedList(root.contacts ?? root.users ?? payload, [
    'contacts',
    'users',
    'data'
  ])
  result.contacts = contactsInput
    .map(intercomContact)
    .filter((item): item is ImportedContact => Boolean(item))

  const conversationsInput = nestedList(root.conversations ?? payload, ['conversations'])
  result.conversations = conversationsInput
    .map((item, index): ImportedConversation | null => {
      const obj = record(item)
      const contactId =
        strId(record(obj.contact).id) ??
        strId(record(list(record(obj.contacts).data)[0]).id) ??
        strId(obj.contact_id) ??
        strId(obj.user_id)
      if (!contactId) return null
      const first = obj.conversation_message ? [obj.conversation_message] : []
      const parts = nestedList(obj.conversation_parts ?? obj.parts ?? obj.messages, ['data'])
      const messages = [...first, ...parts]
        .map((message, messageIndex) =>
          intercomMessage(message, `${idOf(obj, `conversation-${index}`)}-${messageIndex}`)
        )
        .filter((message): message is ImportedMessage => Boolean(message))
      return {
        externalId: idOf(obj, `conversation-${index}`),
        contactExternalId: contactId,
        subject: str(obj.title) ?? str(obj.subject),
        status: normalizeStatus(obj.state ?? obj.status),
        priority: normalizePriority(obj.priority),
        tags: normalizeTags(obj.tags),
        createdAt: numDate(obj.created_at ?? obj.createdAt),
        resolvedAt: numDate(obj.closed_at ?? obj.resolved_at),
        externalUrl: str(obj.url) ?? str(obj.conversation_url),
        messages
      } satisfies ImportedConversation
    })
    .filter((item): item is ImportedConversation => Boolean(item))

  const articlesInput = nestedList(root.articles ?? root.kb_articles ?? payload, [
    'articles',
    'kb_articles'
  ])
  result.kbArticles = articlesInput
    .map((item, index) => normalizeArticle(item, index, 'intercom'))
    .filter((item): item is ImportedKbArticle => Boolean(item))
  return result
}

function normalizeArticle(
  item: unknown,
  index: number,
  provider: 'intercom' | 'chatwoot'
): ImportedKbArticle | null {
  const obj = record(item)
  const title = str(obj.title) ?? str(obj.name)
  const body = markdownFromBody(obj.body ?? obj.content ?? obj.content_markdown ?? obj.description)
  if (!title || !body) return null
  const collection = record(obj.collection ?? obj.portal)
  const collectionTitle = str(collection.title) ?? str(collection.name) ?? 'Imported Help Center'
  const slugSource = str(obj.slug) ?? title
  return {
    externalId: idOf(obj, `${provider}-article-${index}`),
    collectionSlug:
      str(collection.slug) ??
      collectionTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, ''),
    collectionTitle,
    slug: slugSource
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, ''),
    title,
    contentMarkdown: body,
    status: ['published', 'live', 'public'].includes(
      (str(obj.state) ?? str(obj.status) ?? '').toLowerCase()
    )
      ? 'published'
      : 'draft',
    locale: str(obj.locale) ?? 'en',
    sourceUrl: str(obj.url) ?? str(obj.public_url)
  }
}

/** Normalizes common Chatwoot export and REST API shapes into Subiza's canonical import model. */
export function normalizeChatwootPayload(payload: unknown): CanonicalMigrationPayload {
  const result = emptyPayload()
  const root = record(payload)
  const contactsInput = nestedList(root.contacts ?? payload, ['contacts'])
  result.contacts = contactsInput
    .map((item, index) => {
      const obj = record(item)
      return {
        externalId: idOf(obj, `contact-${index}`),
        name: str(obj.name),
        email: str(obj.email),
        phone: str(obj.phone_number) ?? str(obj.phone),
        locale: str(obj.locale),
        timezone: str(obj.timezone),
        attributes: { ...(record(obj.custom_attributes) as Record<string, unknown>) }
      } satisfies ImportedContact
    })
    .filter((item) => Boolean(item.externalId))

  const conversationsInput = nestedList(root.conversations ?? payload, ['conversations'])
  result.conversations = conversationsInput
    .map((item, index): ImportedConversation | null => {
      const obj = record(item)
      const contact = record(obj.contact ?? obj.contact_inbox ?? record(obj.meta).sender)
      const contactId = strId(contact.id) ?? strId(obj.contact_id)
      if (!contactId) return null
      const messagesInput = nestedList(obj.messages, ['messages'])
      const messages = messagesInput
        .map((message, messageIndex): ImportedMessage | null => {
          const msg = record(message)
          const body = markdownFromBody(msg.content ?? msg.body ?? msg.message)
          if (!body) return null
          const messageType = msg.message_type
          const isPrivate = msg.private === true || str(msg.content_type) === 'note'
          return {
            externalId: idOf(msg, `${idOf(obj, `conversation-${index}`)}-${messageIndex}`),
            authorType:
              messageType === 0 || str(messageType) === 'incoming'
                ? 'contact'
                : messageType === 2 || str(messageType) === 'activity'
                  ? 'system'
                  : 'agent',
            authorName: str(record(msg.sender).name) ?? str(msg.sender_name),
            body,
            visibility: isPrivate ? 'internal' : 'public',
            createdAt: numDate(msg.created_at ?? msg.createdAt) ?? new Date()
          } satisfies ImportedMessage
        })
        .filter((message): message is ImportedMessage => Boolean(message))
      return {
        externalId: idOf(obj, `conversation-${index}`),
        contactExternalId: contactId,
        subject: str(obj.subject) ?? str(record(obj.meta).subject),
        status: normalizeStatus(obj.status),
        priority: normalizePriority(obj.priority),
        tags: normalizeTags(obj.labels ?? obj.tags),
        createdAt: numDate(obj.created_at ?? obj.createdAt),
        resolvedAt: numDate(obj.resolved_at),
        externalUrl: str(obj.url),
        messages
      } satisfies ImportedConversation
    })
    .filter((item): item is ImportedConversation => Boolean(item))

  const articlesInput = nestedList(root.articles ?? root.kb_articles ?? payload, [
    'articles',
    'kb_articles'
  ])
  result.kbArticles = articlesInput
    .map((item, index) => normalizeArticle(item, index, 'chatwoot'))
    .filter((item): item is ImportedKbArticle => Boolean(item))
  return result
}
