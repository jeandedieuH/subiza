import { Trans, useLingui } from '@lingui/react/macro'
import type { ProactiveTriggerDto } from '@subiza/shared'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Ban,
  Clock,
  Copy,
  Globe,
  Megaphone,
  Pencil,
  Repeat,
  Tag,
  Timer,
  Trash2,
  Zap
} from 'lucide-react'
import { useState } from 'react'
import { ProactiveRuleSimulator } from '@/components/settings/proactive/proactive-rule-simulator'
import { ProactiveTriggerFormCard } from '@/components/settings/proactive/proactive-trigger-form-card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/empty-state'
import { PageContent, PageHeader, PageShell } from '@/components/ui/page-shell'
import { Switch } from '@/components/ui/switch'
import { deleteProactiveTrigger, fetchProactiveTriggers, upsertProactiveTrigger } from '@/lib/api'
import { toast } from '@/stores/toast-store'

export function ProactiveTriggersPanel({ workspaceId }: { workspaceId: string | null }) {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const [editingTrigger, setEditingTrigger] = useState<ProactiveTriggerDto | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const triggersQuery = useQuery({
    queryKey: ['proactive-triggers', workspaceId],
    enabled: Boolean(workspaceId),
    queryFn: () => fetchProactiveTriggers(workspaceId ?? '')
  })

  const toggleMutation = useMutation({
    mutationFn: ({ trigger, enabled }: { trigger: ProactiveTriggerDto; enabled: boolean }) =>
      upsertProactiveTrigger(
        workspaceId ?? '',
        {
          name: trigger.name,
          enabled,
          priority: trigger.priority,
          rules: trigger.rules,
          messageMarkdown: trigger.messageMarkdown,
          delaySeconds: trigger.delaySeconds,
          oncePerContact: trigger.oncePerContact
        },
        trigger.id
      ),
    onSuccess: (_res, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['proactive-triggers', workspaceId] })
      toast.success(
        vars.enabled ? t`Proactive trigger enabled` : t`Proactive trigger paused`,
        vars.trigger.name
      )
    },
    onError: (err) => toast.error(t`Failed to update trigger`, err.message)
  })

  const duplicateMutation = useMutation({
    mutationFn: (trigger: ProactiveTriggerDto) =>
      upsertProactiveTrigger(workspaceId ?? '', {
        name: `${trigger.name} (Copy)`,
        enabled: false,
        priority: trigger.priority + 10,
        rules: trigger.rules,
        messageMarkdown: trigger.messageMarkdown,
        delaySeconds: trigger.delaySeconds,
        oncePerContact: trigger.oncePerContact
      }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['proactive-triggers', workspaceId] })
      toast.success(t`Trigger duplicated`, res.trigger.name)
      setEditingTrigger(res.trigger)
    },
    onError: (err) => toast.error(t`Failed to duplicate trigger`, err.message)
  })

  const deleteMutation = useMutation({
    mutationFn: (triggerId: string) => deleteProactiveTrigger(workspaceId ?? '', triggerId),
    onSuccess: (_res, deletedId) => {
      if (editingTrigger?.id === deletedId) setEditingTrigger(null)
      setConfirmDeleteId(null)
      void queryClient.invalidateQueries({ queryKey: ['proactive-triggers', workspaceId] })
      toast.info(t`Proactive trigger deleted`)
    },
    onError: (err) => toast.error(t`Failed to delete trigger`, err.message)
  })

  const triggers = triggersQuery.data?.triggers ?? []

  return (
    <PageShell>
      <PageHeader
        title={t`Proactive Widget Triggers`}
        description={t`Server-evaluated URL, dwell-time, custom event, and contact attribute rules that engage visitors with a non-intrusive widget bubble.`}
        badge={
          <Badge pill>
            <Trans>Visitor Engagement</Trans>
          </Badge>
        }
      />

      <PageContent maxWidth="xl">
        {triggersQuery.error ? (
          <div className="rounded-xl border border-destructive/35 bg-destructive-subtle/40 p-3 text-xs text-destructive">
            {triggersQuery.error.message}
          </div>
        ) : null}

        {workspaceId ? (
          <ProactiveTriggerFormCard
            workspaceId={workspaceId}
            editingTrigger={editingTrigger}
            onCancelEdit={() => setEditingTrigger(null)}
          />
        ) : null}

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-subtle-foreground">
              <Trans>Configured Triggers (Priority Order)</Trans>
            </h2>
            <Badge pill>{triggers.length}</Badge>
          </div>

          {triggers.length === 0 ? (
            <EmptyState
              icon={<Megaphone className="h-4 w-4" />}
              title={t`No proactive triggers yet`}
              description={t`Create a rule above to greet visitors automatically on high-intent pages like /pricing or /checkout.`}
            />
          ) : (
            <div className="space-y-3">
              {triggers.map((trigger) => {
                const isEditing = editingTrigger?.id === trigger.id
                const isConfirming = confirmDeleteId === trigger.id
                const urlList =
                  trigger.rules.urlIncludes.join(', ') ||
                  t({ message: 'any page', comment: 'Fallback when no URL include filter is set' })
                const attrEntries = Object.entries(trigger.rules.attributeEquals)

                return (
                  <Card
                    key={trigger.id}
                    className={isEditing ? 'border-primary/60 bg-primary-subtle/15' : undefined}
                  >
                    <CardContent className="p-4 space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold text-foreground">{trigger.name}</p>
                          <Badge dot pill tone={trigger.enabled ? 'success' : 'neutral'}>
                            {trigger.enabled ? (
                              <Trans comment="Badge when a proactive trigger is active">
                                Active
                              </Trans>
                            ) : (
                              <Trans comment="Badge when a proactive trigger is inactive">
                                Paused
                              </Trans>
                            )}
                          </Badge>
                          <Badge pill>
                            <Trans comment="Numeric priority label on a proactive trigger card">
                              Priority {trigger.priority}
                            </Trans>
                          </Badge>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <Switch
                            aria-label={t({
                              message: `Toggle ${trigger.name}`,
                              comment: 'Accessible label for proactive trigger enable switch'
                            })}
                            checked={trigger.enabled}
                            disabled={toggleMutation.isPending}
                            onCheckedChange={(checked) =>
                              toggleMutation.mutate({ trigger, enabled: checked })
                            }
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={t({
                              message: `Edit ${trigger.name}`,
                              comment: 'Accessible label for proactive trigger edit button'
                            })}
                            className="h-7 w-7 text-subtle-foreground hover:text-foreground"
                            onClick={() => setEditingTrigger(trigger)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={t({
                              message: `Duplicate ${trigger.name}`,
                              comment: 'Accessible label for proactive trigger duplicate button'
                            })}
                            className="h-7 w-7 text-subtle-foreground hover:text-foreground"
                            onClick={() => duplicateMutation.mutate(trigger)}
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </Button>
                          {isConfirming ? (
                            <div className="flex items-center gap-1">
                              <Button
                                type="button"
                                variant="destructive"
                                size="xs"
                                onClick={() => deleteMutation.mutate(trigger.id)}
                              >
                                <Trans comment="Confirm deleting proactive trigger">Delete</Trans>
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                onClick={() => setConfirmDeleteId(null)}
                              >
                                <Trans comment="Cancel deleting proactive trigger">Cancel</Trans>
                              </Button>
                            </div>
                          ) : (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={t({
                                message: `Delete ${trigger.name}`,
                                comment: 'Accessible label for proactive trigger delete button'
                              })}
                              className="h-7 w-7 text-subtle-foreground hover:text-destructive"
                              onClick={() => setConfirmDeleteId(trigger.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </div>

                      <p className="whitespace-pre-wrap rounded-lg border border-border/70 bg-background/60 px-3 py-2 text-xs text-foreground/90">
                        {trigger.messageMarkdown}
                      </p>

                      <div className="flex flex-wrap items-center gap-1.5 type-caption text-muted-foreground">
                        <Badge>
                          <Globe className="h-3 w-3" />
                          <Trans comment="Badge listing URL substring rules for a trigger">
                            URLs: {urlList}
                          </Trans>
                        </Badge>
                        {trigger.rules.urlExcludes.length > 0 ? (
                          <Badge tone="warning">
                            <Ban className="h-3 w-3" />
                            <Trans comment="Badge listing excluded URL patterns for a trigger">
                              Excludes: {trigger.rules.urlExcludes.join(', ')}
                            </Trans>
                          </Badge>
                        ) : null}
                        <Badge>
                          <Clock className="h-3 w-3" />
                          <Trans comment="Minimum dwell time in seconds on page before trigger fires">
                            {trigger.rules.minTimeOnPageSeconds}s dwell
                          </Trans>
                        </Badge>
                        {trigger.delaySeconds > 0 ? (
                          <Badge>
                            <Timer className="h-3 w-3" />
                            <Trans comment="Additional display delay in seconds">
                              +{trigger.delaySeconds}s delay
                            </Trans>
                          </Badge>
                        ) : null}
                        <Badge tone={trigger.oncePerContact ? 'info' : 'neutral'}>
                          <Repeat className="h-3 w-3" />
                          {trigger.oncePerContact ? (
                            <Trans>Once per visitor</Trans>
                          ) : (
                            <Trans>Every visit</Trans>
                          )}
                        </Badge>
                        {trigger.rules.events.length > 0 ? (
                          <Badge tone="accent">
                            <Zap className="h-3 w-3" />
                            {trigger.rules.events.join(', ')}
                          </Badge>
                        ) : null}
                        {attrEntries.map(([k, v]) => (
                          <Badge key={k} tone="info">
                            <Tag className="h-3 w-3" />
                            <span className="font-mono">
                              {k}={String(v)}
                            </span>
                          </Badge>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}
        </div>

        {triggers.length > 0 ? <ProactiveRuleSimulator triggers={triggers} /> : null}
      </PageContent>
    </PageShell>
  )
}
