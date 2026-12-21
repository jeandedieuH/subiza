import { EMAIL_TOKENS } from '@subiza/shared/design-tokens'
import {
  Body,
  Button,
  Container,
  Head,
  Hr,
  Html,
  Preview,
  Section,
  Tailwind,
  Text
} from 'react-email'
import { emailTailwindConfig } from './tailwind-config'

export interface ResetPasswordEmailProps {
  url: string
  recipientName: string
  recipientEmail: string
  appName?: string | undefined
}

/**
 * React Email template for Better Auth password-reset links.
 * Token colors are inline because email clients have inconsistent CSS support.
 */
export function ResetPasswordEmail({
  url,
  recipientName,
  recipientEmail,
  appName = 'Subiza'
}: ResetPasswordEmailProps) {
  return (
    <Html lang="en">
      <Head />
      <Preview>Reset your {appName} password</Preview>
      <Tailwind config={emailTailwindConfig}>
        <Body className="mx-auto my-0" style={styles.body}>
          <Container
            className="mx-auto my-8 max-w-md rounded-xl border px-6 py-7"
            style={styles.container}
          >
            <Section>
              <Text
                className="m-0 text-xs font-semibold uppercase tracking-wider"
                style={styles.brandText}
              >
                {appName}
              </Text>
              <Text className="mt-2 mb-2 text-lg font-semibold" style={styles.title}>
                Reset your password
              </Text>
              <Text className="mt-0 mb-5 text-sm leading-6" style={styles.bodyText}>
                Hi {recipientName}, we received a request to reset the password for{' '}
                <strong className="font-medium" style={styles.title}>
                  {recipientEmail}
                </strong>
                . Click the button below to choose a new password.
              </Text>
              <Button
                href={url}
                className="inline-block rounded-md px-5 py-2.5 text-sm font-medium no-underline"
                style={styles.button}
              >
                Reset Password
              </Button>
            </Section>

            <Hr className="my-5" style={styles.rule} />

            <Section>
              <Text className="m-0 text-xs" style={styles.faintText}>
                If you did not request a password reset, you can safely ignore this email. Your
                current password will stay unchanged.
              </Text>
            </Section>
          </Container>
        </Body>
      </Tailwind>
    </Html>
  )
}

const styles = {
  body: {
    backgroundColor: EMAIL_TOKENS.background,
    color: EMAIL_TOKENS.text,
    fontFamily: EMAIL_TOKENS.fontSans
  },
  container: {
    backgroundColor: EMAIL_TOKENS.surface,
    borderColor: EMAIL_TOKENS.border
  },
  brandText: { color: EMAIL_TOKENS.brandText },
  title: { color: EMAIL_TOKENS.text },
  bodyText: { color: EMAIL_TOKENS.mutedText },
  button: {
    backgroundColor: EMAIL_TOKENS.brand,
    color: EMAIL_TOKENS.brandForeground
  },
  rule: { borderColor: EMAIL_TOKENS.border },
  faintText: { color: EMAIL_TOKENS.faintText }
} as const

ResetPasswordEmail.PreviewProps = {
  url: 'https://app.subiza.xyz/reset-password?token=demo-token',
  recipientName: 'Ada Lovelace',
  recipientEmail: 'ada@acme.dev',
  appName: 'Subiza'
} satisfies ResetPasswordEmailProps

export default ResetPasswordEmail
