import { createRootRoute, HeadContent, Outlet, Scripts } from '@tanstack/react-router'
import { domAnimation, LazyMotion, MotionConfig } from 'motion/react'
import { type ReactNode, useEffect } from 'react'
import { SiteFooter } from '@/components/layout/site-footer'
import { SiteHeader } from '@/components/layout/site-header'
import { EnterpriseContactModal } from '@/components/modals/enterprise-contact-modal'
import { SubizaWidgetLoader } from '@/components/widget/subiza-widget-loader'
import { THEME_STORAGE_KEY, useThemeStore } from '@/stores/theme-store'
import '@/styles/globals.css'

// Light is the product default; only an explicitly saved dark choice opts into dark before paint.
const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('${THEME_STORAGE_KEY}');document.documentElement.classList.toggle('dark',t==='dark')}catch(e){document.documentElement.classList.remove('dark')}})();`

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { name: 'theme-color', content: '#fffcf5' },
      { name: 'site-kind', content: 'software' },
      { name: 'page-type', content: 'software' }
    ],
    links: [
      { rel: 'icon', type: 'image/png', href: '/images/icon-trimmed.png' },
      {
        rel: 'preload',
        href: '/fonts/dm-sans-latin.woff2',
        as: 'font',
        type: 'font/woff2',
        crossOrigin: 'anonymous'
      },
      {
        rel: 'preload',
        href: '/fonts/newsreader-italic-latin.woff2',
        as: 'font',
        type: 'font/woff2',
        crossOrigin: 'anonymous'
      }
    ]
  }),
  component: RootComponent
})

function RootComponent() {
  const hydrateTheme = useThemeStore((state) => state.hydrateTheme)

  useEffect(() => {
    hydrateTheme()
  }, [hydrateTheme])

  return (
    <RootDocument>
      <MotionConfig reducedMotion="user">
        <LazyMotion features={domAnimation}>
          <div className="flex min-h-screen flex-col bg-background text-foreground">
            <a href="#main-content" className="skip-link">
              Skip to main content
            </a>
            <SiteHeader />
            <main id="main-content" className="flex-1">
              <Outlet />
            </main>
            <SiteFooter />
            <EnterpriseContactModal />
            <SubizaWidgetLoader />
          </div>
        </LazyMotion>
      </MotionConfig>
    </RootDocument>
  )
}

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-type="software" suppressHydrationWarning>
      <head>
        <HeadContent />
        <script
          // biome-ignore lint/security/noDangerouslySetInnerHtml: Synchronous theme script prevents light/dark FOUC before hydration.
          dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }}
        />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
