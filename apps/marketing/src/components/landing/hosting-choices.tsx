import { Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { CloudLink } from '@/components/layout/cloud-link'
import { buttonVariants } from '@/components/ui/button'
import { HOSTING_CHOICES } from '@/content/landing'
import { cn } from '@/lib/utils'

export function HostingChoices() {
  return (
    <section className="border-t fine-rule py-16 sm:py-24">
      <div className="wrap">
        <div className="max-w-2xl">
          <h2 className="section-title">Where will your team work?</h2>
          <p className="lede mt-4">
            Choose a managed workspace or keep the open core close to your own infrastructure.
          </p>
        </div>

        <div className="mt-10 border-t fine-rule">
          {HOSTING_CHOICES.map((choice) => (
            <div
              key={choice.name}
              className="grid gap-4 border-b fine-rule py-7 md:grid-cols-[180px_1fr_auto] md:items-center"
            >
              <h3 className="text-lg font-semibold">{choice.name}</h3>
              <div>
                <p className="text-xl font-semibold tracking-[-0.02em]">{choice.title}</p>
                <p className="mt-1.5 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
                  {choice.description}
                </p>
              </div>
              {choice.href === 'signup' ? (
                <CloudLink size="md" />
              ) : (
                <Link
                  to={choice.href}
                  className={cn(buttonVariants({ variant: 'secondary', size: 'md' }), 'w-fit')}
                >
                  {choice.cta}
                  <ArrowRight aria-hidden="true" className="size-4" />
                </Link>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
