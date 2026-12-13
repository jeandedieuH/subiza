import { createFileRoute } from '@tanstack/react-router'
import { ArrowRight, Check, DatabaseBackup, Server, ShieldCheck } from 'lucide-react'
import { DeveloperCodeTabs } from '@/components/demos/developer-code-tabs'
import { Button, buttonVariants } from '@/components/ui/button'
import { buildPageHead } from '@/lib/seo'
import { siteConfig } from '@/lib/site-config'
import { useModalStore } from '@/stores/modal-store'

export const Route = createFileRoute('/self-hosted')({
  head: () =>
    buildPageHead({
      title: 'Self-hosted customer support — Subiza',
      description:
        'Run the Apache-2.0 Subiza core on your own servers with unlimited agents and conversations, while keeping control of hosting, backups, updates, and AI provider costs.',
      path: '/self-hosted'
    }),
  component: SelfHostedPage
})

const guideUrl = `${siteConfig.githubUrl}/blob/main/deploy/SELFHOSTING.md`

function SelfHostedPage() {
  const openContactModal = useModalStore((state) => state.openContactModal)

  return (
    <>
      <section className="border-b fine-rule py-16 sm:py-24">
        <div className="wrap grid min-w-0 grid-cols-1 items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]">
          <div className="min-w-0">
            <h1 className="display">
              Your support inbox, <em>on your servers.</em>
            </h1>
            <p className="lede mt-6 max-w-2xl">
              Run Subiza on your own infrastructure. The Apache-2.0 core has no license fee, agent
              limit, or conversation cap.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a
                href={guideUrl}
                target="_blank"
                rel="noreferrer"
                className={buttonVariants({ size: 'lg' })}
              >
                Read the self-host guide
                <ArrowRight aria-hidden="true" className="size-4" />
              </a>
              <a
                href={siteConfig.githubUrl}
                target="_blank"
                rel="noreferrer"
                className={buttonVariants({ variant: 'secondary', size: 'lg' })}
              >
                View on GitHub
              </a>
            </div>
          </div>

          <div className="rounded-[32px] border fine-rule bg-card p-6 shadow-[0_30px_70px_-42px_rgb(21_47_41/0.55)]">
            <div className="flex items-center gap-3">
              <span className="flex size-11 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
                <Server aria-hidden="true" className="size-5" />
              </span>
              <div>
                <h2 className="text-xl font-semibold">A two-part deployment</h2>
                <p className="text-sm text-muted-foreground">
                  Run the app and database with Docker Compose.
                </p>
              </div>
            </div>
            <div className="mt-6 space-y-4">
              <div className="rounded-2xl bg-ink p-4 text-white">
                <p className="font-semibold">Subiza application</p>
                <p className="mt-1 text-sm text-[#d7e4dc]">
                  API, team inbox, widget assets, migrations, and background work.
                </p>
              </div>
              <div className="mx-auto h-8 w-px bg-border" aria-hidden="true" />
              <div className="rounded-2xl border fine-rule p-4">
                <p className="font-semibold">PostgreSQL 19 + pgvector</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  The durable system of record for conversations and knowledge.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="py-16 sm:py-24">
        <div className="wrap grid min-w-0 grid-cols-1 gap-10 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <h2 className="section-title">What your team manages.</h2>
            <p className="lede mt-4">Plan for hosting, maintenance, and any AI provider charges.</p>
            <div className="mt-7 space-y-4">
              {[
                {
                  icon: ShieldCheck,
                  text: 'Generate and protect your own encryption and session secrets.'
                },
                {
                  icon: DatabaseBackup,
                  text: 'Configure backups and test restores before upgrades.'
                },
                {
                  icon: Check,
                  text: 'Pin a production image version and review migrations before updating.'
                },
                {
                  icon: Check,
                  text: 'Provide SMTP, object storage, TLS, monitoring, and any AI provider keys.'
                }
              ].map((item) => (
                <div key={item.text} className="flex gap-3 border-t fine-rule pt-4">
                  <item.icon
                    aria-hidden="true"
                    className="mt-1 size-5 shrink-0 text-primary-text"
                  />
                  <p className="leading-relaxed text-muted-foreground">{item.text}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="min-w-0">
            <h2 className="mb-4 text-xl font-semibold">Deployment reference</h2>
            <DeveloperCodeTabs />
            <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
              Use the repository guide as the source of truth. Never copy example secrets into
              production; generate fresh random values for your deployment.
            </p>
          </div>
        </div>
      </section>

      <section className="border-t fine-rule py-16 sm:py-24">
        <div className="wrap grid min-w-0 grid-cols-1 items-center gap-8 rounded-[32px] bg-leaf p-7 dark:bg-leaf/25 sm:p-10 lg:grid-cols-[minmax(0,1fr)_auto]">
          <div>
            <h2 className="section-title">Need stronger access controls while self-hosting?</h2>
            <p className="lede mt-4 max-w-2xl">
              Talk with us about the self-hosted Enterprise option, including single sign-on and
              custom roles.
            </p>
          </div>
          <Button
            aria-label="Discuss self-hosted Enterprise"
            size="lg"
            onClick={() =>
              openContactModal({ interest: 'Self-Hosted /ee License', source: 'self-hosted-page' })
            }
          >
            Discuss Enterprise
            <ArrowRight aria-hidden="true" className="size-4" />
          </Button>
        </div>
      </section>
    </>
  )
}
