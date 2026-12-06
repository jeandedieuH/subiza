export interface EmailContinuityDecisionInput {
  channel: string
  contactEmail: string | null | undefined
  widgetConnected: boolean
  disconnectedSince?: Date | null | undefined
  now?: Date | undefined
  thresholdMinutes?: number | undefined
  alreadySentForEvent?: boolean | undefined
}

/** Decides whether a widget conversation should continue over email for this outbound reply. */
export function shouldSendWidgetEmailContinuity({
  channel,
  contactEmail,
  widgetConnected,
  disconnectedSince,
  now = new Date(),
  thresholdMinutes = 2,
  alreadySentForEvent = false
}: EmailContinuityDecisionInput): boolean {
  if (channel !== 'widget' || !contactEmail || alreadySentForEvent) return false
  if (widgetConnected) return false
  if (!disconnectedSince) return true
  return now.getTime() - disconnectedSince.getTime() >= thresholdMinutes * 60_000
}

export interface ContinuityEmailContentInput {
  workspaceName: string
  conversationSubject?: string | null | undefined
  actorName: string
  bodyMarkdown: string
}

/** Produces deterministic continuity copy while preserving the agent-authored reply as the main body. */
export function buildWidgetContinuityEmail({
  workspaceName,
  conversationSubject,
  actorName,
  bodyMarkdown
}: ContinuityEmailContentInput): { subject: string; text: string } {
  const subjectBase = conversationSubject?.trim() || `Support conversation with ${workspaceName}`
  return {
    subject: subjectBase.toLowerCase().startsWith('re:') ? subjectBase : `Re: ${subjectBase}`,
    text: `${bodyMarkdown}\n\n—\n${actorName} from ${workspaceName}\nReply to this email to continue the conversation.`
  }
}
