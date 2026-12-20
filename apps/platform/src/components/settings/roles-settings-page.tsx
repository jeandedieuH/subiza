import { msg } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import {
  CONVERSATION_CHANNEL_VALUES,
  CONVERSATION_SCOPE_VALUES,
  type ConversationScope,
  type CustomRoleDto,
  type CustomRolePermissionsInput
} from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Lock, Plus, ShieldCheck, Trash2, Users } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { i18n } from '@/i18n'
import { buildApiUrl, fetchWorkspaceMembers } from '@/lib/api'
import { useWorkspace } from '@/lib/workspace-context'
import { toast } from '@/stores/toast-store'

async function fetchRoles(workspaceId: string) {
  const res = await fetch(buildApiUrl(`/api/v1/workspaces/${workspaceId}/ee/roles`), {
    credentials: 'include'
  })
  if (res.status === 404) return { eeEnabled: false as const, roles: [] as CustomRoleDto[] }
  if (!res.ok) {
    const status = res.status
    throw new Error(i18n._(msg`Failed to load custom roles (${status})`))
  }
  const data = (await res.json()) as { roles: CustomRoleDto[] }
  return { eeEnabled: true as const, roles: data.roles }
}

const DEFAULT_PERMISSIONS: CustomRolePermissionsInput = {
  conversationScope: 'all',
  allowedChannelIds: [],
  contactsAccess: 'write',
  reportsAccess: true,
  kbAccess: 'write',
  workflowsAccess: false,
  channelsAccess: false,
  settingsAccess: false
}

