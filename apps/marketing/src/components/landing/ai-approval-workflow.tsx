import { CheckCheck, ShieldCheck } from 'lucide-react'

export function AiApprovalWorkflow() {
  return (
    <div className="rounded-[24px] border fine-rule bg-card p-5 shadow-[0_24px_55px_-38px_rgb(21_47_41/0.55)]">
      <div className="flex items-center justify-between gap-3 border-b fine-rule pb-4">
        <div>
          <p className="text-sm font-semibold">Suggested refund</p>
          <p className="mt-1 text-xs text-muted-foreground">Elena Vance · duplicate charge</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-subtle px-3 py-1 text-xs font-semibold text-primary-text">
          <ShieldCheck aria-hidden="true" className="size-3.5" />
          Needs approval
        </span>
      </div>
      <div className="mt-4 rounded-2xl bg-accent/75 p-4">
        <p className="text-sm leading-relaxed">
          I found two identical charges for invoice #INV-4092. I can refund the duplicate
          <span className="font-semibold"> $48.00</span> after your approval.
        </p>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <a
          href="#inbox-demo"
          className="inline-flex min-h-11 items-center rounded-full bg-ink px-4 text-sm font-semibold text-white"
        >
          Try reviewing a refund
        </a>
        <span className="text-sm text-muted-foreground">
          A teammate can approve, adjust, or decline it.
        </span>
      </div>
      <div className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
        <CheckCheck aria-hidden="true" className="size-4 text-primary-text" />
        Nothing runs until a teammate chooses.
      </div>
    </div>
  )
}
