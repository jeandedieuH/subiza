import { describe, expect, test } from 'bun:test'
import { normalizeChatwootPayload, normalizeIntercomPayload } from '../modules/importers/normalize'

describe('migration importers — normalization', () => {
  test('normalizes Intercom REST-shaped contacts, conversations and articles', () => {
    const result = normalizeIntercomPayload({
      contacts: {
        data: [
          {
            id: 'ic-1',
            name: 'Ada Lovelace',
            email: 'ada@example.com',
            custom_attributes: { plan: 'pro' }
          }
        ]
      },
      conversations: [
        {
          id: 'conv-1',
          state: 'closed',
          priority: 'high',
          title: 'Billing question',
          contacts: { data: [{ id: 'ic-1' }] },
          tags: { data: [{ name: 'billing' }] },
          created_at: 1_700_000_000,
          conversation_message: {
            id: 'msg-1',
            body: '<p>Hello, I need help</p>',
            author: { type: 'contact' },
            created_at: 1_700_000_000
          },
          conversation_parts: {
            data: [
              {
                id: 'msg-2',
                part_type: 'comment',
                body: '<p>Sure, happy to help</p>',
                author: { type: 'admin', name: 'Grace' },
                created_at: 1_700_000_100
              },
              {
                id: 'msg-3',
                part_type: 'note',
                body: 'Internal note',
                author: { type: 'admin' },
                created_at: 1_700_000_200
              }
            ]
          }
        }
      ],
      articles: [
        {
          id: 'art-1',
          title: 'Getting started',
          state: 'published',
          body: '<h1>Start here</h1><p>Welcome</p>',
          collection: { id: 'col-1', title: 'Guides', slug: 'guides' }
        }
      ]
    })

    expect(result.contacts).toHaveLength(1)
    expect(result.contacts[0]?.email).toBe('ada@example.com')
    expect(result.conversations).toHaveLength(1)
    const conversation = result.conversations[0]
    expect(conversation?.status).toBe('resolved')
    expect(conversation?.priority).toBe('high')
    expect(conversation?.tags).toEqual(['billing'])
    expect(conversation?.messages).toHaveLength(3)
    // HTML bodies are converted to plain markdown rather than stored raw.
    expect(conversation?.messages[0]?.body).toContain('Hello, I need help')
    expect(conversation?.messages[0]?.body).not.toContain('<p>')
    expect(conversation?.messages[1]?.authorType).toBe('agent')
    expect(conversation?.messages[2]?.visibility).toBe('internal')
    expect(result.kbArticles).toHaveLength(1)
    expect(result.kbArticles[0]?.status).toBe('published')
    expect(result.kbArticles[0]?.collectionSlug).toBe('guides')
  })

  test('sanitizes XSS payloads inside imported HTML bodies', () => {
    const result = normalizeIntercomPayload({
      conversations: [
        {
          id: 'conv-x',
          contacts: { data: [{ id: 'c1' }] },
          conversation_message: {
            id: 'm1',
            body: '<p>hi</p><script>alert(1)</script><img src=x onerror=alert(2)>',
            author: { type: 'contact' },
            created_at: 1_700_000_000
          }
        }
      ]
    })
    const body = result.conversations[0]?.messages[0]?.body ?? ''
    expect(body).not.toContain('script')
    expect(body).not.toContain('onerror')
    expect(body).toContain('hi')
  })

  test('normalizes Chatwoot export shapes including private notes', () => {
    const result = normalizeChatwootPayload({
      contacts: [{ id: 7, name: 'Bob', email: 'bob@example.com', phone_number: '+123' }],
      conversations: [
        {
          id: 42,
          status: 'resolved',
          contact: { id: 7 },
          labels: ['vip'],
          messages: [
            {
              id: 100,
              content: 'hello there',
              message_type: 0,
              created_at: 1_700_000_000,
              sender: { name: 'Bob' }
            },
            {
              id: 101,
              content: 'internal only',
              message_type: 1,
              private: true,
              created_at: 1_700_000_050
            }
          ]
        }
      ]
    })
    expect(result.contacts[0]?.phone).toBe('+123')
    const conversation = result.conversations[0]
    expect(conversation?.contactExternalId).toBe('7')
    expect(conversation?.status).toBe('resolved')
    expect(conversation?.tags).toEqual(['vip'])
    expect(conversation?.messages[0]?.authorType).toBe('contact')
    expect(conversation?.messages[1]?.visibility).toBe('internal')
  })

  test('skips malformed records instead of failing the entire import', () => {
    const result = normalizeIntercomPayload({
      conversations: [
        { id: 'no-contact' },
        null,
        {
          id: 'ok',
          contacts: { data: [{ id: 'c9' }] },
          conversation_message: { id: 'm', body: 'text', author: { type: 'contact' } }
        }
      ]
    })
    expect(result.conversations).toHaveLength(1)
    expect(result.conversations[0]?.externalId).toBe('ok')
  })
})
