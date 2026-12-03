import { createRootRoute, HeadContent, Outlet, Scripts } from '@tanstack/react-router'
import { domAnimation, LazyMotion, MotionConfig } from 'motion/react'
import { type ReactNode, useEffect } from 'react'
import { SiteFooter } from '@/components/layout/site-footer'
import { SiteHeader } from '@/components/layout/site-header'
import { EnterpriseContactModal } from '@/components/modals/enterprise-contact-modal'
import { SubizaWidgetLoader } from '@/components/widget/subiza-widget-loader'
import { THEME_STORAGE_KEY, useThemeStore } from '@/stores/theme-store'
import globalsCss from '@/styles/globals.css?url'

/**
 * Applied synchronously in <head> before paint so dark-first obsidian renders
 * immediately and saved light preference never flashes on load.
 */
const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('${THEME_STORAGE_KEY}');if(t==='light'){document.documentElement.classList.remove('dark')}else{document.documentElement.classList.add('dark')}}catch(e){document.documentElement.classList.add('dark')}})();`

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { name: 'theme-color', content: '#0B0C0E' }
    ],
    links: [
      { rel: 'stylesheet', href: globalsCss },
      { rel: 'icon', type: 'image/png', href: '/images/icon-trimmed.png' }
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
            <SiteHeader />
            <main className="flex-1">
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
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <HeadContent />
        <script
          // biome-ignore lint/security/noDangerouslySetInnerHtml: Synchronous theme script prevents dark/light FOUC before hydration.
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
