export interface LegalSection {
  id: string
  heading: string
  paragraphs: ReadonlyArray<string>
}

export const PRIVACY_META = {
  lastUpdated: 'December 2, 2026',
  title: 'Privacy Policy',
  subtitle:
    'How Subiza Cloud processes customer and workspace data, protects secrets at rest, and fulfills GDPR export and erasure requests.'
} as const

export const PRIVACY_SECTIONS: ReadonlyArray<LegalSection> = [
  {
    id: 'scope',
    heading: '1. Scope & Self-Hosted Distinction',
    paragraphs: [
      'This Privacy Policy applies to the Subiza marketing site (subiza.xyz) and the managed Subiza Cloud platform (app.subiza.xyz).',
      'If you run the Apache-2.0 self-hosted edition on your own servers, all conversation timelines, contact identities, attachments, and knowledge base embeddings remain solely under your control and never touch Subiza infrastructure.'
    ]
  },
  {
    id: 'data-collected',
    heading: '2. Information We Collect on Cloud',
    paragraphs: [
      'Account & Workspace Information: Name, work email address, hashed authentication credentials (Argon2id), organization membership, and optional TOTP multi-factor metadata.',
      'Customer Support Data: Messages, email threads, attachments, contact metadata, and Help Center content ingested into your tenant workspace, isolated at the database layer via PostgreSQL Row-Level Security (FORCE ROW LEVEL SECURITY).',
      'Telemetry & Usage: Non-PII operational logs (request IDs, latency metrics, AI token ledger counts) used to maintain uptime and enforce billing limits.'
    ]
  },
  {
    id: 'ai-and-secrets',
    heading: '3. BYOK Keys, Encryption & Pre-LLM PII Redaction',
    paragraphs: [
      'Bring-Your-Own-Key (BYOK) LLM credentials, SMTP/IMAP secrets, and webhook signing secrets are encrypted at rest using AES-256-GCM envelope encryption with workspace-scoped Additional Authenticated Data (AAD).',
      'When enabled by a workspace administrator, Subiza pre-LLM PII redaction scrubs credit cards, SSNs, bearer tokens, emails, and phone numbers into reversible placeholders before sending prompts to external AI providers.'
    ]
  },
  {
    id: 'gdpr',
    heading: '4. GDPR Export, Erasure & Retention',
    paragraphs: [
      'Workspace administrators can trigger one-click GDPR contact exports (signed JSON + attachment archive) and one-click cryptographic erasure directly from the Subiza platform.',
      'Configurable pg-boss retention jobs purge expired attachments and closed conversation bodies automatically according to your workspace policy.'
    ]
  },
  {
    id: 'contact',
    heading: '5. Privacy Inquiries',
    paragraphs: [
      'To request data access, deletion, or a Data Processing Addendum (DPA), contact privacy@subiza.xyz or open an inquiry via our Enterprise Contact dialog.'
    ]
  }
]

export const TERMS_META = {
  lastUpdated: 'December 2, 2026',
  title: 'Terms of Service',
  subtitle:
    'Terms governing use of Subiza Cloud, acceptable usage, open-core Apache-2.0 software, and commercial /ee licensing.'
} as const

export const TERMS_SECTIONS: ReadonlyArray<LegalSection> = [
  {
    id: 'acceptance',
    heading: '1. Agreement & Deployment Models',
    paragraphs: [
      'By accessing Subiza Cloud (app.subiza.xyz) or related websites (subiza.xyz), you agree to these Terms of Service on behalf of yourself or the organization you represent.',
      'Self-hosted core packages in the Subiza open-source repository remain governed by the Apache License, Version 2.0. Commercial /ee enterprise features require an active Subiza Cloud Enterprise plan or valid SUBIZA_LICENSE_KEY.'
    ]
  },
  {
    id: 'workspaces',
    heading: '2. Workspace Ownership & Acceptable Use',
    paragraphs: [
      'You retain full ownership of all customer conversations, knowledge base articles, attachments, and workflow configurations stored in your Subiza Cloud workspace.',
      'You agree not to use Subiza Cloud to send unsolicited spam, bypass outbound SSRF protections, probe non-tenant resources, or transmit unlawful content.'
    ]
  },
  {
    id: 'billing',
    heading: '3. Flat Workspace Billing & AI Providers',
    paragraphs: [
      'Paid Cloud plans (Starter, Growth, and Scale) are billed flat per workspace on a monthly or annual cadence, with up to five team members on Starter and unlimited team agent seats on Growth and Scale, subject to documented conversation allowances.',
      'When using BYOK AI, you are billed directly by your selected model provider (such as OpenAI, Anthropic, or Google) under their respective terms; Subiza adds $0 markup.'
    ]
  },
  {
    id: 'availability',
    heading: '4. Service Continuity & Data Portability',
    paragraphs: [
      'You may export your workspace data or migrate between Subiza Cloud and self-hosted PostgreSQL instances at any time without lock-in fees.',
      'Except where covered by a signed Enterprise SLA, Subiza Cloud is provided on an as-available basis with continuous monitoring and automated backups.'
    ]
  },
  {
    id: 'questions',
    heading: '5. Legal Questions',
    paragraphs: [
      'Questions regarding licensing, enterprise MSAs, or these Terms can be sent to legal@subiza.xyz.'
    ]
  }
]
