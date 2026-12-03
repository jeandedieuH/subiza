import type { DeploymentMode } from '@subiza/shared'
import { Bot, CheckCircle2, FileText, ShieldCheck, Sparkles, Terminal } from 'lucide-react'
import { BrandLogo } from '@/components/brand/brand-logo'
import { Badge } from '@/components/ui/badge'

export type AuthVariant = 'login' | 'signup' | 'verify' | 'invite' | 'setup'

interface VariantCopy {
  eyebrow: string
  headline: string
  subtitle: string
}

const VARIANT_COPY: Record<AuthVariant, VariantCopy> = {
  login: {
    eyebrow: 'Subiza Operations Console',
    headline: 'Customer support built for speed and transparency.',
    subtitle:
      'Triage live queues, audit every AI citation, and approve MCP tool actions from one keyboard-first inbox.'
  },
  signup: {
    eyebrow: 'Launch in seconds',
    headline: 'Your AI-native support workspace, without the seat tax.',
    subtitle:
      'Flat workspace pricing, grounded RAG answers with zero hallucinated citations, and full control over your models.'
  },
  verify: {
    eyebrow: 'Account Security',
    headline: 'One click to verify and launch your workspace.',
    subtitle:
      'We verify every workspace owner address before provisioning isolated PostgreSQL row-level security.'
  },
  invite: {
    eyebrow: 'Workspace Invitation',
    headline: 'Collaborate across live queues and AI drafts.',
    subtitle:
      'Join your team in Subiza with role-scoped permissions, shared internal notes, and real-time SLA tracking.'
  },
  setup: {
    eyebrow: 'First-Run Provisioning',
    headline: 'Self-hosted precision, ready in under three minutes.',
    subtitle:
      'Initialize your primary owner credentials and seal your first RLS-isolated workspace with Argon2id and AES-256-GCM.'
  }
}

function getModeLabel(deploymentMode?: DeploymentMode): string {
  if (deploymentMode === 'cloud') return 'SUBIZA CLOUD'
  if (deploymentMode === 'self-hosted') return 'SELF-HOSTED'
  return 'SUPPORT WORKSPACE'
}

export interface AuthShowcasePanelProps {
  variant: AuthVariant
  deploymentMode?: DeploymentMode | undefined
}

/**
 * Desktop editorial & live product preview column paired with the auth card.
 */
export function AuthShowcasePanel({ variant, deploymentMode }: AuthShowcasePanelProps) {
  const copy = VARIANT_COPY[variant]

  return (
    <aside
      aria-label="Subiza platform highlights"
      className="relative hidden flex-col justify-between overflow-hidden border-r border-border/80 bg-card/60 p-10 lg:flex xl:p-12"
    >
      {/* Subtle architectural grid and warm gold radial aura */}
      <div
        aria-hidden="true"
        className="surface-grid pointer-events-none absolute inset-0 opacity-55 [mask-image:radial-gradient(ellipse_90%_75%_at_30%_25%,#000_30%,transparent_100%)]"
      />
      <div aria-hidden="true" className="gold-aura pointer-events-none absolute inset-0" />

      {/* Top lockup + deployment environment badge */}
      <div className="relative z-10 flex items-center justify-between gap-4">
        <BrandLogo className="h-7 w-auto" />
        <Badge tone="neutral" className="bg-background/80 tracking-wider backdrop-blur-sm">
          {getModeLabel(deploymentMode)}
        </Badge>
      </div>

      {/* Editorial headline + miniature interactive-style AI inbox & MCP preview */}
      <div className="relative z-10 my-auto space-y-7 py-8">
        <div className="space-y-3">
          <p className="font-mono type-caption font-medium uppercase tracking-[0.12em] text-primary-text">
            {copy.eyebrow}
          </p>
          <h2 className="max-w-lg text-3xl font-semibold leading-[1.12] tracking-[-0.035em] text-foreground xl:text-[2.125rem]">
            {copy.headline}
          </h2>
          <p className="max-w-md text-sm leading-relaxed text-muted-foreground">{copy.subtitle}</p>
        </div>

        {/* Miniature Subiza AI Inbox & MCP Preview Card */}
        <div className="relative max-w-lg rounded-xl border border-border/90 bg-background/90 p-4 shadow-lg backdrop-blur-sm">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/45 to-transparent"
          />

          {/* Window chrome header */}
          <div className="mb-3.5 flex items-center justify-between gap-2 border-b border-border/70 pb-2.5">
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1" aria-hidden="true">
                <span className="h-2 w-2 rounded-full bg-border" />
                <span className="h-2 w-2 rounded-full bg-border" />
                <span className="h-2 w-2 rounded-full bg-border" />
              </div>
              <span className="font-mono type-caption text-muted-foreground">
                #4821 · Billing &amp; Refunds
              </span>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success-subtle px-2 py-0.5 font-mono type-micro font-medium text-success">
              <span className="h-1.5 w-1.5 rounded-full bg-success" aria-hidden="true" />
              Autonomous · 18ms
            </span>
          </div>

          <div className="space-y-3">
            {/* Customer message */}
            <div className="flex items-start gap-2.5">
              <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border bg-muted font-mono type-micro font-medium text-foreground">
                MC
              </div>
              <div className="rounded-lg rounded-tl-sm border border-border bg-card px-3 py-2 text-xs text-foreground">
                Hi — can I get a refund on order <span className="font-mono">#8841</span>?
              </div>
            </div>

            {/* Grounded AI reply */}
            <div className="rounded-lg border border-primary/30 bg-primary-subtle/40 p-3">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono type-caption font-medium text-primary-text">
                  <Bot className="h-3.5 w-3.5" aria-hidden="true" />
                  Subiza AI
                </span>
                <span className="inline-flex items-center gap-1 font-mono type-micro text-muted-foreground">
                  <Sparkles className="h-3 w-3 text-primary-text" aria-hidden="true" />
                  96% confidence
                </span>
              </div>
              <p className="text-xs leading-relaxed text-foreground/90">
                Verified eligibility under our 30-day window. I can issue a full refund to your
                original payment method now.
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded border border-border bg-background/80 px-1.5 py-0.5 font-mono type-micro text-muted-foreground">
                  <FileText className="h-2.5 w-2.5 text-primary-text" aria-hidden="true" />
                  [1] Refund Policy
                </span>
              </div>
            </div>

            {/* MCP Tool action row */}
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border/80 bg-muted/50 px-3 py-2">
              <div className="flex items-center gap-2 font-mono type-caption text-foreground">
                <Terminal className="h-3.5 w-3.5 text-primary-text" aria-hidden="true" />
                <span>MCP · refund_order</span>
              </div>
              <span className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary-subtle px-2 py-0.5 font-mono type-micro font-medium text-primary-text">
                <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
                Approval ready
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom security & performance spec strip */}
      <div className="relative z-10 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border/70 pt-5 font-mono type-caption text-subtle-foreground">
        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
          <ShieldCheck className="h-3.5 w-3.5 text-primary-text" aria-hidden="true" />
          Argon2id + AES-256-GCM
        </span>
        <span aria-hidden="true">·</span>
        <span>PostgreSQL RLS</span>
        <span aria-hidden="true">·</span>
        <span>&lt; 15 KB Widget</span>
      </div>
    </aside>
  )
}
