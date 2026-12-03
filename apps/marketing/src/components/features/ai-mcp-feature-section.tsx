import { AiMcpPlayground } from '@/components/demos/ai-mcp-playground'
import { SectionShell } from '@/components/layout/section-shell'

const AI_SPECS = [
  {
    title: 'Dimension-Agnostic halfvec Vectors',
    description:
      'Switch freely between OpenAI (1536d), Gemini (768d), or 3072d embeddings with zero-downtime pg-boss dual-write atomic swaps.'
  },
  {
    title: '3-Tier BYOK Model Routing',
    description:
      'Route fast intent triage to Router models, grounded RAG answers to Agent models, and deep drafts to Copilot models across 5+ providers.'
  },
  {
    title: 'Confidence & Sentiment Escalation',
    description:
      'Low confidence (< 0.75), negative sentiment, or missing citations auto-handoff to human agents with a pinned 3-bullet internal summary.'
  }
] as const

export function AiMcpFeatureSection() {
  return (
    <SectionShell
      id="ai-mcp"
      withTopBorder
      withGrid
      eyebrow="03 · BYOK AI, HYBRID RAG & MCP"
      title="Grounded answers and bounded MCP tool execution with $0 markup."
      description="Combine pgvector halfvec cosine similarity with tsvector + pg_trgm lexical fusion under 20 ms, plus Streamable HTTP/SSE MCP tool guardrails."
    >
      <AiMcpPlayground />

      <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-3">
        {AI_SPECS.map((spec) => (
          <div key={spec.title} className="rounded-xl border border-border bg-card p-5">
            <h3 className="text-base font-semibold tracking-tight text-foreground">{spec.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{spec.description}</p>
          </div>
        ))}
      </div>
    </SectionShell>
  )
}
