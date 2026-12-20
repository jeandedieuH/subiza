import { Trans, useLingui } from '@lingui/react/macro'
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
  const { t } = useLingui()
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
            <Label htmlFor={`owner-${connection.id}`}>
              <Trans>GitHub owner</Trans>
            </Label>
            <Input
              id={`owner-${connection.id}`}
              value={owner}
              onChange={(event) => setOwner(event.target.value)}
              placeholder="acme"
            />
          </div>
          <div>
            <Label htmlFor={`repo-${connection.id}`}>
              <Trans comment="Input label for the GitHub repository name">Repository</Trans>
            </Label>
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
          <Label htmlFor={`team-${connection.id}`}>
            <Trans>Linear team ID</Trans>
          </Label>
          <Input
            id={`team-${connection.id}`}
            value={teamId}
            onChange={(event) => setTeamId(event.target.value)}
            placeholder={t`team_… or UUID`}
          />
        </div>
      )}
      <p className="text-[11px] text-muted-foreground">
        <Trans>
          OAuth authorizes the account; these settings choose the workspace target used by issue
          creation.
        </Trans>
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
              toast.success(github ? t`GitHub settings saved` : t`Linear settings saved`)
              onSaved()
            })
            .catch((err) => {
              toast.error(
                t`Could not save settings`,
                err instanceof Error ? err.message : String(err)
              )
            })
            .finally(() => setSaving(false))
        }}
      >
        {saving ? (
          <Trans comment="Submit button loading state while saving target settings">Saving…</Trans>
        ) : (
          <Trans>Save target settings</Trans>
        )}
      </Button>
    </div>
  )
}
