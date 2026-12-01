import { render } from '@react-email/render'
import { MagicLinkEmail, type MagicLinkEmailProps } from './magic-link'
import { SupportReplyEmail, type SupportReplyEmailProps } from './support-reply'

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
