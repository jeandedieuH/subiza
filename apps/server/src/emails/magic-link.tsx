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

export interface MagicLinkEmailProps {
  url: string
  recipientEmail: string
  appName?: string | undefined
}

/**
 * React Email template for Better Auth Magic Link sign-in emails.
 * Token colors are inline because email clients have inconsistent CSS support.
 */
export function MagicLinkEmail({ url, recipientEmail, appName = 'Subiza' }: MagicLinkEmailProps) {
  return (
    <Html lang="en">
      <Head />
      <Preview>Sign in to {appName}</Preview>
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
                Sign in to your workspace
              </Text>
              <Text className="mt-0 mb-5 text-sm leading-6" style={styles.bodyText}>
                Click the button below to sign in as{' '}
                <strong className="font-medium" style={styles.title}>
                  {recipientEmail}
                </strong>
                . This link is single-use and expires shortly.
              </Text>
              <Button
                href={url}
                className="inline-block rounded-md px-5 py-2.5 text-sm font-medium no-underline"
                style={styles.button}
              >
                Sign in to {appName}
              </Button>
            </Section>

            <Hr className="my-5" style={styles.rule} />

            <Section>
              <Text className="m-0 text-xs" style={styles.faintText}>
                If you did not request this link, you can safely ignore this email.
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

MagicLinkEmail.PreviewProps = {
  url: 'https://support.subiza.dev/api/auth/magic-link/verify?token=demo-token',
  recipientEmail: 'agent@subiza.dev',
  appName: 'Subiza'
} satisfies MagicLinkEmailProps

export default MagicLinkEmail
