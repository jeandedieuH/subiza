import { sendSystemSmtpEmail } from '@subiza/channels'
import type { AppEnv } from '@subiza/env/server'
import type { AppLogger } from './logger'

export interface SendSystemEmailInput {
  env: Pick<
    AppEnv,
    | 'NODE_ENV'
    | 'SMTP_HOST'
    | 'SMTP_PORT'
    | 'SMTP_SECURE'
    | 'SMTP_USER'
    | 'SMTP_PASSWORD'
    | 'MAIL_FROM'
  >
  logger: AppLogger
  to: string
  subject: string
  html: string
  text: string
  /** Structured context logged in non-production when SMTP is unconfigured. */
  devLogContext: Record<string, unknown>
}

/**
 * Sends a transactional system email (magic link, verification, invitation) via SMTP,
 * or logs the payload in development/test when SMTP credentials are omitted.
 */
export async function sendSystemEmail({
  env,
  logger,
  to,
  subject,
  html,
  text,
  devLogContext
}: SendSystemEmailInput): Promise<void> {
  if (!env.SMTP_HOST || !env.MAIL_FROM) {
    if (env.NODE_ENV !== 'production') {
      logger.info(devLogContext, `${subject} (configure SMTP_HOST & MAIL_FROM to send)`)
    }
    return
  }

  await sendSystemSmtpEmail({
    smtpHost: env.SMTP_HOST,
    smtpPort: env.SMTP_PORT,
    smtpSecure: env.SMTP_SECURE,
    smtpUser: env.SMTP_USER,
    smtpPass: env.SMTP_PASSWORD,
    from: env.MAIL_FROM,
    to,
    subject,
    html,
    text
  })
}
