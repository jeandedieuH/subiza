import {
  TEAM_ROUTING_MODE_VALUES,
  type TeamRoutingMode,
  type TeamSummary,
  type WorkspaceMemberSummaryDto
} from '@subiza/shared'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Pencil, Plus, Trash2, UserMinus, Users, X } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { addTeamMember, deleteTeam, removeTeamMember, updateTeam } from '@/lib/api'
import { toast } from '@/stores/toast-store'

export interface TeamRowProps {
  workspaceId: string
  team: TeamSummary
  members: WorkspaceMemberSummaryDto[]
  isAdmin: boolean
}

export function TeamRow({ workspaceId, team, members, isAdmin }: TeamRowProps) {
  const queryClient = useQueryClient()
  const [copiedId, setCopiedId] = useState(false)
  const [isEditing, setIsEditing] = useState(false)
  const [isMembersOpen, setIsMembersOpen] = useState(false)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const [editName, setEditName] = useState(team.name)
  const [editRoutingMode, setEditRoutingMode] = useState<TeamRoutingMode>(team.routingMode)
  const [selectedUserId, setSelectedUserId] = useState('')

  useEffect(() => {
    setEditName(team.name)
    setEditRoutingMode(team.routingMode)
  }, [team.name, team.routingMode])

  const teamMemberSet = new Set(team.memberIds)
  const assignedMembers = members.filter((m) => teamMemberSet.has(m.userId))
  const availableMembers = members.filter((m) => !teamMemberSet.has(m.userId))

  useEffect(() => {
    if (availableMembers.length > 0 && !availableMembers.some((m) => m.userId === selectedUserId)) {
      setSelectedUserId(availableMembers[0]?.userId ?? '')
    } else if (availableMembers.length === 0) {
      setSelectedUserId('')
    }
  }, [availableMembers, selectedUserId])

  const updateMutation = useMutation({
    mutationFn: () =>
      updateTeam({
        workspaceId,
        teamId: team.id,
        data: { name: editName.trim(), routingMode: editRoutingMode }
      }),
    onSuccess: async () => {
      toast.success('Team updated', editName.trim())
      setIsEditing(false)
      await queryClient.invalidateQueries({ queryKey: ['teams', workspaceId] })
    },
    onError: (err) => toast.error('Failed to update team', err.message)
  })

  const deleteMutation = useMutation({
    mutationFn: () => deleteTeam({ workspaceId, teamId: team.id }),
    onSuccess: async () => {
      toast.info('Team deleted', team.name)
      await queryClient.invalidateQueries({ queryKey: ['teams', workspaceId] })
    },
    onError: (err) => toast.error('Failed to delete team', err.message)
  })

  const addMemberMutation = useMutation({
    mutationFn: (userId: string) => addTeamMember({ workspaceId, teamId: team.id, userId }),
    onSuccess: async () => {
      toast.success('Member added to team')
      await queryClient.invalidateQueries({ queryKey: ['teams', workspaceId] })
    },
    onError: (err) => toast.error('Failed to add team member', err.message)
  })

  const removeMemberMutation = useMutation({
    mutationFn: (memberUserId: string) =>
      removeTeamMember({ workspaceId, teamId: team.id, memberUserId }),
    onSuccess: async () => {
      toast.info('Member removed from team')
      await queryClient.invalidateQueries({ queryKey: ['teams', workspaceId] })
    },
    onError: (err) => toast.error('Failed to remove team member', err.message)
  })

  function copyTeamId() {
    void navigator.clipboard.writeText(team.id)
    setCopiedId(true)
    toast.success('Team ID copied')
    window.setTimeout(() => setCopiedId(false), 1600)
  }

  function handleSaveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (editName.trim().length < 2) return
    updateMutation.mutate()
  }

  return (
    <div className="px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className="truncate text-xs font-semibold text-foreground">{team.name}</p>
            <Badge pill tone="accent">
              {team.routingMode}
            </Badge>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5">
            <span className="font-mono type-micro text-subtle-foreground">{team.id}</span>
            <button
              type="button"
              onClick={copyTeamId}
              aria-label={`Copy ID for ${team.name}`}
              className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-subtle-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              {copiedId ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setIsMembersOpen((prev) => !prev)}
          >
            <Users className="h-3 w-3" />
            <span>{team.memberIds.length}</span>
          </Button>
          {isAdmin ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                aria-label={`Edit ${team.name}`}
                onClick={() => setIsEditing((prev) => !prev)}
              >
                {isEditing ? <X className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7 text-subtle-foreground hover:text-destructive"
                aria-label={`Delete ${team.name}`}
                onClick={() => setDeleteConfirmOpen(true)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {isEditing && isAdmin ? (
        <form
          onSubmit={handleSaveEdit}
          className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-border/70 bg-card/70 p-2.5"
        >
          <Input
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            placeholder="Team name"
            className="min-w-44 flex-1"
          />
          <div className="w-36">
            <Select
              aria-label="Edit routing mode"
              value={editRoutingMode}
              onChange={(e) => setEditRoutingMode(e.target.value as TeamRoutingMode)}
            >
              {TEAM_ROUTING_MODE_VALUES.map((mode) => (
                <option key={mode} value={mode}>
                  {mode}
                </option>
              ))}
            </Select>
          </div>
          <Button
            type="submit"
            size="xs"
            disabled={updateMutation.isPending || editName.trim().length < 2}
          >
            {updateMutation.isPending ? 'Saving...' : 'Save'}
          </Button>
        </form>
      ) : null}

      {isMembersOpen ? (
        <div className="mt-3 space-y-2.5 rounded-lg border border-border/70 bg-card/60 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="type-micro font-semibold uppercase tracking-wider text-subtle-foreground">
              Team Members ({assignedMembers.length})
            </p>
            {isAdmin && availableMembers.length > 0 ? (
              <div className="flex items-center gap-1.5">
                <div className="w-48">
                  <Select
                    aria-label={`Add member to ${team.name}`}
                    value={selectedUserId}
                    onChange={(e) => setSelectedUserId(e.target.value)}
                  >
                    {availableMembers.map((member) => (
                      <option key={member.userId} value={member.userId}>
                        {member.name} ({member.role})
                      </option>
                    ))}
                  </Select>
                </div>
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  disabled={!selectedUserId || addMemberMutation.isPending}
                  onClick={() => addMemberMutation.mutate(selectedUserId)}
                >
                  <Plus className="h-3 w-3" />
                  Add
                </Button>
              </div>
            ) : null}
          </div>

          {assignedMembers.length === 0 ? (
            <p className="text-xs text-subtle-foreground">No members assigned to this team yet.</p>
          ) : (
            <div className="space-y-1.5">
              {assignedMembers.map((member) => (
                <div
                  key={member.userId}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/60 px-2.5 py-1.5 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Avatar name={member.name} size="sm" status={member.presenceStatus} />
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{member.name}</p>
                      <p className="truncate type-micro text-subtle-foreground">{member.email}</p>
                    </div>
                  </div>
                  {isAdmin ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="text-subtle-foreground hover:text-destructive"
                      aria-label={`Remove ${member.name} from ${team.name}`}
                      disabled={removeMemberMutation.isPending}
                      onClick={() => removeMemberMutation.mutate(member.userId)}
                    >
                      <UserMinus className="h-3 w-3" />
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}

      <ConfirmDialog
        open={deleteConfirmOpen}
        onClose={() => setDeleteConfirmOpen(false)}
        onConfirm={() => deleteMutation.mutate()}
        title={`Delete team "${team.name}"?`}
        description="Conversations currently assigned to this team will remain open but become unassigned from this team."
        confirmLabel="Delete team"
        tone="destructive"
        isPending={deleteMutation.isPending}
      />
    </div>
  )
}
