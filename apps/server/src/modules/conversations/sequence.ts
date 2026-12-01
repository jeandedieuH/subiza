import { type DbTransaction, sql, workspaceSequences } from '@subiza/db'

/**
 * Atomically increments and returns the workspace-monotonic sequence number
 * used for timeline event ordering and WebSocket gap-fill catch-up.
 */
export async function allocateWorkspaceSeq({
  tx,
  workspaceId
}: {
  tx: DbTransaction
  workspaceId: string
}): Promise<number> {
  const [row] = await tx
    .insert(workspaceSequences)
    .values({ workspaceId, lastSeq: 1 })
    .onConflictDoUpdate({
      target: workspaceSequences.workspaceId,
      set: {
        lastSeq: sql`${workspaceSequences.lastSeq} + 1`
      }
    })
    .returning({ lastSeq: workspaceSequences.lastSeq })

  if (!row) {
    throw new Error('Failed to allocate workspace sequence number')
  }
  return Number(row.lastSeq)
}
