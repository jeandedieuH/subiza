import {
  type AiPlaygroundInput,
  type AiPlaygroundResult,
  copilotDraftOutputSchema,
  routerOutputSchema,
  supportAgentOutputSchema,
  type WorkspaceAiConfig
} from '@subiza/shared'
import {
  aiSdkStructuredGenerator,
  generateWithFallback,
  type StructuredGenerator
} from './generation'
import type { ModelPricePerMillion } from './pricing'

export async function runAiPlaygroundTest({
  workspaceAiConfig,
  input,
  pricingOverrides,
  generate = aiSdkStructuredGenerator
}: {
  workspaceAiConfig: WorkspaceAiConfig
  input: AiPlaygroundInput
  pricingOverrides?: Record<string, ModelPricePerMillion> | undefined
  generate?: StructuredGenerator | undefined
}): Promise<AiPlaygroundResult> {
  const candidateModelRefs = [input.modelRef, ...input.fallbackModelRefs]
  const startedAt = Date.now()
  const systemPrefix = input.systemPrompt.trim()
    ? `You are testing Subiza AI structured output contracts.\n${input.systemPrompt.trim()}`
    : 'You are testing Subiza AI structured output contracts. Return strictly valid JSON matching the schema.'

  const knowledgeBlock = input.knowledgeExcerpt.trim()
    ? `<knowledge_snippets>\n<snippet index="1" chunkId="playground_chunk_1" articleId="playground_article_1" title="Sample KB Article">\n${input.knowledgeExcerpt.trim()}\n</snippet>\n</knowledge_snippets>`
    : '<knowledge_snippets><snippet status="none">No snippet provided.</snippet></knowledge_snippets>'

  const prompt = `<customer_message>\n${input.customerMessage}\n</customer_message>\n${knowledgeBlock}`

  try {
    if (input.mode === 'router') {
      const result = await generateWithFallback({
        workspaceAiConfig,
        candidateModelRefs,
        schema: routerOutputSchema,
        schemaName: 'router_output',
        system: `${systemPrefix}\nClassify the customer message for routing.`,
        prompt,
        temperature: input.temperature,
        maxOutputTokens: input.maxOutputTokens,
        pricingOverrides,
        billingSource: 'managed',
        generate
      })
      return {
        ok: true,
        modelUsed: result.modelRef,
        fallbackUsed: Boolean(result.usage.fallbackUsed),
        latencyMs: result.latencyMs,
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
        cachedTokens: result.usage.cachedTokens,
        estimatedCostUsd: result.usage.estimatedCostUsd,
        output: result.object,
        error: null
      }
    }

    if (input.mode === 'copilot') {
      const result = await generateWithFallback({
        workspaceAiConfig,
        candidateModelRefs,
        schema: copilotDraftOutputSchema,
        schemaName: 'copilot_draft_output',
        system: `${systemPrefix}\nProduce an editable draft reply with 3 internalSummary bullets.`,
        prompt,
        temperature: input.temperature,
        maxOutputTokens: input.maxOutputTokens,
        pricingOverrides,
        billingSource: 'managed',
        generate
      })
      return {
        ok: true,
        modelUsed: result.modelRef,
        fallbackUsed: Boolean(result.usage.fallbackUsed),
        latencyMs: result.latencyMs,
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
        cachedTokens: result.usage.cachedTokens,
        estimatedCostUsd: result.usage.estimatedCostUsd,
        output: result.object,
        error: null
      }
    }

    const result = await generateWithFallback({
      workspaceAiConfig,
      candidateModelRefs,
      schema: supportAgentOutputSchema,
      schemaName: 'support_agent_output',
      system: `${systemPrefix}\nProduce a grounded support response matching support_agent_output.`,
      prompt,
      temperature: input.temperature,
      maxOutputTokens: input.maxOutputTokens,
      pricingOverrides,
      billingSource: 'managed',
      generate
    })
    return {
      ok: true,
      modelUsed: result.modelRef,
      fallbackUsed: Boolean(result.usage.fallbackUsed),
      latencyMs: result.latencyMs,
      inputTokens: result.usage.inputTokens,
      outputTokens: result.usage.outputTokens,
      cachedTokens: result.usage.cachedTokens,
      estimatedCostUsd: result.usage.estimatedCostUsd,
      output: result.object,
      error: null
    }
  } catch (error) {
    return {
      ok: false,
      modelUsed: input.modelRef,
      fallbackUsed: false,
      latencyMs: Date.now() - startedAt,
      inputTokens: 0,
      outputTokens: 0,
      cachedTokens: 0,
      estimatedCostUsd: null,
      output: null,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}
