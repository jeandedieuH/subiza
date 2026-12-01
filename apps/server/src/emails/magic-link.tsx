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
} from '@react-email/components'

export interface MagicLinkEmailProps {
  url: string
  recipientEmail: string
  appName?: string | undefined
}

/**
 * React Email template for Better Auth Magic Link sign-in emails.
 */
export function MagicLinkEmail({ url, recipientEmail, appName = 'Subiza' }: MagicLinkEmailProps) {
  return (
    <Html lang="en">
      <Head />
      <Preview>Sign in to {appName}</Preview>
      <Tailwind>
        <Body className="mx-auto my-0 bg-zinc-50 font-sans text-zinc-900">
          <Container className="mx-auto my-8 max-w-md rounded-xl border border-zinc-200 bg-white px-6 py-7">
            <Section>
              <Text className="m-0 text-xs font-semibold uppercase tracking-wider text-indigo-600">
                {appName}
              </Text>
              <Text className="mt-2 mb-2 text-lg font-semibold text-zinc-900">
                Sign in to your workspace
              </Text>
              <Text className="mt-0 mb-5 text-sm leading-6 text-zinc-600">
                Click the button below to sign in as{' '}
                <strong className="font-medium text-zinc-900">{recipientEmail}</strong>. This link
                is single-use and expires shortly.
              </Text>
              <Button
                href={url}
                className="inline-block rounded-md bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white no-underline"
              >
                Sign in to {appName}
              </Button>
            </Section>

            <Hr className="my-5 border-zinc-200" />

            <Section>
              <Text className="m-0 text-xs text-zinc-400">
                If you did not request this link, you can safely ignore this email.
              </Text>
            </Section>
          </Container>
        </Body>
      </Tailwind>
    </Html>
  )
}

MagicLinkEmail.PreviewProps = {
  url: 'https://support.subiza.dev/api/auth/magic-link/verify?token=demo-token',
  recipientEmail: 'agent@subiza.dev',
  appName: 'Subiza'
} satisfies MagicLinkEmailProps

export default MagicLinkEmail
