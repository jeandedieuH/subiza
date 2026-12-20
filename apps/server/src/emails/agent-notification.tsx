import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Html,
  Preview,
  Section,
  Tailwind,
  Text
} from 'react-email'
import { emailTailwindConfig } from './tailwind-config'

export interface AgentNotificationEmailProps {
  workspaceName: string
  title: string
  bodyPreview: string
  actionUrl: string
  brandColor?: string | null | undefined
  hidePoweredBy?: boolean | undefined
}

export function AgentNotificationEmail({
  workspaceName,
  title,
  bodyPreview,
  actionUrl,
  brandColor,
  hidePoweredBy
}: AgentNotificationEmailProps) {
  const accent = brandColor && /^#[0-9a-f]{3,8}$/i.test(brandColor) ? brandColor : undefined
  return (
    <Html>
      <Head />
      <Preview>{title}</Preview>
      <Tailwind config={emailTailwindConfig}>
        <Body className="bg-surface font-sans text-foreground">
          <Container className="mx-auto my-8 max-w-xl rounded-lg border border-border bg-white p-8">
            <Text className="text-xs font-semibold uppercase tracking-wider text-muted">
              {workspaceName}
            </Text>
            <Heading className="mt-2 text-lg font-semibold text-foreground">{title}</Heading>
            {bodyPreview ? (
              <Section className="mt-4 rounded-md border border-border bg-surface p-4">
                <Text className="m-0 text-sm text-foreground">{bodyPreview}</Text>
              </Section>
            ) : null}
            <Section className="mt-6">
              <Button
                href={actionUrl}
                className="rounded-md bg-brand px-4 py-2 text-sm font-medium text-white no-underline"
                style={accent ? { backgroundColor: accent } : undefined}
              >
                {hidePoweredBy ? `Open in ${workspaceName}` : 'Open in Subiza'}
              </Button>
            </Section>
          </Container>
        </Body>
      </Tailwind>
    </Html>
  )
}
