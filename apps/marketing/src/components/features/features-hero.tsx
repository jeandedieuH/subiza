import { CloudLink } from '@/components/layout/cloud-link'

export function FeaturesHero() {
  return (
    <section className="border-b fine-rule py-14 sm:py-20">
      <div className="wrap grid items-center gap-10 lg:grid-cols-[1.05fr_0.75fr] lg:gap-16">
        <div>
          <h1 className="display">
            From the first question to the <em>final reply.</em>
          </h1>
          <p className="lede mt-6 max-w-xl">
            Follow a customer question through assignment, private notes, AI review, publishing, and
            measurement—without losing the person inside the process.
          </p>
          <div className="mt-8">
            <CloudLink />
          </div>
        </div>

        <div className="relative">
          <div className="overflow-hidden rounded-[36px] shadow-[0_30px_70px_-40px_rgb(21_47_41/0.55)]">
            <img
              src="/images/workspace.webp"
              srcSet="/images/workspace-640w.webp 640w, /images/workspace.webp 880w"
              sizes="(max-width: 1024px) 90vw, 430px"
              alt="A smiling person working beside a bright window"
              className="aspect-[5/6] w-full object-cover object-[center_40%]"
              loading="eager"
            />
          </div>
          <div className="absolute right-4 bottom-4 left-4 rounded-3xl border border-white/55 bg-white/88 p-4 shadow-lg backdrop-blur dark:border-border dark:bg-card/90">
            <p className="text-sm font-semibold">Delivery address updated</p>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Priya checked the order, confirmed the new address with David, and replied before it
              shipped.
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}
