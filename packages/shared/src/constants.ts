export const WORKSPACE_ROLES = {
  owner: 'owner',
  admin: 'admin',
  agent: 'agent',
  viewer: 'viewer'
} as const

export type WorkspaceRole = (typeof WORKSPACE_ROLES)[keyof typeof WORKSPACE_ROLES]

export const WORKSPACE_ROLE_VALUES = ['owner', 'admin', 'agent', 'viewer'] as const

const ROLE_RANK: Record<WorkspaceRole, number> = {
  viewer: 1,
  agent: 2,
  admin: 3,
  owner: 4
}

export interface RoleCheckInput {
  role: WorkspaceRole
  required: WorkspaceRole
}

export function hasMinimumRole({ role, required }: RoleCheckInput): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[required]
}

export const PRESENCE_STATUSES = {
  online: 'online',
  away: 'away',
  offline: 'offline'
} as const

export type PresenceStatus = (typeof PRESENCE_STATUSES)[keyof typeof PRESENCE_STATUSES]

export const TEAM_ROUTING_MODES = {
  manual: 'manual',
  roundRobin: 'round_robin',
  loadBalanced: 'load_balanced'
} as const

export type TeamRoutingMode = (typeof TEAM_ROUTING_MODES)[keyof typeof TEAM_ROUTING_MODES]

export const TEAM_ROUTING_MODE_VALUES = ['manual', 'round_robin', 'load_balanced'] as const
