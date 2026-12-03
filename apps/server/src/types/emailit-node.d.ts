declare module '@emailit/node' {
  export type EmailitConfig =
    | string
    | {
        apiKey: string
        apiBase?: string | undefined
        timeout?: number | undefined
        fetch?: typeof fetch | undefined
      }

  export interface SendEmailParams {
    from: string
    to: string | string[]
    subject: string
    html?: string | undefined
    text?: string | undefined
    reply_to?: string | undefined
  }

  export interface EmailitEmailResponse {
    id?: string
    status?: string
    [key: string]: unknown
  }

  export class Emailit {
    constructor(config: EmailitConfig)
    readonly emails: {
      send(params: SendEmailParams): Promise<EmailitEmailResponse>
    }
  }
}
