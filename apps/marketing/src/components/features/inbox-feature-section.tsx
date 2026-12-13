import { Lock, UserRoundCheck } from 'lucide-react'
import { SectionShell } from '@/components/layout/section-shell'

export function InboxFeatureSection() {
  return (
    <SectionShell
      id="inbox"
      title="A shared inbox that carries the whole story."
      description="Assignment, private notes, presence, and customer context sit beside the conversation instead of in another tool."
    >
      <div className="grid items-center gap-8 lg:grid-cols-[0.85fr_1.15fr]">
        <div className="space-y-5">
          <div className="border-t fine-rule pt-5">
            <h3 className="text-xl font-semibold">Assign without forwarding</h3>
            <p className="mt-2 leading-relaxed text-muted-foreground">
              Give the conversation an owner while everyone can still see prior messages and the
              customer’s history.
            </p>
          </div>
          <div className="border-t fine-rule pt-5">
            <h3 className="text-xl font-semibold">Write notes customers never see</h3>
            <p className="mt-2 leading-relaxed text-muted-foreground">
              Mention a teammate privately, then send a public reply when the answer is ready.
            </p>
          </div>
          <div className="border-t fine-rule pt-5">
            <h3 className="text-xl font-semibold">Know who is already helping</h3>
            <p className="mt-2 leading-relaxed text-muted-foreground">
              Viewing and typing presence prevents two well-meaning teammates from sending different
              answers.
            </p>
          </div>
        </div>

        <div className="rounded-[30px] border fine-rule bg-card p-4 shadow-[0_30px_70px_-42px_rgb(21_47_41/0.55)] sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b fine-rule pb-4">
            <div className="flex items-center gap-3">
              <img src="/images/david.webp" alt="" className="size-11 rounded-full" />
              <div>
                <p className="font-semibold">David Park</p>
                <p className="text-sm text-muted-foreground">Can I change my delivery address?</p>
              </div>
            </div>
            <span className="rounded-full bg-leaf px-3 py-1.5 text-xs font-semibold text-foreground dark:bg-leaf/35">
              Priya is viewing
            </span>
          </div>

          <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_220px]">
            <div className="space-y-3">
              <div className="max-w-[90%] rounded-2xl rounded-tl-sm bg-muted p-4 text-sm leading-relaxed">
                Can I change my delivery address? Order #A-1042 has not shipped yet.
              </div>
              <div className="ml-auto max-w-[90%] rounded-2xl rounded-tr-sm border border-primary/45 bg-primary-subtle p-4 text-sm leading-relaxed">
                <span className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-primary-text">
                  <Lock aria-hidden="true" className="size-3.5" /> Private note
                </span>
                Confirm the office address first. The order is still pending, so operations can
                update it.
              </div>
              <div className="rounded-2xl border fine-rule p-3">
                <p className="text-sm text-muted-foreground">Reply as Priya…</p>
              </div>
            </div>
            <aside className="rounded-2xl bg-accent/70 p-4 dark:bg-accent/35">
              <p className="flex items-center gap-2 text-sm font-semibold">
                <UserRoundCheck aria-hidden="true" className="size-4 text-primary-text" /> Customer
                context
              </p>
              <dl className="mt-4 space-y-3 text-sm">
                <div>
                  <dt className="text-muted-foreground">Order</dt>
                  <dd className="font-medium">#A-1042 · pending</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Assigned</dt>
                  <dd className="font-medium">Priya · operations</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Previous conversations</dt>
                  <dd className="font-medium">2 in the last month</dd>
                </div>
              </dl>
            </aside>
          </div>
        </div>
      </div>
    </SectionShell>
  )
}
