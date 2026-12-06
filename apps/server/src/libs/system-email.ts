/// <reference path="../types/emailit-node.d.ts" />
import { Emailit } from '@emailit/node'
import { sendSystemResendEmail, sendSystemSmtpEmail } from '@subiza/channels'
import type { AppEnv } from '@subiza/env/server'
import type { AppLogger } from './logger'

export interface SendSystemEmailInput {
  env: Pick<
    AppEnv,
    | 'NODE_ENV'
    | 'SUBIZA_DEPLOYMENT_MODE'
    | 'MAIL_DRIVER'
    | 'EMAILIT_API_KEY'
    | 'RESEND_API_KEY'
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
  replyTo?: string | undefined
  /** Structured context logged in non-production when mail credentials are omitted. */
  devLogContext: Record<string, unknown>
  /** Optional fetch override for testing HTTP email providers. */
  fetchImpl?: typeof fetch | undefined
  /** Optional SMTP sender override for unit testing. */
  smtpSender?: typeof sendSystemSmtpEmail | undefined
}

function logMissingConfig({
  env,
  logger,
  subject,
  devLogContext,
  requiredVars
}: {
  env: Pick<AppEnv, 'NODE_ENV'>
  logger: AppLogger
  subject: string
  devLogContext: Record<string, unknown>
  requiredVars: string
}): void {
  if (env.NODE_ENV !== 'production') {
    logger.info(devLogContext, `${subject} (configure ${requiredVars} to send)`)
    return
  }
  // Never log recipient email PII or devLogContext (magic links / invite tokens) in production.
  logger.warn({ requiredVars }, `System email skipped: configure ${requiredVars}`)
}

/**
 * Sends a transactional system email (magic link, verification, invitation):
 * - `cloud` deployment mode always uses Emailit (`EMAILIT_API_KEY`).
 * - `self-hosted` deployment mode routes via `MAIL_DRIVER` (`smtp` default, or `resend`).
 * Logs the payload in non-production when the selected provider's credentials are omitted.
 */
export async function sendSystemEmail({
  env,
  logger,
  to,
  subject,
  html,
  text,
  replyTo,
  devLogContext,
  fetchImpl,
  smtpSender
}: SendSystemEmailInput): Promise<void> {
  if (env.SUBIZA_DEPLOYMENT_MODE === 'cloud') {
    if (!env.EMAILIT_API_KEY || !env.MAIL_FROM) {
      logMissingConfig({
        env,
        logger,
        subject,
        devLogContext,
        requiredVars: 'EMAILIT_API_KEY & MAIL_FROM'
      })
      return
    }

    const client = new Emailit({
      apiKey: env.EMAILIT_API_KEY,
      ...(fetchImpl ? { fetch: fetchImpl } : {})
    })
    await client.emails.send({
      from: env.MAIL_FROM,
      to: [to],
      subject,
      html,
      text,
      ...(replyTo ? { replyTo } : {})
    })
    return
  }

  if (env.MAIL_DRIVER === 'resend') {
    if (!env.RESEND_API_KEY || !env.MAIL_FROM) {
      logMissingConfig({
        env,
        logger,
        subject,
        devLogContext,
        requiredVars: 'RESEND_API_KEY & MAIL_FROM'
      })
      return
    }

    await sendSystemResendEmail({
      apiKey: env.RESEND_API_KEY,
      from: env.MAIL_FROM,
      to,
      subject,
      html,
      text,
      replyTo,
      fetchImpl
    })
    return
  }

  if (!env.SMTP_HOST || !env.MAIL_FROM) {
    logMissingConfig({
      env,
      logger,
      subject,
      devLogContext,
      requiredVars: 'SMTP_HOST & MAIL_FROM'
    })
    return
  }

  const sendSmtp = smtpSender ?? sendSystemSmtpEmail
  await sendSmtp({
    smtpHost: env.SMTP_HOST,
    smtpPort: env.SMTP_PORT,
    smtpSecure: env.SMTP_SECURE,
    smtpUser: env.SMTP_USER,
    smtpPass: env.SMTP_PASSWORD,
    from: env.MAIL_FROM,
    to,
    subject,
    html,
    text,
    replyTo
  })
}
