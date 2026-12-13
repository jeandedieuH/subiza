import { CheckCheck, CirclePlay } from 'lucide-react'
import { CloudLink } from '@/components/layout/cloud-link'
import { HERO_CONTENT } from '@/content/landing'

export function HeroSection() {
  return (
    <section className="relative overflow-hidden">
      <div className="wrap grid items-center gap-8 py-8 sm:gap-10 sm:py-14 lg:min-h-[clamp(640px,calc(100svh_-_190px),770px)] lg:grid-cols-[minmax(0,51fr)_minmax(0,46fr)] lg:gap-[5vw] lg:py-14">
        <div className="hero-enter max-w-162.5 pt-4 lg:pt-0">
          <h1 className="display home-title text-foreground">
            Customer support
            <br />
            that feels{' '}
            <em className="relative inline-block">
              human.
              <svg
                aria-hidden="true"
                viewBox="0 0 240 20"
                className="absolute top-[88%] left-0 w-full fill-primary"
              >
                <path d="M1 14Q89 -5 238 7Q244 10 232 12Q111 7 6 20Z" />
              </svg>
            </em>
          </h1>
          <p className="lede mt-6 max-w-118.75">{HERO_CONTENT.lead}</p>
          <div className="mt-8 flex flex-wrap items-center gap-3 max-sm:gap-1 max-sm:[&>a]:px-3 max-sm:[&>a]:text-sm">
            <CloudLink />
            <a
              href="#inbox-demo"
              className="inline-flex min-h-13 items-center gap-2 rounded-full px-4 text-[15px] font-semibold text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <CirclePlay aria-hidden="true" className="size-5 text-primary-text" />
              See it in action
            </a>
          </div>
          <p className="mt-5 text-sm leading-relaxed text-subtle-foreground">
            {HERO_CONTENT.finePrint}
          </p>
        </div>

        <div className="hero-enter-art relative mx-auto mb-12 h-[350px] w-full max-w-140 sm:mb-0 sm:h-117.5 lg:h-[clamp(440px,58svh,540px)] lg:max-w-none">
          <div
            aria-hidden="true"
            className="absolute -top-7 right-2 h-[82%] w-[72%] rounded-t-full rounded-b-4xl border-18 border-primary/75 border-b-0 border-l-0 opacity-90 dark:border-primary/55"
          />
          <svg
            aria-hidden="true"
            viewBox="0 0 130 90"
            className="absolute -top-2 left-[5%] z-10 w-24 fill-none stroke-primary stroke-5 stroke-linecap-round sm:left-[8%]"
          >
            <path d="M24 72C24 50 32 32 48 17" />
            <path d="M55 76C59 55 72 39 93 29" />
            <path d="M86 77c9-15 22-25 39-30" />
          </svg>

          <div className="relative z-2 h-full overflow-hidden rounded-t-[48%] rounded-b-4xl shadow-[0_32px_70px_-36px_rgb(21_47_41/0.55)]">
            <img
              src="/images/support.webp"
              srcSet="/images/support-640w.webp 640w, /images/support.webp 1200w"
              sizes="(max-width: 639px) 100vw, 840px"
              alt="A smiling support teammate working on a laptop"
              className="h-full w-full object-cover object-center"
              fetchPriority="high"
            />
          </div>

          <div className="hero-enter-bubble absolute bottom-[48px] left-0 z-3 w-[215px] rounded-[18px] bg-white p-3 sm:bottom-[23%] sm:w-61.25 sm:p-3.5 text-foreground shadow-[0_18px_38px_-18px_rgb(21_47_41/0.45)] sm:-left-[6%] dark:bg-card">
            <div className="flex items-start gap-2.5">
              <img src="/images/david.webp" alt="" className="size-9 shrink-0 rounded-full" />
              <div className="min-w-0">
                <p className="text-[13px] font-medium leading-snug sm:text-sm">
                  Can I change my delivery address?
                </p>
                <p className="mt-1 text-xs text-muted-foreground">10:24 AM</p>
              </div>
            </div>
          </div>

          <div className="hero-enter-bubble-late absolute right-0 -bottom-12 z-3 w-[230px] rounded-[18px] bg-ink p-3 sm:bottom-[5%] sm:w-62.5 sm:p-3.5 text-[#fffdf8] shadow-[0_18px_38px_-18px_rgb(21_47_41/0.6)] sm:-right-[4%]">
            <p className="text-[13px] font-medium leading-snug sm:text-sm">
              Of course! Where should we send it?
            </p>
            <div className="mt-2 flex items-center justify-end gap-1.5 text-xs text-[#d8e6dd]">
              <span>10:25 AM</span>
              <CheckCheck aria-hidden="true" className="size-3.5" />
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
