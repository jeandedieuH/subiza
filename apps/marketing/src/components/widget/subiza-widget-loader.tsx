import { SubizaProvider } from '@subiza/react'
import { useEffect, useState } from 'react'
import { siteConfig } from '@/lib/site-config'

/**
 * Mounts the real < 15 KB @subiza/widget only on the client when VITE_WIDGET_WORKSPACE_ID
 * is configured, keeping static prerendered HTML pure and side-effect-free.
 */
export function SubizaWidgetLoader() {
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  if (!mounted || !siteConfig.widgetWorkspaceId) {
    return null
  }

  return (
    <SubizaProvider
      workspaceId={siteConfig.widgetWorkspaceId}
      apiUrl={siteConfig.widgetHost}
      brandColor="#D6A829"
    />
  )
}
