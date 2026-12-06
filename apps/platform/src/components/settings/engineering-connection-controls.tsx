import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { updateIntegrationConnection } from '@/lib/api'
import { toast } from '@/stores/toast-store'

interface EngineeringConnectionControlsProps {
  workspaceId: string
  connection: {
    id: string
    provider: string
    details: Record<string, unknown>
  }
  onSaved: () => void
}

/** Post-connect target settings for engineering providers whose OAuth response has no repo/team choice. */
export function EngineeringConnectionControls({
  workspaceId,
  connection,
  onSaved
}: EngineeringConnectionControlsProps) {
  const [owner, setOwner] = useState(String(connection.details.owner ?? ''))
  const [repo, setRepo] = useState(String(connection.details.repo ?? ''))
  const [teamId, setTeamId] = useState(String(connection.details.teamId ?? ''))
  const [saving, setSaving] = useState(false)
  const github = connection.provider === 'github'
  const complete = github ? owner.trim() && repo.trim() : teamId.trim()

  return (
    <div className="mt-3 space-y-3 rounded-lg border border-border/70 bg-surface/40 p-3">
      {github ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <div>
            <Label htmlFor={`owner-${connection.id}`}>GitHub owner</Label>
            <Input
              id={`owner-${connection.id}`}
              value={owner}
              onChange={(event) => setOwner(event.target.value)}
              placeholder="acme"
            />
          </div>
          <div>
            <Label htmlFor={`repo-${connection.id}`}>Repository</Label>
            <Input
              id={`repo-${connection.id}`}
              value={repo}
              onChange={(event) => setRepo(event.target.value)}
              placeholder="product"
            />
          </div>
        </div>
      ) : (
        <div>
          <Label htmlFor={`team-${connection.id}`}>Linear team ID</Label>
          <Input
            id={`team-${connection.id}`}
            value={teamId}
            onChange={(event) => setTeamId(event.target.value)}
            placeholder="team_… or UUID"
          />
        </div>
      )}
      <p className="text-[11px] text-muted-foreground">
        OAuth authorizes the account; these settings choose the workspace target used by issue
        creation.
      </p>
      <Button
        size="sm"
        type="button"
        disabled={saving || !complete}
        onClick={() => {
          setSaving(true)
          void updateIntegrationConnection(
            workspaceId,
            connection.id,
            github ? { owner: owner.trim(), repo: repo.trim() } : { teamId: teamId.trim() }
          )
            .then(() => {
              toast.success(`${github ? 'GitHub' : 'Linear'} settings saved`)
              onSaved()
            })
            .catch((err) => {
              toast.error(
                'Could not save settings',
                err instanceof Error ? err.message : String(err)
              )
            })
            .finally(() => setSaving(false))
        }}
      >
        {saving ? 'Saving…' : 'Save target settings'}
      </Button>
    </div>
  )
}
