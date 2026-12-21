import { render } from 'react-email'
import { AgentNotificationEmail, type AgentNotificationEmailProps } from './agent-notification'
import {
  ConversationTranscriptEmail,
  type ConversationTranscriptEmailProps
} from './conversation-transcript'
import { MagicLinkEmail, type MagicLinkEmailProps } from './magic-link'
import { ResetPasswordEmail, type ResetPasswordEmailProps } from './reset-password'
import { SupportReplyEmail, type SupportReplyEmailProps } from './support-reply'
import { VerifyEmail, type VerifyEmailProps } from './verify-email'
import {
  WorkspaceInvitationEmail,
  type WorkspaceInvitationEmailProps
} from './workspace-invitation'

export interface RenderedEmailOutput {
  html: string
  text: string
}

export async function renderSupportReplyEmail(
  props: SupportReplyEmailProps
): Promise<RenderedEmailOutput> {
  const element = <SupportReplyEmail {...props} />
  const [html, text] = await Promise.all([render(element), render(element, { plainText: true })])
  return { html, text }
}

export async function renderMagicLinkEmail(
  props: MagicLinkEmailProps
): Promise<RenderedEmailOutput> {
  const element = <MagicLinkEmail {...props} />
  const [html, text] = await Promise.all([render(element), render(element, { plainText: true })])
  return { html, text }
}

export async function renderVerifyEmail(props: VerifyEmailProps): Promise<RenderedEmailOutput> {
  const element = <VerifyEmail {...props} />
  const [html, text] = await Promise.all([render(element), render(element, { plainText: true })])
  return { html, text }
}

export async function renderResetPasswordEmail(
  props: ResetPasswordEmailProps
): Promise<RenderedEmailOutput> {
  const element = <ResetPasswordEmail {...props} />
  const [html, text] = await Promise.all([render(element), render(element, { plainText: true })])
  return { html, text }
}

export async function renderWorkspaceInvitationEmail(
  props: WorkspaceInvitationEmailProps
): Promise<RenderedEmailOutput> {
  const element = <WorkspaceInvitationEmail {...props} />
  const [html, text] = await Promise.all([render(element), render(element, { plainText: true })])
  return { html, text }
}

export async function renderAgentNotificationEmail(
  props: AgentNotificationEmailProps
): Promise<RenderedEmailOutput> {
  const element = <AgentNotificationEmail {...props} />
  const [html, text] = await Promise.all([render(element), render(element, { plainText: true })])
  return { html, text }
}

export async function renderConversationTranscriptEmail(
  props: ConversationTranscriptEmailProps
): Promise<RenderedEmailOutput> {
  const element = <ConversationTranscriptEmail {...props} />
  const [html, text] = await Promise.all([render(element), render(element, { plainText: true })])
  return { html, text }
}
