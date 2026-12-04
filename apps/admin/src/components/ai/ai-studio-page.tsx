import { Cpu, FlaskConical, KeyRound, Route, ShieldAlert } from 'lucide-react'
import { GuardrailsTab } from '@/components/ai/guardrails-tab'
import { ModelsTab } from '@/components/ai/models-tab'
import { PlaygroundTab } from '@/components/ai/playground-tab'
import { ProvidersTab } from '@/components/ai/providers-tab'
import { RoutingTab } from '@/components/ai/routing-tab'
import { Badge } from '@/components/ui/badge'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

export function AiStudioPage() {
  return (
    <PageShell>
      <PageHeader
        title="AI Engine Studio"
        description="Manage Vercel AI Gateway credentials, per-plan model routing, fallbacks, pricing, and live structured testing."
        badge={
          <Badge dot pill tone="accent">
            Vercel AI SDK v7
          </Badge>
        }
      />

      <PageContent maxWidth="xl">
        <Tabs defaultValue="routing">
          <TabsList>
            <TabsTrigger value="routing" icon={<Route className="h-3.5 w-3.5" />}>
              Routing Matrix
            </TabsTrigger>
            <TabsTrigger value="providers" icon={<KeyRound className="h-3.5 w-3.5" />}>
              Gateway &amp; Providers
            </TabsTrigger>
            <TabsTrigger value="models" icon={<Cpu className="h-3.5 w-3.5" />}>
              Model Catalog
            </TabsTrigger>
            <TabsTrigger value="playground" icon={<FlaskConical className="h-3.5 w-3.5" />}>
              Live Playground
            </TabsTrigger>
            <TabsTrigger value="guardrails" icon={<ShieldAlert className="h-3.5 w-3.5" />}>
              Quotas &amp; Kill Switch
            </TabsTrigger>
          </TabsList>

          <TabsContent value="routing">
            <RoutingTab />
          </TabsContent>
          <TabsContent value="providers">
            <ProvidersTab />
          </TabsContent>
          <TabsContent value="models">
            <ModelsTab />
          </TabsContent>
          <TabsContent value="playground">
            <PlaygroundTab />
          </TabsContent>
          <TabsContent value="guardrails">
            <GuardrailsTab />
          </TabsContent>
        </Tabs>
      </PageContent>
    </PageShell>
  )
}
