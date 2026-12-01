import { describe, expect, test } from 'bun:test'
import { stripHtmlQuotedBlocks, stripQuotedReplyAndSignature } from '../email/stripper'

describe('@subiza/channels quoted-reply & signature stripper', () => {
  test('strips Gmail reply quotes and standard -- signature', () => {
    const gmailBody = `Thanks for looking into this!
Please enable the webhook on our staging workspace.

-- 
Alice Mukamana
VP Engineering, Acme Corp

On Mon, Nov 30, 2026 at 10:15 AM Support <reply+123@inbound.subiza.dev> wrote:
> Hi Alice,
> Could you confirm your workspace ID?`

    const stripped = stripQuotedReplyAndSignature(gmailBody)
    expect(stripped.body).toBe(
      'Thanks for looking into this!\nPlease enable the webhook on our staging workspace.'
    )
    expect(stripped.signature).toContain('Alice Mukamana')
    expect(stripped.quoted).toContain('Could you confirm your workspace ID?')
  })

  test('strips Outlook Original Message and From/Sent/To/Subject blocks', () => {
    const outlookBody = `We confirmed the invoice number is INV-402.

Get Outlook for iOS

From: Subiza Support <support@subiza.dev>
Sent: Monday, November 30, 2026 9:00 AM
To: bob@enterprise.test
Subject: Re: Billing question

Please share your invoice number.`

    const stripped = stripQuotedReplyAndSignature(outlookBody)
    expect(stripped.body).toBe('We confirmed the invoice number is INV-402.')
    expect(stripped.signature).toContain('Get Outlook for iOS')
    expect(stripped.quoted).toContain('Please share your invoice number.')
  })

  test('strips Apple Mail multi-line On ... wrote: and Sent from my iPhone', () => {
    const appleMailBody = `Yes, restarting fixed it!

Sent from my iPhone

On Nov 30, 2026, at 14:22, Subiza Support
<support@subiza.dev> wrote:
> Try restarting the worker.`

    const stripped = stripQuotedReplyAndSignature(appleMailBody)
    expect(stripped.body).toBe('Yes, restarting fixed it!')
    expect(stripped.signature).toContain('Sent from my iPhone')
    expect(stripped.quoted).toContain('Try restarting the worker.')
  })

  test('strips HTML quote wrappers from Gmail, Outlook, and Apple Mail', () => {
    const html = `<p>Latest reply here.</p><div class="gmail_quote"><div>On Mon... wrote:</div><blockquote>Old message</blockquote></div>`
    expect(stripHtmlQuotedBlocks(html)).toBe('<p>Latest reply here.</p>')

    const appleHtml = `<p>Apple reply</p><blockquote type="cite"><div>Previous</div></blockquote>`
    expect(stripHtmlQuotedBlocks(appleHtml)).toBe('<p>Apple reply</p>')
  })
})
