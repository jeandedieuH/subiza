import { relations } from 'drizzle-orm'
import { adminImpersonationSessions, platformAuditLogs, platformSettings } from './admin'
import { accounts, sessions, twoFactors, users } from './auth'
import { channelConnections, emailThreadRefs } from './channels'
import {
  companies,
  contactIdentities,
  contactNotes,
  contacts,
  customAttributeDefinitions,
  savedSegments
} from './contacts'
import { attachments, conversations, timelineEvents, workspaceSequences } from './conversations'
import { aiCreditLedger, customRoles, ssoProviders, workspaceSubscriptions } from './enterprise'
import {
  kbArticleFeedback,
  kbArticles,
  kbChunkEmbeddings,
  kbChunks,
  kbCollections,
  kbPortals,
  kbReindexJobs,
  kbSources
} from './knowledge'
import { auditLogs, teamMembers, teams, workspaceMembers, workspaces } from './tenancy'

export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(sessions),
  accounts: many(accounts),
  twoFactors: many(twoFactors),
  workspaceMemberships: many(workspaceMembers),
  teamMemberships: many(teamMembers)
}))

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, {
    fields: [sessions.userId],
    references: [users.id]
  })
}))

export const accountsRelations = relations(accounts, ({ one }) => ({
  user: one(users, {
    fields: [accounts.userId],
    references: [users.id]
  })
}))

export const twoFactorsRelations = relations(twoFactors, ({ one }) => ({
  user: one(users, {
    fields: [twoFactors.userId],
    references: [users.id]
  })
}))

export const workspacesRelations = relations(workspaces, ({ many }) => ({
  members: many(workspaceMembers),
  teams: many(teams),
  auditLogs: many(auditLogs)
}))

export const workspaceMembersRelations = relations(workspaceMembers, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [workspaceMembers.workspaceId],
    references: [workspaces.id]
  }),
  user: one(users, {
    fields: [workspaceMembers.userId],
    references: [users.id]
  }),
  customRole: one(customRoles, {
    fields: [workspaceMembers.customRoleId],
    references: [customRoles.id]
  })
}))

export const customRolesRelations = relations(customRoles, ({ one, many }) => ({
  workspace: one(workspaces, {
    fields: [customRoles.workspaceId],
    references: [workspaces.id]
  }),
  members: many(workspaceMembers)
}))

export const ssoProvidersRelations = relations(ssoProviders, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [ssoProviders.workspaceId],
    references: [workspaces.id]
  })
}))

export const workspaceSubscriptionsRelations = relations(workspaceSubscriptions, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [workspaceSubscriptions.workspaceId],
    references: [workspaces.id]
  })
}))

export const aiCreditLedgerRelations = relations(aiCreditLedger, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [aiCreditLedger.workspaceId],
    references: [workspaces.id]
  })
}))

export const teamsRelations = relations(teams, ({ one, many }) => ({
  workspace: one(workspaces, {
    fields: [teams.workspaceId],
    references: [workspaces.id]
  }),
  members: many(teamMembers)
}))

export const teamMembersRelations = relations(teamMembers, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [teamMembers.workspaceId],
    references: [workspaces.id]
  }),
  team: one(teams, {
    fields: [teamMembers.teamId],
    references: [teams.id]
  }),
  user: one(users, {
    fields: [teamMembers.userId],
    references: [users.id]
  })
}))

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [auditLogs.workspaceId],
    references: [workspaces.id]
  }),
  actor: one(users, {
    fields: [auditLogs.actorUserId],
    references: [users.id]
  })
}))

export const contactsRelations = relations(contacts, ({ one, many }) => ({
  workspace: one(workspaces, {
    fields: [contacts.workspaceId],
    references: [workspaces.id]
  }),
  company: one(companies, {
    fields: [contacts.companyId],
    references: [companies.id]
  }),
  identities: many(contactIdentities),
  conversations: many(conversations),
  notes: many(contactNotes)
}))

export const companiesRelations = relations(companies, ({ one, many }) => ({
  workspace: one(workspaces, {
    fields: [companies.workspaceId],
    references: [workspaces.id]
  }),
  contacts: many(contacts)
}))

export const contactNotesRelations = relations(contactNotes, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [contactNotes.workspaceId],
    references: [workspaces.id]
  }),
  contact: one(contacts, {
    fields: [contactNotes.contactId],
    references: [contacts.id]
  }),
  author: one(users, {
    fields: [contactNotes.authorUserId],
    references: [users.id]
  })
}))

export const customAttributeDefinitionsRelations = relations(
  customAttributeDefinitions,
  ({ one }) => ({
    workspace: one(workspaces, {
      fields: [customAttributeDefinitions.workspaceId],
      references: [workspaces.id]
    })
  })
)

export const savedSegmentsRelations = relations(savedSegments, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [savedSegments.workspaceId],
    references: [workspaces.id]
  }),
  createdBy: one(users, {
    fields: [savedSegments.createdByUserId],
    references: [users.id]
  })
}))

export const contactIdentitiesRelations = relations(contactIdentities, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [contactIdentities.workspaceId],
    references: [workspaces.id]
  }),
  contact: one(contacts, {
    fields: [contactIdentities.contactId],
    references: [contacts.id]
  })
}))

