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

export interface VerifyEmailProps {
  url: string
  recipientName: string
  recipientEmail: string
  appName?: string | undefined
}

/**
 * React Email template for Better Auth email-verification links in cloud mode.
 * Token colors are inline because email clients have inconsistent CSS support.
 */
export function VerifyEmail({
  url,
  recipientName,
  recipientEmail,
  appName = 'Subiza'
}: VerifyEmailProps) {
  return (
    <Html lang="en">
      <Head />
      <Preview>Verify your email for {appName}</Preview>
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
                Verify your email address
              </Text>
              <Text className="mt-0 mb-5 text-sm leading-6" style={styles.bodyText}>
                Hi {recipientName}, confirm{' '}
                <strong className="font-medium" style={styles.title}>
                  {recipientEmail}
                </strong>{' '}
                to activate your {appName} account and create your workspace.
              </Text>
              <Button
                href={url}
                className="inline-block rounded-md px-5 py-2.5 text-sm font-medium no-underline"
                style={styles.button}
              >
                Verify Email Address
              </Button>
            </Section>

            <Hr className="my-5" style={styles.rule} />

            <Section>
              <Text className="m-0 text-xs" style={styles.faintText}>
                If you did not create a {appName} account, you can safely ignore this email.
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

VerifyEmail.PreviewProps = {
  url: 'https://app.subiza.xyz/api/auth/verify-email?token=demo-token',
  recipientName: 'Ada Lovelace',
  recipientEmail: 'ada@acme.dev',
  appName: 'Subiza'
} satisfies VerifyEmailProps

export default VerifyEmail
