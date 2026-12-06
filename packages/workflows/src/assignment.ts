import type { AssignmentDistributionMode, PresenceStatus } from '@subiza/shared'

export interface AssignmentCandidate {
  userId: string
  presenceStatus: PresenceStatus
  maxConcurrentChats: number
  activeOpenCount: number
  recentAssignmentsCount: number
}

export interface SelectNextAssigneeInput {
  candidates: AssignmentCandidate[]
  distributionMode: AssignmentDistributionMode
  respectPresence: boolean
  respectCapacity: boolean
  fairAssignCap?: number | null
  lastAssignedUserId?: string | null
}

/**
 * Pure deterministic assignee selector for Assignment Policies v2.
 * Callers must hold transactional locks on candidate workspace_members rows
 * so concurrent assignments cannot exceed `maxConcurrentChats` or `fairAssignCap`.
 */
export function selectNextAssignee({
  candidates,
  distributionMode,
  respectPresence,
  respectCapacity,
  fairAssignCap,
  lastAssignedUserId
}: SelectNextAssigneeInput): AssignmentCandidate | null {
  const eligible = candidates
    .filter((candidate) => {
      if (respectPresence && candidate.presenceStatus !== 'online') return false
      if (respectCapacity && candidate.activeOpenCount >= candidate.maxConcurrentChats) return false
      if (
        fairAssignCap !== null &&
        fairAssignCap !== undefined &&
        fairAssignCap > 0 &&
        candidate.recentAssignmentsCount >= fairAssignCap
      ) {
        return false
      }
      return true
    })
    .sort((a, b) => a.userId.localeCompare(b.userId))

  if (eligible.length === 0) return null

  if (distributionMode === 'balanced') {
    return eligible.reduce((best, current) => {
      if (current.activeOpenCount < best.activeOpenCount) return current
      if (
        current.activeOpenCount === best.activeOpenCount &&
        current.recentAssignmentsCount < best.recentAssignmentsCount
      ) {
        return current
      }
      return best
    })
  }

  // Round-robin: pick the first eligible candidate strictly after lastAssignedUserId, wrapping around.
  if (lastAssignedUserId) {
    const nextAfter = eligible.find((candidate) => candidate.userId > lastAssignedUserId)
    if (nextAfter) return nextAfter
  }

  return eligible[0] ?? null
}
