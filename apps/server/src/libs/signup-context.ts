import { AsyncLocalStorage } from 'node:async_hooks'

export interface TrustedSignupContext {
  reason: 'setup' | 'invitation'
  email: string
}

const signupStorage = new AsyncLocalStorage<TrustedSignupContext>()

/**
 * Marks a server-initiated Better Auth sign-up call (first-run setup or
 * invitation acceptance) as trusted for that exact email address.
 */
export function runWithTrustedSignup<T>(
  context: TrustedSignupContext,
  fn: () => Promise<T>
): Promise<T> {
  return signupStorage.run(
    { reason: context.reason, email: context.email.trim().toLowerCase() },
    fn
  )
}

export function getTrustedSignup(): TrustedSignupContext | undefined {
  return signupStorage.getStore()
}
