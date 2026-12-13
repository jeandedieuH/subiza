import { AiMcpPlayground } from '@/components/demos/ai-mcp-playground'
import { SectionShell } from '@/components/layout/section-shell'

export function AiMcpFeatureSection() {
  return (
    <SectionShell
      id="ai-mcp"
      withTopBorder
      className="bg-leaf/45 dark:bg-leaf/20"
      title="AI prepares the answer. Your team approves the action."
      description="Use AI for drafts, grounded answers, and repetitive work while keeping sensitive actions reviewable and bounded."
    >
      <AiMcpPlayground />
      <div className="mt-6 grid gap-4 md:grid-cols-3">
        <div className="rounded-2xl border fine-rule bg-card p-5">
          <h3 className="font-semibold">Human approval</h3>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Refunds, account changes, and other sensitive steps can pause for a person.
          </p>
        </div>
        <div className="rounded-2xl border fine-rule bg-card p-5">
          <h3 className="font-semibold">Visible sources</h3>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Answers can cite the help material used so teammates understand the suggestion.
          </p>
        </div>
        <div className="rounded-2xl border fine-rule bg-card p-5">
          <h3 className="font-semibold">Cost controls</h3>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Use included Cloud credits or your own provider keys depending on plan and setup.
          </p>
        </div>
      </div>
    </SectionShell>
  )
}
