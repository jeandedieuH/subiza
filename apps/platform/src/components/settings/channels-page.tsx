import { Check, Code2, Copy, Globe, Mail, MessageCircle } from 'lucide-react'
import { useState } from 'react'
import { EmailChannelsPanel } from '@/components/settings/email-channels-panel'
import { WhatsappChannelsPanel } from '@/components/settings/whatsapp-channels-panel'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from '@/stores/toast-store'

export function ChannelsPage({ workspaceId }: { workspaceId: string | null }) {
  const [copiedWidget, setCopiedWidget] = useState(false)
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const widgetSnippet = `<script type="module" src="${origin}/widget/loader.js" data-workspace-id="${workspaceId ?? ''}" data-api-url="${origin}"></script>`

  function copySnippet() {
    void navigator.clipboard.writeText(widgetSnippet)
    setCopiedWidget(true)
    toast.success('Widget script tag copied')
    window.setTimeout(() => setCopiedWidget(false), 1800)
  }

  return (
    <PageShell>
      <PageHeader
        title="Channels"
        description="Connect Email, WhatsApp Cloud API, and the Shadow DOM embeddable web widget."
        badge={
          <Badge dot pill tone="success">
            Omnichannel Ready
          </Badge>
        }
      />

      <PageContent maxWidth="lg">
        <Tabs defaultValue="email">
          <TabsList>
            <TabsTrigger value="email" icon={<Mail className="h-3.5 w-3.5" />}>
              Email
            </TabsTrigger>
            <TabsTrigger value="whatsapp" icon={<MessageCircle className="h-3.5 w-3.5" />}>
              WhatsApp
            </TabsTrigger>
            <TabsTrigger value="widget" icon={<Globe className="h-3.5 w-3.5" />}>
              Web Widget
            </TabsTrigger>
          </TabsList>

          <TabsContent value="email">
            <EmailChannelsPanel workspaceId={workspaceId} />
          </TabsContent>

          <TabsContent value="whatsapp">
            <WhatsappChannelsPanel workspaceId={workspaceId} />
          </TabsContent>

          <TabsContent value="widget">
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <Code2 className="h-4 w-4 text-primary-text" /> Embeddable Web Widget
                    </CardTitle>
                    <CardDescription>
                      Zero-dependency Shadow DOM launcher (&lt; 16 KB gzipped) with Constructable
                      Stylesheets and real-time WebSocket chat.
                    </CardDescription>
                  </div>
                  <Badge pill tone="accent">
                    &lt; 16 KB gzipped
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <pre className="overflow-x-auto rounded-xl border border-border/80 bg-background p-4 font-mono type-caption text-foreground/90">
                  {widgetSnippet}
                </pre>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-muted-foreground">
                    Paste this tag before <code className="font-mono">&lt;/body&gt;</code> on your
                    web application or marketing site.
                  </p>
                  <Button type="button" size="sm" onClick={copySnippet}>
                    {copiedWidget ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedWidget ? 'Copied Snippet' : 'Copy Embed Script'}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  The launcher inherits your workspace brand color and launcher text automatically.
                  Optional overrides: <code className="font-mono">data-brand-color="#2563EB"</code>,{' '}
                  <code className="font-mono">data-launcher-text="Talk to us"</code>,{' '}
                  <code className="font-mono">data-locale="fr"</code>.
                </p>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </PageContent>
    </PageShell>
  )
}