export function RolesSettingsPage() {
  const { t } = useLingui()
  const { workspaceId } = useWorkspace()
  const queryClient = useQueryClient()

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [perms, setPerms] = useState<CustomRolePermissionsInput>(DEFAULT_PERMISSIONS)
  const [selectedUserId, setSelectedUserId] = useState('')
  const [selectedRoleId, setSelectedRoleId] = useState('')

  const rolesQuery = useQuery({
    queryKey: ['ee-roles', workspaceId],
    queryFn: () => fetchRoles(workspaceId ?? ''),
    enabled: Boolean(workspaceId)
  })

  const membersQuery = useQuery({
    queryKey: ['workspace-members', workspaceId],
    queryFn: () => fetchWorkspaceMembers(workspaceId ?? ''),
    enabled: Boolean(workspaceId)
  })

  const createRoleMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(buildApiUrl(`/api/v1/workspaces/${workspaceId}/ee/roles`), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || undefined,
          permissions: perms
        })
      })
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(err.error ?? t`Could not create custom role`)
      }
      return res.json()
    },
    onSuccess: async () => {
      setName('')
      setDescription('')
      setPerms(DEFAULT_PERMISSIONS)
      toast.success(t`Custom role created`)
      await queryClient.invalidateQueries({ queryKey: ['ee-roles', workspaceId] })
    },
    onError: (err) => toast.error(t`Failed to create role`, err.message)
  })

  const deleteRoleMutation = useMutation({
    mutationFn: async (roleId: string) => {
      const res = await fetch(buildApiUrl(`/api/v1/workspaces/${workspaceId}/ee/roles/${roleId}`), {
        method: 'DELETE',
        credentials: 'include'
      })
      if (!res.ok) throw new Error(t`Could not delete custom role`)
    },
    onSuccess: async () => {
      toast.success(t`Custom role deleted`)
      await queryClient.invalidateQueries({ queryKey: ['ee-roles', workspaceId] })
    }
  })

  const assignRoleMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(buildApiUrl(`/api/v1/workspaces/${workspaceId}/ee/roles/assign`), {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: selectedUserId,
          customRoleId: selectedRoleId || null
        })
      })
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string }
        throw new Error(err.error ?? t`Could not assign role`)
      }
      return res.json()
    },
    onSuccess: async () => {
      toast.success(t`Member role updated`)
      await queryClient.invalidateQueries({ queryKey: ['ee-roles', workspaceId] })
    },
    onError: (err) => toast.error(t`Role assignment failed`, err.message)
  })

  const eeEnabled = rolesQuery.data?.eeEnabled ?? true
  const roles = rolesQuery.data?.roles ?? []
  const members = membersQuery.data?.members ?? []

  return (
    <PageShell>
      <PageHeader
        title={t`Custom Roles & RBAC`}
        description={t`Define granular conversation visibility scopes, channel restrictions, and module permissions.`}
        badge={
          <Badge pill tone="accent">
            Enterprise /ee
          </Badge>
        }
      />

      <PageContent maxWidth="lg">
        {rolesQuery.isLoading ? (
          <Skeleton className="h-64 w-full rounded-xl" />
        ) : !eeEnabled ? (
          <EmptyState
            icon={<Lock className="h-4 w-4" />}
            title={t`Enterprise license required`}
            description={t`Custom RBAC roles are part of Subiza Enterprise (/ee). Set SUBIZA_LICENSE_KEY to enable this module.`}
          />
        ) : (
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Plus className="h-4 w-4 text-primary-text" />
                  <Trans>Create Custom Role</Trans>
                </CardTitle>
                <CardDescription>
                  <Trans>
                    Restrict agent visibility across REST search, inbox views, and WebSocket
                    streams.
                  </Trans>
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="role-name">
                      <Trans>Role Name</Trans>
                    </Label>
                    <Input
                      id="role-name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={t`Tier 1 Support`}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="role-scope">
                      <Trans>Conversation Scope</Trans>
                    </Label>
                    <Select
                      id="role-scope"
                      value={perms.conversationScope}
                      onChange={(e) =>
                        setPerms((p) => ({
                          ...p,
                          conversationScope: e.target.value as ConversationScope
                        }))
                      }
                    >
                      {CONVERSATION_SCOPE_VALUES.map((scope) => (
                        <option key={scope} value={scope}>
                          {scope}
                        </option>
                      ))}
                    </Select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="role-desc">
                    <Trans>Description</Trans>
                  </Label>
                  <Input
                    id="role-desc"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder={t`Can only access assigned conversations and read-only contacts`}
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="role-contacts">
                      <Trans>Contacts Access</Trans>
                    </Label>
                    <Select
                      id="role-contacts"
                      value={perms.contactsAccess}
                      onChange={(e) =>
                        setPerms((p) => ({
                          ...p,
                          contactsAccess: e.target.value as 'none' | 'read' | 'write'
                        }))
                      }
                    >
                      <option value="write">{t`Write`}</option>
                      <option value="read">{t`Read only`}</option>
                      <option value="none">{t`None`}</option>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="role-kb">
                      <Trans>Knowledge Base</Trans>
                    </Label>
                    <Select
                      id="role-kb"
                      value={perms.kbAccess}
                      onChange={(e) =>
                        setPerms((p) => ({
                          ...p,
                          kbAccess: e.target.value as 'none' | 'read' | 'write'
                        }))
                      }
                    >
                      <option value="write">{t`Write`}</option>
                      <option value="read">{t`Read only`}</option>
                      <option value="none">{t`None`}</option>
                    </Select>
                  </div>

                  <div className="flex items-end pb-2">
                    <label className="flex items-center gap-2 text-xs text-foreground">
                      <input
                        type="checkbox"
                        checked={perms.reportsAccess}
                        onChange={(e) =>
                          setPerms((p) => ({ ...p, reportsAccess: e.target.checked }))
                        }
                        className="accent-primary"
                      />
                      <Trans>Reports & Analytics access</Trans>
                    </label>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label>
                    <Trans>Allowed Channels (leave empty for all)</Trans>
                  </Label>
                  <div className="flex flex-wrap gap-2">
                    {CONVERSATION_CHANNEL_VALUES.map((channel) => {
                      const active = perms.allowedChannelIds.includes(channel)
                      return (
                        <button
                          key={channel}
                          type="button"
                          onClick={() =>
                            setPerms((p) => ({
                              ...p,
                              allowedChannelIds: active
                                ? p.allowedChannelIds.filter((c) => c !== channel)
                                : [...p.allowedChannelIds, channel]
                            }))
                          }
                          className={`cursor-pointer rounded-md border px-2.5 py-1 text-xs transition-colors ${
                            active
                              ? 'border-primary bg-primary-subtle text-primary-text'
                              : 'border-border bg-background text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {channel}
                        </button>
                      )
                    })}
                  </div>
                </div>

                <Button
                  type="button"
                  disabled={!name.trim() || createRoleMutation.isPending}
                  onClick={() => createRoleMutation.mutate()}
                >
                  <Trans>Create Role</Trans>
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-primary-text" />
                  <Trans>Assign Custom Role to Member</Trans>
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap items-end gap-3">
                <div className="min-w-48 flex-1 space-y-1.5">
                  <Label htmlFor="assign-member">
                    <Trans>Member</Trans>
                  </Label>
                  <Select
                    id="assign-member"
                    value={selectedUserId}
                    onChange={(e) => setSelectedUserId(e.target.value)}
                  >
                    <option value="">{t`Select member...`}</option>
                    {members.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.name} ({m.email})
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="min-w-48 flex-1 space-y-1.5">
                  <Label htmlFor="assign-role">
                    <Trans>Custom Role</Trans>
                  </Label>
                  <Select
                    id="assign-role"
                    value={selectedRoleId}
                    onChange={(e) => setSelectedRoleId(e.target.value)}
                  >
                    <option value="">{t`Default workspace role (no override)`}</option>
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.permissions.conversationScope})
                      </option>
                    ))}
                  </Select>
                </div>

                <Button
                  type="button"
                  disabled={!selectedUserId || assignRoleMutation.isPending}
                  onClick={() => assignRoleMutation.mutate()}
                >
                  <Trans>Save Assignment</Trans>
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-primary-text" />
                  <Trans>Defined Roles</Trans>
                </CardTitle>
              </CardHeader>
              <CardContent className="divide-y divide-border/70">
                {roles.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    <Trans>No custom roles created yet.</Trans>
                  </p>
                ) : (
                  roles.map((role) => (
                    <div key={role.id} className="flex items-center justify-between gap-4 py-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-foreground">{role.name}</span>
                          <Badge>{role.permissions.conversationScope}</Badge>
                          <Badge pill>
                            {role.assignedMemberCount} <Trans>members</Trans>
                          </Badge>
                        </div>
                        {role.description ? (
                          <p className="text-xs text-muted-foreground">{role.description}</p>
                        ) : null}
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t`Delete role`}
                        onClick={() => deleteRoleMutation.mutate(role.id)}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </PageContent>
    </PageShell>
  )
}
