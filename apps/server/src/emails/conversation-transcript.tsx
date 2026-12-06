import {
  Body,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Preview,
  Section,
  Tailwind,
  Text
} from 'react-email'
import { emailTailwindConfig } from './tailwind-config'

export interface TranscriptEntry {
  actorName: string
  actorType: string
  timestamp: string
  bodyMarkdown: string
}

export interface ConversationTranscriptEmailProps {
  workspaceName: string
  conversationSubject: string
  conversationId: string
  entries: TranscriptEntry[]
}

export function ConversationTranscriptEmail({
  workspaceName,
  conversationSubject,
  conversationId,
  entries
}: ConversationTranscriptEmailProps) {
  return (
    <Html>
      <Head />
      <Preview>Transcript: {conversationSubject}</Preview>
      <Tailwind config={emailTailwindConfig}>
        <Body className="bg-surface font-sans text-foreground">
          <Container className="mx-auto my-8 max-w-xl rounded-lg border border-border bg-white p-8">
            <Text className="text-xs font-semibold uppercase tracking-wider text-muted">
              {workspaceName} — Conversation Transcript
            </Text>
            <Heading className="mt-2 text-lg font-semibold text-foreground">
              {conversationSubject}
            </Heading>
            <Text className="mt-1 text-xs text-muted">Reference: {conversationId}</Text>
            <Hr className="my-4 border-border" />
            {entries.map((entry) => (
              <Section
                key={`${entry.timestamp}-${entry.actorName}-${entry.bodyMarkdown.slice(0, 16)}`}
                className="mb-4"
              >
                <Text className="m-0 text-xs font-semibold text-foreground">
                  {entry.actorName} ({entry.actorType}) · {entry.timestamp}
                </Text>
                <Text className="mt-1 mb-0 whitespace-pre-wrap text-sm text-foreground">
                  {entry.bodyMarkdown}
                </Text>
              </Section>
            ))}
          </Container>
        </Body>
      </Tailwind>
    </Html>
  )
}
