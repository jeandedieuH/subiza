import type { PlatformRole } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { KeyRound, Search, ShieldCheck, UserX } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmReasonDialog } from '@/components/ui/confirm-reason-dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { Select } from '@/components/ui/select'
import { fetchAdminUsers, revokeUserSessions, updateAdminUser } from '@/lib/admin-api'
import { useAdminAuth } from '@/lib/admin-auth-context'
import { toast } from '@/stores/toast-store'

export function UsersPage() {
  const { me } = useAdminAuth()
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('all')
  const [pendingRoleChange, setPendingRoleChange] = useState<{
    userId: string
    email: string
    role: PlatformRole
  } | null>(null)

  const usersQuery = useQuery({
    queryKey: ['admin-users', search, roleFilter],
    queryFn: () =>
      fetchAdminUsers({
        search: search.trim() || undefined,
        platformRole: roleFilter,
        limit: 150
      })
  })

  const updateMutation = useMutation({
    mutationFn: ({
      userId,
      data
    }: {
      userId: string
      data: Parameters<typeof updateAdminUser>[0]['data']
    }) => updateAdminUser({ userId, data }),
    onSuccess: async () => {
      toast.success('User updated')
      await queryClient.invalidateQueries({ queryKey: ['admin-users'] })
    },
    onError: (err) => toast.error('Failed to update user', err.message)
  })

  const revokeMutation = useMutation({
    mutationFn: revokeUserSessions,
    onSuccess: async () => {
      toast.success('Active sessions revoked')
      await queryClient.invalidateQueries({ queryKey: ['admin-users'] })
    },
    onError: (err) => toast.error('Failed to revoke sessions', err.message)
  })

  const isSuperAdmin = me.user.platformRole === 'super_admin'
  const rows = usersQuery.data?.users ?? []

  return (
    <PageShell>
      <PageHeader
        title="Users & Platform Access"
        description="Search accounts across all workspaces, manage platform operator roles, 2FA, and active sessions."
        badge={<Badge pill>{rows.length} users</Badge>}
      />

      <PageContent maxWidth="xl">
        <Card>
          <CardHeader>
            <CardTitle>Global User Directory</CardTitle>
            <CardDescription>
              Only <span className="font-mono">super_admin</span> operators can promote or demote
              platform access roles.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-56">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-subtle-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by name or email..."
                  className="pl-8"
                />
              </div>
              <Select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="w-44"
              >
                <option value="all">All platform roles</option>
                <option value="user">user</option>
                <option value="support_ops">support_ops</option>
                <option value="platform_admin">platform_admin</option>
                <option value="super_admin">super_admin</option>
              </Select>
            </div>

            {rows.length === 0 ? (
              <EmptyState
                icon={<KeyRound className="h-4 w-4" />}
                title="No users found"
                description="Adjust your search query or role filter."
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border/80">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border/80 bg-muted/60 text-subtle-foreground">
                    <tr>
                      <th className="px-3.5 py-2.5 font-medium">User</th>
                      <th className="px-3.5 py-2.5 font-medium">Email Status</th>
                      <th className="px-3.5 py-2.5 font-medium">2FA</th>
                      <th className="px-3.5 py-2.5 font-medium">Workspaces</th>
                      <th className="px-3.5 py-2.5 font-medium">Sessions</th>
                      <th className="px-3.5 py-2.5 font-medium">Platform Role</th>
                      <th className="px-3.5 py-2.5 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70 bg-background/50">
                    {rows.map((u) => (
                      <tr key={u.id} className="hover:bg-accent/40">
                        <td className="px-3.5 py-2.5">
                          <p className="font-medium text-foreground">{u.name}</p>
                          <p className="font-mono type-micro text-muted-foreground">{u.email}</p>
                        </td>
                        <td className="px-3.5 py-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              updateMutation.mutate({
                                userId: u.id,
                                data: { emailVerified: !u.emailVerified }
                              })
                            }
                            className="cursor-pointer"
                            title="Toggle email verified"
                          >
                            <Badge dot pill tone={u.emailVerified ? 'success' : 'warning'}>
                              {u.emailVerified ? 'Verified' : 'Unverified'}
                            </Badge>
                          </button>
                        </td>
                        <td className="px-3.5 py-2.5">
                          {u.twoFactorEnabled ? (
                            <span className="inline-flex items-center gap-1 text-success">
                              <ShieldCheck className="h-3.5 w-3.5" /> Enabled
                            </span>
                          ) : (
                            <span className="text-subtle-foreground">Off</span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono tabular-nums">{u.workspaceCount}</td>
                        <td className="px-3.5 py-2.5 font-mono tabular-nums">
                          {u.activeSessionCount}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <Select
                            value={u.platformRole}
                            disabled={!isSuperAdmin}
                            onChange={(e) =>
                              setPendingRoleChange({
                                userId: u.id,
                                email: u.email,
                                role: e.target.value as PlatformRole
                              })
                            }
                            className="h-7 w-36 text-xs"
                          >
                            <option value="user">user</option>
                            <option value="support_ops">support_ops</option>
                            <option value="platform_admin">platform_admin</option>
                            <option value="super_admin">super_admin</option>
                          </Select>
                        </td>
                        <td className="px-3.5 py-2.5 text-right">
                          <Button
                            size="xs"
                            variant="ghost"
                            disabled={u.activeSessionCount === 0 || revokeMutation.isPending}
                            onClick={() => revokeMutation.mutate(u.id)}
                          >
                            <UserX className="h-3.5 w-3.5 text-destructive" /> Revoke Sessions
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </PageContent>

      <ConfirmReasonDialog
        open={pendingRoleChange !== null}
        onClose={() => setPendingRoleChange(null)}
        onConfirm={(reason) => {
          if (pendingRoleChange) {
            updateMutation.mutate({
              userId: pendingRoleChange.userId,
              data: { platformRole: pendingRoleChange.role, reason }
            })
          }
        }}
        title={`Change Platform Role for ${pendingRoleChange?.email ?? ''}`}
        description={`Assign platform role "${pendingRoleChange?.role ?? ''}". Elevation grants access to the admin control plane.`}
        confirmLabel="Update Role"
        tone="primary"
        isPending={updateMutation.isPending}
      />
    </PageShell>
  )
}
