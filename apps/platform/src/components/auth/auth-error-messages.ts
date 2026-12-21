import type { MessageDescriptor } from '@lingui/core'
import { msg } from '@lingui/core/macro'
import { classifyAuthErrorCode, type KnownAuthErrorCode } from './auth-redirect'

const AUTH_ERROR_MESSAGES: Record<KnownAuthErrorCode, MessageDescriptor> = {
  access_denied: msg`Sign-in was canceled or denied by your provider.`,
  signup_disabled: msg`Public sign-up is disabled on this instance. Ask an administrator for an invitation.`,
  FORBIDDEN: msg`Public sign-up is disabled on this instance. Ask an administrator for an invitation.`,
  email_not_verified: msg`Please verify your email address before signing in.`,
  invalid_token: msg`This verification or sign-in link is invalid or has already been used.`,
  INVALID_TOKEN: msg`This verification or sign-in link is invalid or has already been used.`,
  token_expired: msg`This link has expired. Request a new one to continue.`,
  EXPIRED_TOKEN: msg`This link has expired. Request a new one to continue.`,
  account_not_linked: msg`An account already exists with this email using a different sign-in method.`,
  unable_to_create_user: msg`Unable to create your account right now. Please try again or contact your administrator.`
}

const DEFAULT_AUTH_ERROR_MESSAGE = msg`Unable to complete sign-in. Please try again.`

/** Maps Better Auth callback error codes to localized copy for UI components. */
export function mapAuthErrorCodeToMessage(
  code: string,
  description?: string | null
): MessageDescriptor | string {
  const resolved = classifyAuthErrorCode(code, description)
  if (resolved.kind === 'known') return AUTH_ERROR_MESSAGES[resolved.code]
  if (resolved.kind === 'description') return resolved.message
  return DEFAULT_AUTH_ERROR_MESSAGE
}
