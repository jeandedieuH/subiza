import { createFileRoute } from '@tanstack/react-router'
import { ArrowRight, KeyRound, LockKeyhole, Route as RouteIcon, UsersRound } from 'lucide-react'
import { CloudLink } from '@/components/layout/cloud-link'
import { Button } from '@/components/ui/button'
import { buildPageHead } from '@/lib/seo'
import { useModalStore } from '@/stores/modal-store'

export const Route = createFileRoute('/enterprise')({
  head: () =>
    buildPageHead({
      title: 'Enterprise customer support — Subiza',
      description:
        'Discuss Cloud or self-hosted Enterprise for single sign-on, custom roles, private help centers, and careful rollout planning.',
      path: '/enterprise'
    }),
  component: EnterprisePage
})

const capabilities = [
  {
    icon: KeyRound,
    title: 'Single sign-on',
    body: 'Connect SAML or OIDC so teammates use the identity provider your organization already manages.'
  },
  {
    icon: UsersRound,
    title: 'Custom roles',
    body: 'Match access to responsibility instead of forcing every teammate into the same broad permissions.'
  },
  {
    icon: LockKeyhole,
    title: 'Private help centers',
    body: 'Included starting on Scale, and supported on Enterprise rollouts to keep selected knowledge behind magic-link or agent access controls.'
  },
  {
    icon: RouteIcon,
    title: 'Rollout planning',
    body: 'Discuss migration, channel setup, training, and deployment order before your first customer conversation moves.'
  }
] as const

function EnterprisePage() {
  const openContactModal = useModalStore((state) => state.openContactModal)

  return (
    <>
      <section className="border-b fine-rule py-16 sm:py-24">
        <div className="wrap grid items-center gap-12 lg:grid-cols-[1fr_0.82fr]">
          <div>
            <h1 className="display">
              Give every team the <em>right access.</em>
            </h1>
            <p className="lede mt-6 max-w-2xl">
              Give teammates access through your company sign-in. Decide who can manage settings,
              read private articles, and look after each inbox.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button
                size="lg"
                onClick={() =>
                  openContactModal({
                    interest: 'Subiza Cloud Enterprise',
                    source: 'enterprise-page'
                  })
                }
              >
                Talk to our team
                <ArrowRight aria-hidden="true" className="size-4" />
              </Button>
              <CloudLink variant="secondary" />
            </div>
          </div>

          <div className="relative">
            <div className="overflow-hidden rounded-[40px] shadow-[0_34px_80px_-42px_rgb(21_47_41/0.6)]">
              <img
                src="/images/team.webp"
                srcSet="/images/team-640w.webp 640w, /images/team.webp 1200w"
                sizes="(max-width: 1024px) 90vw, 520px"
                alt="Two coworkers discussing work together at a desk"
                className="aspect-[4/3] w-full object-cover"
                loading="eager"
              />
            </div>
          </div>
        </div>
      </section>

      <section className="py-16 sm:py-24">
        <div className="wrap">
          <h2 className="section-title">Access that reflects how support actually works.</h2>
          <div className="mt-10 border-t fine-rule">
            {capabilities.map((item) => (
              <article
                key={item.title}
                className="grid gap-3 border-b fine-rule py-6 md:grid-cols-[260px_1fr]"
              >
                <div className="flex items-center gap-3">
                  <span className="flex size-10 items-center justify-center rounded-full bg-primary-subtle text-primary-text">
                    <item.icon aria-hidden="true" className="size-5" />
                  </span>
                  <h3 className="text-xl font-semibold">{item.title}</h3>
                </div>
                <p className="max-w-3xl leading-relaxed text-muted-foreground">{item.body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="pb-16 sm:pb-24">
        <div className="wrap rounded-[32px] bg-ink p-7 text-[#fffdf8] sm:p-10">
          <div className="grid gap-8 lg:grid-cols-[0.9fr_1fr] lg:items-center">
            <div>
              <h2 className="section-title">Where would you like to run Subiza?</h2>
              <p className="mt-4 leading-relaxed text-[#d7e4dc]">
                Tell us how many people need access and what you want to move. We’ll help you plan
                the rollout.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() =>
                  openContactModal({
                    interest: 'Subiza Cloud Enterprise',
                    source: 'enterprise-cloud-choice'
                  })
                }
                className="min-h-28 cursor-pointer rounded-[22px] bg-white/9 p-5 text-left transition-colors hover:bg-white/14 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="block text-lg font-semibold">Cloud Enterprise</span>
                <span className="mt-2 block text-sm text-[#d7e4dc]">
                  Managed workspace with enterprise access discussion.
                </span>
              </button>
              <button
                type="button"
                onClick={() =>
                  openContactModal({
                    interest: 'Self-Hosted /ee License',
                    source: 'enterprise-selfhost-choice'
                  })
                }
                className="min-h-28 cursor-pointer rounded-[22px] bg-white/9 p-5 text-left transition-colors hover:bg-white/14 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="block text-lg font-semibold">Self-hosted Enterprise</span>
                <span className="mt-2 block text-sm text-[#d7e4dc]">
                  Enterprise access on infrastructure your team operates.
                </span>
              </button>
            </div>
          </div>
        </div>
      </section>
    </>
  )
}
