import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useAsyncData } from '@/hooks/use-async-data'
import { fetchIntegrationSlackChannels, updateIntegrationConnection } from '@/lib/api'
import { toast } from '@/stores/toast-store'

interface SlackConnectionControlsProps {
  workspaceId: string
  connection: {
    id: string
    details: Record<string, unknown>
  }
  onSaved: () => void
}

/** Post-connect Slack setup: choose the mirrored channel and control alert-only mirroring. */
export function SlackConnectionControls({
  workspaceId,
  connection,
  onSaved
}: SlackConnectionControlsProps) {
  const { data, error } = useAsyncData(
    () => fetchIntegrationSlackChannels(workspaceId, connection.id),
    [workspaceId, connection.id]
  )
  const [channel, setChannel] = useState(String(connection.details.defaultChannel ?? ''))
  const [alertsOnly, setAlertsOnly] = useState(connection.details.alertsOnly === 'true')
  const [saving, setSaving] = useState(false)

  return (
    <div className="mt-3 space-y-3 rounded-lg border border-border/70 bg-surface/40 p-3">
      <div>
        <Label>Slack channel</Label>
        <Select value={channel} onChange={(event) => setChannel(event.target.value)}>
          <option value="">Select a channel…</option>
          {(data?.channels ?? []).map((item) => (
            <option key={item.id} value={item.id}>
              #{item.name}
              {item.private ? ' (private)' : ''}
            </option>
          ))}
        </Select>
        {error ? <p className="mt-1 text-[11px] text-destructive">{error}</p> : null}
      </div>
      <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
        <span>
          Alerts only
          <span className="block text-[11px] text-subtle-foreground">
            Do not mirror every agent reply into Slack.
          </span>
        </span>
        <Switch aria-label="Alerts only" checked={alertsOnly} onCheckedChange={setAlertsOnly} />
      </div>
      <Button
        size="sm"
        type="button"
        disabled={saving || !channel}
        onClick={() => {
          setSaving(true)
          void updateIntegrationConnection(workspaceId, connection.id, {
            defaultChannel: channel,
            alertsOnly
          })
            .then(() => {
              toast.success('Slack settings saved')
              onSaved()
            })
            .catch((err) => {
              toast.error(
                'Could not save Slack settings',
                err instanceof Error ? err.message : String(err)
              )
            })
            .finally(() => setSaving(false))
        }}
      >
        {saving ? 'Saving…' : 'Save Slack settings'}
      </Button>
    </div>
  )
}
