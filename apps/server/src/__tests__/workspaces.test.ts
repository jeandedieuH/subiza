import { describe, expect, test } from 'bun:test'
import {
  prechatWorkspaceConfigSchema,
  updateWorkspaceSchema,
  widgetInitInputSchema,
  widgetInitResponseSchema
} from '@subiza/shared'
import { validateMemberRemoval, validateMemberRoleChange } from '../modules/workspaces/service'

describe('workspace settings schemas & membership guards', () => {
  test('updateWorkspaceSchema validates and normalizes branding & localization settings', () => {
    const parsed = updateWorkspaceSchema.safeParse({
      name: 'Acme Support',
      slug: 'acme-support',
      settings: {
        brandColor: '#da9',
        defaultLocale: 'en-US',
        timezone: 'America/New_York'
      }
    })

    expect(parsed.success).toBe(true)
    if (parsed.success) {
      expect(parsed.data.settings?.brandColor).toBe('#DDAA99')
      expect(parsed.data.settings?.defaultLocale).toBe('en-US')
      expect(parsed.data.settings?.timezone).toBe('America/New_York')
    }

    const badColor = updateWorkspaceSchema.safeParse({
      settings: { brandColor: 'not-a-color' }
    })
    expect(badColor.success).toBe(false)

    const reservedSlug = updateWorkspaceSchema.safeParse({
      slug: 'admin'
    })
    expect(reservedSlug.success).toBe(false)

    const badLocale = updateWorkspaceSchema.safeParse({
      settings: { defaultLocale: 'invalid locale!' }
    })
    expect(badLocale.success).toBe(false)

    const validVisibility = updateWorkspaceSchema.safeParse({
      settings: {
        widgetVisibility: {
          mode: 'exclude',
          patterns: ['/checkout', '/app/embed/*']
        }
      }
    })
    expect(validVisibility.success).toBe(true)

    const invalidVisibilityMode = updateWorkspaceSchema.safeParse({
      settings: {
        widgetVisibility: {
          mode: 'invalid',
          patterns: ['/checkout']
        }
      }
    })
    expect(invalidVisibilityMode.success).toBe(false)

    const emptyVisibilityRule = updateWorkspaceSchema.safeParse({
      settings: {
        widgetVisibility: {
          mode: 'exclude',
          patterns: ['   ']
        }
      }
    })
    expect(emptyVisibilityRule.success).toBe(false)
  })

  test('validateMemberRoleChange enforces owner hierarchy and last-owner protection', () => {
    expect(
      validateMemberRoleChange({
        actorRole: 'owner',
        actorUserId: 'u1',
        targetRole: 'agent',
        targetUserId: 'u2',
        nextRole: 'admin',
        ownerCount: 1
      })
    ).toEqual({ ok: true })

    // Admin cannot promote someone to owner or modify an owner
    expect(
      validateMemberRoleChange({
        actorRole: 'admin',
        actorUserId: 'u1',
        targetRole: 'agent',
        targetUserId: 'u2',
        nextRole: 'owner',
        ownerCount: 1
      })
    ).toEqual({
      ok: false,
      statusCode: 403,
      error: 'Only workspace owners can assign the owner role'
    })

    expect(
      validateMemberRoleChange({
        actorRole: 'admin',
        actorUserId: 'u1',
        targetRole: 'owner',
        targetUserId: 'u2',
        nextRole: 'admin',
        ownerCount: 2
      })
    ).toEqual({
      ok: false,
      statusCode: 403,
      error: 'Only workspace owners can change an owner role'
    })

    // Cannot demote the last owner
    expect(
      validateMemberRoleChange({
        actorRole: 'owner',
        actorUserId: 'u1',
        targetRole: 'owner',
        targetUserId: 'u1',
        nextRole: 'admin',
        ownerCount: 1
      })
    ).toEqual({
      ok: false,
      statusCode: 409,
      error: 'Workspace must have at least one owner'
    })

    // Can demote an owner when another owner exists
    expect(
      validateMemberRoleChange({
        actorRole: 'owner',
        actorUserId: 'u1',
        targetRole: 'owner',
        targetUserId: 'u2',
        nextRole: 'admin',
        ownerCount: 2
      })
    ).toEqual({ ok: true })
  })

  test('validateMemberRemoval enforces permissions and last-owner protection', () => {
    expect(
      validateMemberRemoval({
        actorRole: 'admin',
        actorUserId: 'u1',
        targetRole: 'agent',
        targetUserId: 'u2',
        ownerCount: 1
      })
    ).toEqual({ ok: true })

    // Admin cannot remove an owner
    expect(
      validateMemberRemoval({
        actorRole: 'admin',
        actorUserId: 'u1',
        targetRole: 'owner',
        targetUserId: 'u2',
        ownerCount: 2
      })
    ).toEqual({
      ok: false,
      statusCode: 403,
      error: 'Only workspace owners can remove another owner'
    })

    // Last owner cannot leave
    expect(
      validateMemberRemoval({
        actorRole: 'owner',
        actorUserId: 'u1',
        targetRole: 'owner',
        targetUserId: 'u1',
        ownerCount: 1
      })
    ).toEqual({
      ok: false,
      statusCode: 409,
      error: 'Workspace must have at least one owner'
    })

    // Non-owner or non-last-owner can leave
    expect(
      validateMemberRemoval({
        actorRole: 'agent',
        actorUserId: 'u2',
        targetRole: 'agent',
        targetUserId: 'u2',
        ownerCount: 1
      })
    ).toEqual({ ok: true })

    expect(
      validateMemberRemoval({
        actorRole: 'owner',
        actorUserId: 'u1',
        targetRole: 'owner',
        targetUserId: 'u1',
        ownerCount: 2
      })
    ).toEqual({ ok: true })
  })

  test('prechatWorkspaceConfigSchema validates display modes, fields, select options, and key uniqueness', () => {
    const valid = prechatWorkspaceConfigSchema.safeParse({
      enabled: true,
      displayMode: 'offline',
      collectName: true,
      requireName: true,
      collectEmail: true,
      followUpEmail: true,
      title: 'Before we start',
      introMarkdown: 'Tell us how we can help.',
      offlineTitle: "We're offline",
      offlineIntro: 'Leave your email for a reply.',
      submitLabel: 'Continue',
      privacyNotice: 'We respect your privacy.',
      privacyUrl: 'https://subiza.xyz/privacy',
      fields: [
        {
          key: 'company_name',
          label: 'Company',
          type: 'text',
          required: true,
          placeholder: 'Acme Corp'
        },
        {
          key: 'topic',
          label: 'Topic',
          type: 'select',
          options: ['Billing', 'Support']
        }
      ]
    })
    expect(valid.success).toBe(true)

    const emptySelect = prechatWorkspaceConfigSchema.safeParse({
      enabled: true,
      fields: [{ key: 'topic', label: 'Topic', type: 'select', options: [] }]
    })
    expect(emptySelect.success).toBe(false)

    const duplicateKeys = prechatWorkspaceConfigSchema.safeParse({
      enabled: true,
      fields: [
        { key: 'plan', label: 'Plan', type: 'text' },
        { key: 'Plan', label: 'Plan 2', type: 'text' }
      ]
    })
    expect(duplicateKeys.success).toBe(false)

    const badKey = prechatWorkspaceConfigSchema.safeParse({
      enabled: true,
      fields: [{ key: '123-bad', label: 'Bad', type: 'text' }]
    })
    expect(badKey.success).toBe(false)
  })

  test('widgetInit schemas support phone input and hydrated contact info', () => {
    const initIn = widgetInitInputSchema.safeParse({
      workspaceId: 'ws_1',
      name: 'Jane Doe',
      email: 'jane@example.com',
      phone: '+1 555 0100'
    })
    expect(initIn.success).toBe(true)

    const initOut = widgetInitResponseSchema.safeParse({
      sessionToken: 'tok',
      anonymousToken: 'anon',
      contactId: 'cnt_1',
      merged: false,
      conversationId: null,
      lastSeq: 0,
      contact: {
        name: 'Jane Doe',
        email: 'jane@example.com',
        phone: '+1 555 0100'
      },
      branding: {
        workspaceName: 'Acme',
        brandColor: '#D6A829',
        defaultLocale: 'en'
      },
      messages: []
    })
    expect(initOut.success).toBe(true)
  })
})
