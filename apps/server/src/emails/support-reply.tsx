import { EMAIL_TOKENS } from '@subiza/shared/design-tokens'
import { Body, Container, Head, Hr, Html, Preview, Section, Tailwind, Text } from 'react-email'
import { emailTailwindConfig } from './tailwind-config'

export interface SupportReplyEmailProps {
  workspaceName: string
  agentName: string
  subject: string
  bodyHtml: string
  conversationId: string
  previewText?: string | undefined
}

/**
 * React Email template for outbound support replies dispatched from the Agent Inbox.
 * Token colors are inline because email clients have inconsistent CSS support.
 */
export function SupportReplyEmail({
  workspaceName,
  agentName,
  subject,
  bodyHtml,
  conversationId,
  previewText
}: SupportReplyEmailProps) {
  const preview = previewText ?? `New reply from ${workspaceName}: ${subject}`

  return (
    <Html lang="en">
      <Head />
      <Preview>{preview}</Preview>
      <Tailwind config={emailTailwindConfig}>
        <Body className="mx-auto my-0" style={styles.body}>
          <Container
            className="mx-auto my-8 max-w-xl rounded-xl border px-6 py-6"
            style={styles.container}
          >
            <Section className="mb-4">
              <Text
                className="m-0 text-xs font-semibold uppercase tracking-wider"
                style={styles.brandText}
              >
                {workspaceName} Support
              </Text>
              <Text className="mt-1 mb-0 text-base font-semibold" style={styles.title}>
                {subject}
              </Text>
            </Section>

            <Hr className="my-4" style={styles.rule} />

            <Section className="text-sm leading-6" style={styles.bodyText}>
              {/* biome-ignore lint/security/noDangerouslySetInnerHtml: bodyHtml is generated and escaped via markdownToSafeHtml */}
              <div dangerouslySetInnerHTML={{ __html: bodyHtml }} />
            </Section>

            <Hr className="my-5" style={styles.rule} />

            <Section>
              <Text className="m-0 text-xs" style={styles.bodyText}>
                Replied by{' '}
                <strong className="font-medium" style={styles.title}>
                  {agentName}
                </strong>
              </Text>
              <Text className="mt-1 mb-0 text-[11px]" style={styles.faintText}>
                Reply directly to this email to continue thread {conversationId}.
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
  bodyText: { color: EMAIL_TOKENS.bodyText },
  rule: { borderColor: EMAIL_TOKENS.border },
  faintText: { color: EMAIL_TOKENS.faintText }
} as const

SupportReplyEmail.PreviewProps = {
  workspaceName: 'Subiza',
  agentName: 'Aline Mukamana',
  subject: 'Re: Webhook signature verification failed',
  bodyHtml:
    '<p>Hi there,</p><p>Please ensure your endpoint verifies the raw request body using <code>HMAC-SHA256</code> before parsing JSON.</p>',
  conversationId: 'conv_01960000-0000-7000-8000-000000000001'
} satisfies SupportReplyEmailProps

export default SupportReplyEmail
