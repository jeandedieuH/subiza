export interface ImportedContact {
  externalId: string
  name?: string | undefined
  email?: string | undefined
  phone?: string | undefined
  locale?: string | undefined
  timezone?: string | undefined
  attributes?: Record<string, unknown> | undefined
}

export interface ImportedMessage {
  externalId: string
  authorType: 'contact' | 'agent' | 'system'
  authorName?: string | undefined
  body: string
  visibility: 'public' | 'internal'
  createdAt: Date
}

export interface ImportedConversation {
  externalId: string
  contactExternalId: string
  subject?: string | undefined
  status: 'open' | 'snoozed' | 'resolved'
  priority: 'urgent' | 'high' | 'normal' | 'low'
  tags: string[]
  createdAt?: Date | undefined
  resolvedAt?: Date | undefined
  externalUrl?: string | undefined
  messages: ImportedMessage[]
}

export interface ImportedKbArticle {
  externalId: string
  collectionSlug: string
  collectionTitle: string
  slug: string
  title: string
  contentMarkdown: string
  status: 'draft' | 'published'
  locale: string
  sourceUrl?: string | undefined
}

export interface CanonicalMigrationPayload {
  contacts: ImportedContact[]
  conversations: ImportedConversation[]
  kbArticles: ImportedKbArticle[]
}
