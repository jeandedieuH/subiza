import { Trans, useLingui } from '@lingui/react/macro'
import type { SimulateWorkflowResultDto } from '@subiza/shared'
import {
  CONVERSATION_CHANNEL_VALUES,
  CONVERSATION_PRIORITY_VALUES,
  CONVERSATION_STATUS_VALUES
} from '@subiza/shared'
import { CheckCircle2, FlaskConical, Play, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select } from '@/components/ui/select'
import { describeWorkflowAction } from '@/components/workflows/workflow-action-editor'
import { simulateWorkflow } from '@/lib/api'

export interface WorkflowSimulatorPanelProps {
  workspaceId: string
  yamlSource: string
}

/**
 * Dry-run test harness allowing admins to test a workflow against sample
 * conversation/contact data without persisting runs or executing side effects.
 */
export function WorkflowSimulatorPanel({ workspaceId, yamlSource }: WorkflowSimulatorPanelProps) {
  const { t } = useLingui()
  const [channel, setChannel] = useState('widget')
  const [priority, setPriority] = useState('urgent')
  const [status, setStatus] = useState('open')
  const [tags, setTags] = useState('vip')
  const [subject, setSubject] = useState('Billing invoice question')
  const [messageBody, setMessageBody] = useState('Hi, I see a duplicate charge on my invoice.')
  const [contactEmail, setContactEmail] = useState('alex@acme.com')
  const [isRunning, setIsRunning] = useState(false)
  const [result, setResult] = useState<SimulateWorkflowResultDto | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function handleSimulate() {
    setIsRunning(true)
    setError(null)
    try {
      const response = await simulateWorkflow(workspaceId, {
        yamlSource,
        context: {
          conversation: {
            id: 'conv_sample',
            channel,
            priority,
            status,
            subject,
            tags: tags
              .split(',')
              .map((tag) => tag.trim())
              .filter(Boolean)
          },
          contact: {
            id: 'cnt_sample',
            name: 'Alex Rivera',
            email: contactEmail,
            locale: 'en',
            attributes: { plan: 'scale' }
          },
          event: {
            actorType: 'contact',
            body: messageBody
          },
          ai: {},
          trigger: {}
        }
      })
      setResult(response)
    } catch (err) {
      setError(err instanceof Error ? err.message : t`Simulation failed`)
    } finally {
      setIsRunning(false)
    }
  }

  return (
    <div className="rounded-xl border border-border/80 bg-background/60 p-3.5 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FlaskConical className="h-3.5 w-3.5 text-primary-text" />
          <span className="font-semibold text-foreground">
            <Trans>Dry-Run Simulator</Trans>
          </span>
        </div>
        <Button
          type="button"
          size="xs"
          variant="secondary"
          disabled={isRunning}
          onClick={() => void handleSimulate()}
        >
          <Play className="h-3 w-3" />
          {isRunning ? (
            <Trans comment="Loading label while running workflow dry-run test">Testing...</Trans>
          ) : (
            <Trans>Run Dry-Run</Trans>
          )}
        </Button>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-3">
        <div className="space-y-1">
          <Label>
            <Trans comment="Simulator sample field label">Channel</Trans>
          </Label>
          <Select value={channel} onChange={(e) => setChannel(e.target.value)} className="h-8">
            {CONVERSATION_CHANNEL_VALUES.map((ch) => (
              <option key={ch} value={ch}>
                {ch}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1">
          <Label>
            <Trans comment="Simulator sample field label">Priority</Trans>
          </Label>
          <Select value={priority} onChange={(e) => setPriority(e.target.value)} className="h-8">
            {CONVERSATION_PRIORITY_VALUES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1">
          <Label>
            <Trans comment="Simulator sample field label">Status</Trans>
          </Label>
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-8">
            {CONVERSATION_STATUS_VALUES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </div>
        <div className="space-y-1">
          <Label>
            <Trans comment="Simulator sample field label">Tags</Trans>
          </Label>
          <Input
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="vip, billing"
            className="h-8"
          />
        </div>
        <div className="space-y-1">
          <Label>
            <Trans comment="Simulator sample field label">Contact Email</Trans>
          </Label>
          <Input
            value={contactEmail}
            onChange={(e) => setContactEmail(e.target.value)}
            className="h-8"
          />
        </div>
        <div className="space-y-1">
          <Label>
            <Trans comment="Simulator sample field label">Subject</Trans>
          </Label>
          <Input value={subject} onChange={(e) => setSubject(e.target.value)} className="h-8" />
        </div>
        <div className="space-y-1 sm:col-span-3">
          <Label>
            <Trans comment="Simulator sample field label">Sample Message Body</Trans>
          </Label>
          <Input
            value={messageBody}
            onChange={(e) => setMessageBody(e.target.value)}
            className="h-8"
          />
        </div>
      </div>

      {error ? <p className="text-xs text-destructive">{error}</p> : null}

      {result ? (
        <div className="space-y-2 rounded-lg border border-border/80 bg-card p-3">
          {!result.valid ? (
            <p className="font-mono text-destructive">{result.errors.join('; ')}</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {result.entryConditionMatched ? (
                  <Badge pill tone="success">
                    <CheckCircle2 className="h-3 w-3" />
                    <Trans>Entry conditions matched</Trans>
                  </Badge>
                ) : (
                  <Badge pill tone="neutral">
                    <XCircle className="h-3 w-3" />
                    <Trans>Entry conditions did not match</Trans>
                  </Badge>
                )}
                {result.matchedBranches.map((branchName) => (
                  <Badge key={branchName} pill tone="info">
                    <Trans comment="Badge showing a workflow branch that matched during dry-run">
                      Branch: {branchName}
                    </Trans>
                  </Badge>
                ))}
              </div>
              {result.plannedActions.length === 0 ? (
                <p className="text-muted-foreground">
                  <Trans>No actions would run for this sample input.</Trans>
                </p>
              ) : (
                <ol className="space-y-1 pl-4 list-decimal text-foreground">
                  {result.plannedActions.map((item, idx) => (
                    <li
                      // biome-ignore lint/suspicious/noArrayIndexKey: Dry-run actions are transient read-only items.
                      key={`${item.action.type}-${idx}`}
                      className="text-[11px]"
                    >
                      <span className="font-mono font-medium">
                        {item.action.type.replaceAll('_', ' ')}
                      </span>
                      <span className="text-muted-foreground">
                        {' '}
                        — {describeWorkflowAction(item.action)}
                      </span>
                      {item.branchName ? (
                        <span className="ml-1.5 text-[10px] text-primary-text">
                          ({item.branchName})
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ol>
              )}
            </>
          )}
        </div>
      ) : null}
    </div>
  )
}
