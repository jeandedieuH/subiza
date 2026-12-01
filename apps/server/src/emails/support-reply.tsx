import {
  Body,
  Container,
  Head,
  Hr,
  Html,
  Preview,
  Section,
  Tailwind,
  Text
} from '@react-email/components'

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
 * Styled with @react-email/components + Tailwind for reliable cross-client rendering (Gmail, Outlook, Apple Mail).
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
      <Tailwind>
        <Body className="mx-auto my-0 bg-zinc-50 font-sans text-zinc-900">
          <Container className="mx-auto my-8 max-w-xl rounded-xl border border-zinc-200 bg-white px-6 py-6">
            <Section className="mb-4">
              <Text className="m-0 text-xs font-semibold uppercase tracking-wider text-indigo-600">
                {workspaceName} Support
              </Text>
              <Text className="mt-1 mb-0 text-base font-semibold text-zinc-900">{subject}</Text>
            </Section>

            <Hr className="my-4 border-zinc-200" />

            <Section className="text-sm leading-6 text-zinc-800">
              {/* biome-ignore lint/security/noDangerouslySetInnerHtml: bodyHtml is generated and escaped via markdownToSafeHtml */}
              <div dangerouslySetInnerHTML={{ __html: bodyHtml }} />
            </Section>

            <Hr className="my-5 border-zinc-200" />

            <Section>
              <Text className="m-0 text-xs text-zinc-600">
                Replied by <strong className="font-medium text-zinc-900">{agentName}</strong>
              </Text>
              <Text className="mt-1 mb-0 text-[11px] text-zinc-400">
                Reply directly to this email to continue thread {conversationId}.
              </Text>
            </Section>
          </Container>
        </Body>
      </Tailwind>
    </Html>
  )
}

SupportReplyEmail.PreviewProps = {
  workspaceName: 'Subiza',
  agentName: 'Aline Mukamana',
  subject: 'Re: Webhook signature verification failed',
  bodyHtml:
    '<p>Hi there,</p><p>Please ensure your endpoint verifies the raw request body using <code>HMAC-SHA256</code> before parsing JSON.</p>',
  conversationId: 'conv_01960000-0000-7000-8000-000000000001'
} satisfies SupportReplyEmailProps

export default SupportReplyEmail