export const workspaceSequencesRelations = relations(workspaceSequences, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [workspaceSequences.workspaceId],
    references: [workspaces.id]
  })
}))

export const conversationsRelations = relations(conversations, ({ one, many }) => ({
  workspace: one(workspaces, {
    fields: [conversations.workspaceId],
    references: [workspaces.id]
  }),
  contact: one(contacts, {
    fields: [conversations.contactId],
    references: [contacts.id]
  }),
  assignee: one(users, {
    fields: [conversations.assigneeId],
    references: [users.id]
  }),
  team: one(teams, {
    fields: [conversations.teamId],
    references: [teams.id]
  }),
  events: many(timelineEvents),
  attachments: many(attachments),
  emailThreadRefs: many(emailThreadRefs)
}))

export const channelConnectionsRelations = relations(channelConnections, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [channelConnections.workspaceId],
    references: [workspaces.id]
  })
}))

export const emailThreadRefsRelations = relations(emailThreadRefs, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [emailThreadRefs.workspaceId],
    references: [workspaces.id]
  }),
  conversation: one(conversations, {
    fields: [emailThreadRefs.conversationId],
    references: [conversations.id]
  })
}))

export const timelineEventsRelations = relations(timelineEvents, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [timelineEvents.workspaceId],
    references: [workspaces.id]
  }),
  conversation: one(conversations, {
    fields: [timelineEvents.conversationId],
    references: [conversations.id]
  })
}))

export const attachmentsRelations = relations(attachments, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [attachments.workspaceId],
    references: [workspaces.id]
  }),
  conversation: one(conversations, {
    fields: [attachments.conversationId],
    references: [conversations.id]
  }),
  timelineEvent: one(timelineEvents, {
    fields: [attachments.timelineEventId],
    references: [timelineEvents.id]
  })
}))

export const kbSourcesRelations = relations(kbSources, ({ one, many }) => ({
  workspace: one(workspaces, {
    fields: [kbSources.workspaceId],
    references: [workspaces.id]
  }),
  articles: many(kbArticles)
}))

export const kbPortalsRelations = relations(kbPortals, ({ one, many }) => ({
  workspace: one(workspaces, {
    fields: [kbPortals.workspaceId],
    references: [workspaces.id]
  }),
  collections: many(kbCollections),
  articles: many(kbArticles)
}))

export const kbCollectionsRelations = relations(kbCollections, ({ one, many }) => ({
  workspace: one(workspaces, {
    fields: [kbCollections.workspaceId],
    references: [workspaces.id]
  }),
  portal: one(kbPortals, {
    fields: [kbCollections.portalId],
    references: [kbPortals.id]
  }),
  articles: many(kbArticles)
}))

export const kbArticlesRelations = relations(kbArticles, ({ one, many }) => ({
  workspace: one(workspaces, {
    fields: [kbArticles.workspaceId],
    references: [workspaces.id]
  }),
  portal: one(kbPortals, {
    fields: [kbArticles.portalId],
    references: [kbPortals.id]
  }),
  feedback: many(kbArticleFeedback),
  collection: one(kbCollections, {
    fields: [kbArticles.collectionId],
    references: [kbCollections.id]
  }),
  source: one(kbSources, {
    fields: [kbArticles.sourceId],
    references: [kbSources.id]
  }),
  chunks: many(kbChunks)
}))

export const kbArticleFeedbackRelations = relations(kbArticleFeedback, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [kbArticleFeedback.workspaceId],
    references: [workspaces.id]
  }),
  article: one(kbArticles, {
    fields: [kbArticleFeedback.articleId],
    references: [kbArticles.id]
  })
}))

export const kbChunksRelations = relations(kbChunks, ({ one, many }) => ({
  workspace: one(workspaces, {
    fields: [kbChunks.workspaceId],
    references: [workspaces.id]
  }),
  article: one(kbArticles, {
    fields: [kbChunks.articleId],
    references: [kbArticles.id]
  }),
  embeddings: many(kbChunkEmbeddings)
}))

export const kbChunkEmbeddingsRelations = relations(kbChunkEmbeddings, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [kbChunkEmbeddings.workspaceId],
    references: [workspaces.id]
  }),
  chunk: one(kbChunks, {
    fields: [kbChunkEmbeddings.chunkId],
    references: [kbChunks.id]
  })
}))

export const kbReindexJobsRelations = relations(kbReindexJobs, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [kbReindexJobs.workspaceId],
    references: [workspaces.id]
  })
}))

export const platformSettingsRelations = relations(platformSettings, ({ one }) => ({
  updatedBy: one(users, {
    fields: [platformSettings.updatedByUserId],
    references: [users.id]
  })
}))

export const platformAuditLogsRelations = relations(platformAuditLogs, ({ one }) => ({
  actor: one(users, {
    fields: [platformAuditLogs.actorUserId],
    references: [users.id]
  })
}))

export const adminImpersonationSessionsRelations = relations(
  adminImpersonationSessions,
  ({ one }) => ({
    adminUser: one(users, {
      fields: [adminImpersonationSessions.adminUserId],
      references: [users.id]
    }),
    workspace: one(workspaces, {
      fields: [adminImpersonationSessions.workspaceId],
      references: [workspaces.id]
    })
  })
)
