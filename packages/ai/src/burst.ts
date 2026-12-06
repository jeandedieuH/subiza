/**
 * Computes pg-boss job options for coalescing rapid customer message bursts
 * into a single coherent AI turn.
 */
export function buildBurstCoalesceOptions({
  conversationId,
  burstDebounceMs,
  immediate = false
}: {
  conversationId: string
  burstDebounceMs?: number | undefined
  immediate?: boolean | undefined
}): { singletonKey: string; startAfter: number } {
  const singletonKey = `ai-turn:${conversationId}`
  if (immediate || !burstDebounceMs || burstDebounceMs <= 0) {
    return { singletonKey, startAfter: 0 }
  }
  return {
    singletonKey,
    startAfter: Math.max(1, Math.ceil(burstDebounceMs / 1000))
  }
}
