import { Trans, useLingui } from '@lingui/react/macro'
import { Check, Code2, Copy, Globe, Mail, MessageCircle, Radio } from 'lucide-react'
import { useState } from 'react'
import { EmailChannelsPanel } from '@/components/settings/email-channels-panel'
import { OmnichannelChannelsPanel } from '@/components/settings/omnichannel-channels-panel'
import { WhatsappChannelsPanel } from '@/components/settings/whatsapp-channels-panel'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { PlanGateCard } from '@/components/ui/plan-gate-card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useWorkspaceEntitlements } from '@/lib/use-entitlements'
import { toast } from '@/stores/toast-store'

export function ChannelsPage({ workspaceId }: { workspaceId: string | null }) {
  const { t } = useLingui()
  const { entitlements, hasFeature, isCloud } = useWorkspaceEntitlements(workspaceId)
  const canEmail = hasFeature('emailChannel')
  const canWhatsapp = hasFeature('whatsapp')
  const canOmnichannel = hasFeature('integrations')
  const [copiedWidget, setCopiedWidget] = useState(false)
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const widgetSnippet = `<script type="module" src="${origin}/widget/loader.js" data-workspace-id="${workspaceId ?? ''}" data-api-url="${origin}"></script>`

  function copySnippet() {
    void navigator.clipboard.writeText(widgetSnippet)
    setCopiedWidget(true)
    toast.success(t`Widget script tag copied`)
    window.setTimeout(() => setCopiedWidget(false), 1800)
  }

  return (
    <PageShell>
      <PageHeader
        title={t`Channels`}
        description={t`Connect Email, WhatsApp Cloud API, and the Shadow DOM embeddable web widget.`}
        badge={
          <Badge dot pill tone="success">
            <Trans>Omnichannel Ready</Trans>
          </Badge>
        }
      />

      <PageContent maxWidth="lg">
        <Tabs defaultValue="email">
          <TabsList>
            <TabsTrigger value="email" icon={<Mail className="h-3.5 w-3.5" />}>
              <Trans comment="Channels tab label for email connections">Email</Trans>
            </TabsTrigger>
            <TabsTrigger value="whatsapp" icon={<MessageCircle className="h-3.5 w-3.5" />}>
              WhatsApp
            </TabsTrigger>
            <TabsTrigger value="omnichannel" icon={<Radio className="h-3.5 w-3.5" />}>
              <Trans>Social &amp; SMS</Trans>
            </TabsTrigger>
            <TabsTrigger value="widget" icon={<Globe className="h-3.5 w-3.5" />}>
              <Trans>Web Widget</Trans>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="email">
            {entitlements && isCloud && !canEmail ? (
              <PlanGateCard
                title={t`Email channel requires Starter or higher`}
                description={t`Connect Gmail, Microsoft 365, IMAP/SMTP, or webhook providers on Starter, Growth, Scale, or Enterprise.`}
                requiredPlan={t`Starter+`}
              />
            ) : (
              <EmailChannelsPanel workspaceId={workspaceId} />
            )}
          </TabsContent>

          <TabsContent value="whatsapp">
            {entitlements && isCloud && !canWhatsapp ? (
              <PlanGateCard
                title={t`WhatsApp Cloud API requires Growth or higher`}
                description={t`Handle WhatsApp conversations, media sync, and approved template messaging on Growth, Scale, or Enterprise.`}
                requiredPlan={t`Growth+`}
              />
            ) : (
              <WhatsappChannelsPanel workspaceId={workspaceId} />
            )}
          </TabsContent>

          <TabsContent value="omnichannel">
            {entitlements && isCloud && !canOmnichannel ? (
              <PlanGateCard
                title={t`Social, SMS & API channels require Growth or higher`}
                description={t`Connect Instagram DMs, Facebook Messenger, Telegram bots, Twilio SMS, or custom API channels on Growth, Scale, or Enterprise.`}
                requiredPlan={t`Growth+`}
              />
            ) : (
              <OmnichannelChannelsPanel workspaceId={workspaceId} />
            )}
          </TabsContent>

          <TabsContent value="widget">
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <Code2 className="h-4 w-4 text-primary-text" />{' '}
                      <Trans>Embeddable Web Widget</Trans>
                    </CardTitle>
                    <CardDescription>
                      <Trans>
                        Zero-dependency Shadow DOM launcher (&lt; 16 KB gzipped) with Constructable
                        Stylesheets and real-time WebSocket chat.
                      </Trans>
                    </CardDescription>
                  </div>
                  <Badge pill tone="accent">
                    <Trans comment="Badge showing the gzipped bundle size of the web widget">
                      &lt; 16 KB gzipped
                    </Trans>
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <pre className="overflow-x-auto rounded-xl border border-border/80 bg-background p-4 font-mono type-caption text-foreground/90">
                  {widgetSnippet}
                </pre>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-muted-foreground">
                    <Trans>
                      Paste this tag before <code className="font-mono">&lt;/body&gt;</code> on your
                      web application or marketing site.
                    </Trans>
                  </p>
                  <Button type="button" size="sm" onClick={copySnippet}>
                    {copiedWidget ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedWidget ? (
                      <Trans>Copied Snippet</Trans>
                    ) : (
                      <Trans>Copy Embed Script</Trans>
                    )}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  <Trans>
                    The launcher inherits your workspace brand color, launcher text, and page
                    visibility rules automatically. Optional overrides:{' '}
                    <code className="font-mono">data-brand-color="#2563EB"</code>,{' '}
                    <code className="font-mono">data-launcher-text="Talk to us"</code>,{' '}
                    <code className="font-mono">data-locale="fr"</code>,{' '}
                    <code className="font-mono">data-hide-launcher="true"</code>.
                  </Trans>
                </p>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </PageContent>
    </PageShell>
  )
}
