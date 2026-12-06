import { decryptSecret, encryptSecret, type KeyRingConfig } from '@subiza/auth'
import {
  type EmailConnectionConfig,
  type EmailImapSmtpConnectionConfig,
  type EmailOAuthConnectionConfig,
  refreshEmailOAuthAccessToken,
  shouldRefreshOAuthToken
} from '@subiza/channels'
import { and, channelConnections, type DbClients, eq, withWorkspace } from '@subiza/db'

export type StoredEmailConnectionConfig = EmailConnectionConfig | EmailOAuthConnectionConfig

export function decryptEmailConnectionConfig({
  row,
  keyConfig
}: {
  row: typeof channelConnections.$inferSelect
  keyConfig: KeyRingConfig
}): StoredEmailConnectionConfig {
  return JSON.parse(
    decryptSecret({ ciphertext: row.configEncrypted, workspaceId: row.workspaceId, keyConfig })
  ) as StoredEmailConnectionConfig
}

export function isEmailOAuthConfig(
  config: StoredEmailConnectionConfig
): config is EmailOAuthConnectionConfig {
  return config.provider === 'email_oauth_gmail' || config.provider === 'email_oauth_microsoft'
}

/** Converts an OAuth mailbox into the existing IMAP/SMTP adapter shape using XOAUTH2 tokens. */
export function materializeOAuthEmailConfig({
  config,
  accessToken
}: {
  config: EmailOAuthConnectionConfig
  accessToken: string
}): EmailImapSmtpConnectionConfig {
  const gmail = config.provider === 'email_oauth_gmail'
  return {
    provider: 'email_imap_smtp',
    fromEmail: config.emailAddress,
    fromName: config.fromName ?? config.emailAddress,
    replyDomain: config.replyDomain,
    smtpHost: gmail ? 'smtp.gmail.com' : 'smtp.office365.com',
    smtpPort: gmail ? 465 : 587,
    smtpSecure: gmail,
    smtpUser: config.emailAddress,
    smtpPass: '',
    smtpAccessToken: accessToken,
    imapHost: gmail ? 'imap.gmail.com' : 'outlook.office365.com',
    imapPort: 993,
    imapSecure: true,
    imapUser: config.emailAddress,
    imapPass: '',
    imapAccessToken: accessToken,
    imapMailbox: 'INBOX',
    pollIntervalSeconds: 30
  }
}

/**
 * Returns a send/poll-ready config, rotating OAuth tokens under a row lock when needed.
 * The row lock makes concurrent workers serialize the refresh and persist the newest refresh token.
 */
export async function resolveUsableEmailConnectionConfig({
  dbClients,
  keyConfig,
  row,
  refreshTokenImpl = refreshEmailOAuthAccessToken
}: {
  dbClients: DbClients
  keyConfig: KeyRingConfig
  row: typeof channelConnections.$inferSelect
  refreshTokenImpl?: typeof refreshEmailOAuthAccessToken
}): Promise<EmailConnectionConfig> {
  const initial = decryptEmailConnectionConfig({ row, keyConfig })
  if (!isEmailOAuthConfig(initial)) return initial

  let config = initial
  if (shouldRefreshOAuthToken({ expiresAt: config.accessTokenExpiresAt })) {
    config = await withWorkspace(
      { db: dbClients.appDb, workspaceId: row.workspaceId },
      async (tx) => {
        const [locked] = await tx
          .select()
          .from(channelConnections)
          .where(
            and(
              eq(channelConnections.workspaceId, row.workspaceId),
              eq(channelConnections.id, row.id)
            )
          )
          .limit(1)
          .for('update')
        if (!locked) throw new Error('Email OAuth connection no longer exists')
        const latest = decryptEmailConnectionConfig({ row: locked, keyConfig })
        if (!isEmailOAuthConfig(latest))
          throw new Error('Stored connection is no longer an OAuth email config')
        if (!shouldRefreshOAuthToken({ expiresAt: latest.accessTokenExpiresAt })) return latest
        const token = await refreshTokenImpl({
          provider: latest.provider,
          clientId: latest.clientId,
          clientSecret: latest.clientSecret,
          tenantId: latest.tenantId,
          refreshToken: latest.refreshToken
        })
        const next: EmailOAuthConnectionConfig = {
          ...latest,
          accessToken: token.accessToken,
          refreshToken: token.refreshToken ?? latest.refreshToken,
          accessTokenExpiresAt: token.expiresAt.toISOString(),
          scopes: token.scope ? token.scope.split(' ') : latest.scopes
        }
        await tx
          .update(channelConnections)
          .set({
            configEncrypted: encryptSecret({
              plaintext: JSON.stringify(next),
              workspaceId: row.workspaceId,
              keyConfig
            }),
            metadataJson: { ...locked.metadataJson, lastError: null },
            updatedAt: new Date()
          })
          .where(eq(channelConnections.id, row.id))
        return next
      }
    )
  }

  if (!config.accessToken) throw new Error('Email OAuth connection has no access token')
  return materializeOAuthEmailConfig({ config, accessToken: config.accessToken })
}
