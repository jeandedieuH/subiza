import { getPlatformUrl, siteConfig } from '@/lib/site-config'

export interface HeaderNavItem {
  label: string
  to: '/features' | '/pricing' | '/self-hosted' | '/enterprise'
}

export const HEADER_NAV_ITEMS: ReadonlyArray<HeaderNavItem> = [
  { label: 'Features', to: '/features' },
  { label: 'Pricing', to: '/pricing' },
  { label: 'Self-hosting', to: '/self-hosted' },
  { label: 'Enterprise', to: '/enterprise' }
]

export interface FooterLinkItem {
  label: string
  to?: '/' | '/features' | '/pricing' | '/privacy' | '/terms' | '/self-hosted' | '/enterprise'
  hash?: string
  href?: string
  external?: boolean
  action?: 'contact'
}

export interface FooterColumn {
  heading: string
  links: ReadonlyArray<FooterLinkItem>
}

const selfHostGuideUrl = `${siteConfig.githubUrl}/blob/main/deploy/SELFHOSTING.md`

export const FOOTER_COLUMNS: ReadonlyArray<FooterColumn> = [
  {
    heading: 'Product',
    links: [
      { label: 'Features', to: '/features' },
      { label: 'Shared inbox', to: '/features', hash: 'inbox' },
      { label: 'Chat widget', to: '/features', hash: 'widget' },
      { label: 'AI approvals', to: '/features', hash: 'ai-mcp' },
      { label: 'Help center', to: '/features', hash: 'help-center' }
    ]
  },
  {
    heading: 'Plans',
    links: [
      { label: 'Pricing', to: '/pricing' },
      { label: 'Cloud Free', href: getPlatformUrl('/signup?plan=free'), external: true },
      { label: 'Self-hosting', to: '/self-hosted' },
      { label: 'Enterprise', to: '/enterprise' },
      { label: 'Talk to sales', action: 'contact' }
    ]
  },
  {
    heading: 'Resources',
    links: [
      { label: 'Self-hosting guide', href: selfHostGuideUrl, external: true },
      { label: 'GitHub', href: siteConfig.githubUrl, external: true },
      { label: 'Workflows and API', to: '/features', hash: 'workflows-api' },
      { label: 'Sign in', href: getPlatformUrl('/login'), external: true }
    ]
  },
  {
    heading: 'Legal',
    links: [
      { label: 'Privacy', to: '/privacy' },
      { label: 'Terms', to: '/terms' },
      {
        label: 'Apache-2.0 core',
        href: `${siteConfig.githubUrl}/blob/main/LICENSE`,
        external: true
      }
    ]
  }
]
