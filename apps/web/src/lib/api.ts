import type {
  CreateTeamInput,
  InitializeSetupInput,
  SetupStatusResponse,
  TeamSummary,
  WorkspaceSummary
} from '@subiza/shared'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers
    }
  })

  const payload = (await response.json().catch(() => null)) as {
    error?: string
    message?: string
  } | null

  if (!response.ok) {
    throw new ApiError(
      response.status,
      payload?.error ?? payload?.message ?? `Request failed (${response.status})`
    )
  }

  return payload as T
}

export function fetchSetupStatus(): Promise<SetupStatusResponse> {
  return requestJson<SetupStatusResponse>('/api/v1/setup/status')
}

export function initializeInstance(
  input: InitializeSetupInput
): Promise<{ workspace: { id: string; slug: string; name: string } }> {
  return requestJson('/api/v1/setup/initialize', {
    method: 'POST',
    body: JSON.stringify(input)
  })
}

export function fetchWorkspaces(): Promise<{ workspaces: WorkspaceSummary[] }> {
  return requestJson('/api/v1/workspaces')
}

export function fetchTeams(workspaceId: string): Promise<{ teams: TeamSummary[] }> {
  return requestJson(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/teams`)
}

export function createTeam(input: {
  workspaceId: string
  data: CreateTeamInput
}): Promise<{ team: TeamSummary }> {
  return requestJson(`/api/v1/workspaces/${encodeURIComponent(input.workspaceId)}/teams`, {
    method: 'POST',
    body: JSON.stringify(input.data)
  })
}
