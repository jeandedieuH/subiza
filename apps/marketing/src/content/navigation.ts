import { siteConfig } from '@/lib/site-config'

export interface HeaderNavItem {
  label: string
  to?: '/' | '/features' | '/pricing'
  href?: string
  external?: boolean
}

export const HEADER_NAV_ITEMS: ReadonlyArray<HeaderNavItem> = [
  { label: 'Features', to: '/features' },
  { label: 'Pricing', to: '/pricing' },
  { label: 'Docs', href: siteConfig.docsUrl, external: true },
  { label: 'GitHub', href: siteConfig.githubUrl, external: true }
]

export interface FooterLinkItem {
  label: string
  to?: '/' | '/features' | '/pricing' | '/privacy' | '/terms'
  hash?: string
  href?: string
  external?: boolean
  action?: 'contact'
}

export interface FooterColumn {
  heading: string
  links: ReadonlyArray<FooterLinkItem>
}

export const FOOTER_COLUMNS: ReadonlyArray<FooterColumn> = [
  {
    heading: 'Product',
    links: [
      { label: 'Features Overview', to: '/features' },
      { label: 'Agent Inbox', to: '/features', hash: 'inbox' },
      { label: '< 15 KB Web Widget', to: '/features', hash: 'widget' },
      { label: 'BYOK AI & MCP', to: '/features', hash: 'ai-mcp' },
      { label: 'SSR Help Center', to: '/features', hash: 'help-center' }
    ]
  },
  {
    heading: 'Developers',
    links: [
      { label: 'Documentation', href: siteConfig.docsUrl, external: true },
      { label: 'Self-Host Guide', to: '/features', hash: 'self-host' },
      { label: 'GitHub Repository', href: siteConfig.githubUrl, external: true },
      { label: 'Workflows & OpenAPI', to: '/features', hash: 'workflows-api' },
      { label: 'Omnichannel & Linear', to: '/features', hash: 'channels' }
    ]
  },
  {
    heading: 'Cloud & Plans',
    links: [
      { label: 'Pricing', to: '/pricing' },
      { label: 'Savings Calculator', to: '/pricing', hash: 'calculator' },
      { label: 'Start Free on Cloud', href: `${siteConfig.platformUrl}/signup`, external: true },
      { label: 'Sign In', href: `${siteConfig.platformUrl}/login`, external: true },
      { label: 'Talk to Sales', action: 'contact' }
    ]
  },
  {
    heading: 'Legal & Trust',
    links: [
      { label: 'Security Architecture', to: '/features', hash: 'self-host' },
      { label: 'Privacy Policy', to: '/privacy' },
      { label: 'Terms of Service', to: '/terms' }
    ]
  }
]
