import type { PlanFeatureKey } from '@subiza/shared'
import { useQuery } from '@tanstack/react-query'
import { buildApiUrl } from '@/lib/api'

export interface WorkspaceEntitlementsDto {
  mode: 'cloud' | 'self_hosted'
  planTier: string
  eeEnabled: boolean
  isPlatformAdminExempt: boolean
  seatLimit: number | null
  seatsUsed: number
  pendingInvitations: number
  monthlyConversationLimit: number | null
  conversationsStarted: number
  overQuotaConversations: number
  features: Record<PlanFeatureKey, boolean>
}

export async function fetchWorkspaceEntitlements(
  workspaceId: string
): Promise<WorkspaceEntitlementsDto> {
  const res = await fetch(buildApiUrl(`/api/v1/workspaces/${workspaceId}/entitlements`), {
    credentials: 'include'
  })
  if (!res.ok) {
    throw new Error(`Failed to load workspace entitlements (${res.status})`)
  }
  return (await res.json()) as WorkspaceEntitlementsDto
}

/** Fetches effective plan tier, seat usage, quotas, and feature flags for the active workspace. */
export function useWorkspaceEntitlements(workspaceId: string | null | undefined) {
  const query = useQuery({
    queryKey: ['workspace-entitlements', workspaceId],
    queryFn: () => fetchWorkspaceEntitlements(workspaceId ?? ''),
    enabled: Boolean(workspaceId),
    staleTime: 30_000
  })

  const data = query.data ?? null

  function hasFeature(feature: PlanFeatureKey): boolean {
    if (!data) return true
    return data.features[feature] === true
  }

  return {
    ...query,
    entitlements: data,
    hasFeature,
    hasAiAccess: !data || data.features.aiByok || data.features.aiManaged,
    isCloud: data?.mode === 'cloud',
    isSelfHosted: data?.mode === 'self_hosted'
  }
}
