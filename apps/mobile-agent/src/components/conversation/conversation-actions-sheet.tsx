import type {
  ConversationSummaryDto,
  TeamSummary,
  UpdateConversationInput,
  WorkspaceLabelDto,
  WorkspaceMemberSummaryDto
} from '@subiza/shared'
import { useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { cn } from '../../lib/cn'
import { useThemeColors } from '../../lib/theme'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { AppIcon } from '../ui/icon'
import { SheetModal } from '../ui/sheet-modal'

type ActionSection = 'main' | 'assignee' | 'team' | 'labels' | 'snooze'

const PRIORITY_OPTIONS: Array<{ id: 'low' | 'normal' | 'high' | 'urgent'; label: string }> = [
  { id: 'low', label: 'Low' },
  { id: 'normal', label: 'Normal' },
  { id: 'high', label: 'High' },
  { id: 'urgent', label: 'Urgent' }
]

function buildSnoozeTimestamp(preset: '1h' | '4h' | 'tomorrow' | 'next_week'): string {
  const now = new Date()
  if (preset === '1h') {
    return new Date(now.getTime() + 60 * 60 * 1000).toISOString()
  }
  if (preset === '4h') {
    return new Date(now.getTime() + 4 * 60 * 60 * 1000).toISOString()
  }
  if (preset === 'tomorrow') {
    const next = new Date(now)
    next.setDate(next.getDate() + 1)
    next.setHours(9, 0, 0, 0)
    return next.toISOString()
  }
  const day = now.getDay()
  const daysUntilMonday = (8 - day) % 7 || 7
  const nextMonday = new Date(now)
  nextMonday.setDate(nextMonday.getDate() + daysUntilMonday)
  nextMonday.setHours(9, 0, 0, 0)
  return nextMonday.toISOString()
}

/**
 * Conversation triage sheet: assign agent/team, set priority, toggle labels,
 * snooze with quick presets, resolve/reopen, or jump to the contact CRM profile.
 */
export function ConversationActionsSheet({
  visible,
  conversation,
  members,
  teams,
  labels,
  isUpdating,
  onClose,
  onUpdate,
  onOpenContact
}: {
  visible: boolean
  conversation: ConversationSummaryDto
  members: WorkspaceMemberSummaryDto[]
  teams: TeamSummary[]
  labels: WorkspaceLabelDto[]
  isUpdating: boolean
  onClose: () => void
  onUpdate: (patch: UpdateConversationInput) => Promise<void>
  onOpenContact: () => void
}) {
  const colors = useThemeColors()
  const [section, setSection] = useState<ActionSection>('main')

  const handleClose = () => {
    setSection('main')
    onClose()
  }

  const commitPatch = async (patch: UpdateConversationInput) => {
    await onUpdate(patch)
    setSection('main')
    onClose()
  }

  const toggleTag = async (slug: string) => {
    const exists = conversation.tags.includes(slug)
    const nextTags = exists
      ? conversation.tags.filter((t) => t !== slug)
      : [...conversation.tags, slug]
    await onUpdate({ tags: nextTags })
  }

  const isResolved = conversation.status === 'resolved'

  return (
    <SheetModal
      visible={visible}
      title={
        section === 'main'
          ? 'Conversation Actions'
          : section === 'assignee'
            ? 'Assign Agent'
            : section === 'team'
              ? 'Assign Team'
              : section === 'labels'
                ? 'Manage Labels'
                : 'Snooze Until'
      }
      onClose={handleClose}
    >
      {section === 'main' ? (
        <View className="gap-3">
          <View className="gap-1.5">
            <Text className="text-xs font-semibold uppercase tracking-wider text-subtle-foreground">
              Priority
            </Text>
            <View className="flex-row gap-2">
              {PRIORITY_OPTIONS.map((opt) => {
                const active = conversation.priority === opt.id
                return (
                  <Pressable
                    key={opt.id}
                    disabled={isUpdating}
                    onPress={() => void commitPatch({ priority: opt.id })}
                    className={cn(
                      'flex-1 items-center rounded-xl py-2.5 border',
                      active ? 'bg-primary border-primary' : 'bg-muted border-border'
                    )}
                    style={{ borderCurve: 'continuous' }}
                  >
                    <Text
                      className={cn(
                        'text-xs font-semibold',
                        active ? 'text-primary-foreground' : 'text-foreground'
                      )}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
          </View>

          <View className="rounded-xl bg-muted/60 border border-border overflow-hidden">
            <Pressable
              onPress={() => setSection('assignee')}
              className="flex-row items-center justify-between px-4 py-3.5 border-b border-border"
            >
              <View className="flex-row items-center gap-3">
                <AppIcon sf="person.fill" android="person" size={18} color={colors.primaryText} />
                <Text className="text-sm font-medium text-foreground">Assignee</Text>
              </View>
              <Text className="text-sm text-muted-foreground">
                {conversation.assigneeName ?? 'Unassigned'}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setSection('team')}
              className="flex-row items-center justify-between px-4 py-3.5 border-b border-border"
            >
              <View className="flex-row items-center gap-3">
                <AppIcon sf="person.2.fill" android="people" size={18} color={colors.primaryText} />
                <Text className="text-sm font-medium text-foreground">Team</Text>
              </View>
              <Text className="text-sm text-muted-foreground">
                {teams.find((t) => t.id === conversation.teamId)?.name ?? 'No team'}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setSection('labels')}
              className="flex-row items-center justify-between px-4 py-3.5 border-b border-border"
            >
              <View className="flex-row items-center gap-3">
                <AppIcon sf="tag.fill" android="pricetags" size={18} color={colors.primaryText} />
                <Text className="text-sm font-medium text-foreground">Labels</Text>
              </View>
              <Text className="text-sm text-muted-foreground">
                {conversation.tags.length > 0 ? `${conversation.tags.length} active` : 'None'}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setSection('snooze')}
              className="flex-row items-center justify-between px-4 py-3.5 border-b border-border"
            >
              <View className="flex-row items-center gap-3">
                <AppIcon sf="clock.fill" android="time" size={18} color={colors.primaryText} />
                <Text className="text-sm font-medium text-foreground">Snooze</Text>
              </View>
              <Text className="text-sm text-muted-foreground">
                {conversation.status === 'snoozed' ? 'Snoozed' : 'Set reminder'}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => {
                handleClose()
                onOpenContact()
              }}
              className="flex-row items-center justify-between px-4 py-3.5"
            >
              <View className="flex-row items-center gap-3">
                <AppIcon
                  sf="person.crop.circle"
                  android="person-circle-outline"
                  size={18}
                  color={colors.primaryText}
                />
                <Text className="text-sm font-medium text-foreground">View Contact Profile</Text>
              </View>
              <AppIcon
                sf="chevron.right"
                android="chevron-forward"
                size={16}
                color={colors.subtleForeground}
              />
            </Pressable>
          </View>

          <Button
            title={isResolved ? 'Reopen Conversation' : 'Resolve Conversation'}
            variant={isResolved ? 'secondary' : 'primary'}
            loading={isUpdating}
            onPress={() => void commitPatch({ status: isResolved ? 'open' : 'resolved' })}
          />
        </View>
      ) : (
        <View className="gap-3">
          <Pressable
            onPress={() => setSection('main')}
            className="flex-row items-center gap-1.5 self-start py-1"
          >
            <AppIcon
              sf="chevron.left"
              android="chevron-back"
              size={16}
              color={colors.primaryText}
            />
            <Text className="text-sm font-semibold text-primary-text">Back</Text>
          </Pressable>

          <ScrollView className="max-h-80" contentContainerStyle={{ gap: 8 }}>
            {section === 'assignee' ? (
              <>
                <Pressable
                  onPress={() => void commitPatch({ assigneeId: null })}
                  className="flex-row items-center justify-between rounded-xl bg-muted px-4 py-3"
                >
                  <Text className="text-sm font-medium text-foreground">Unassigned</Text>
                  {conversation.assigneeId === null ? (
                    <Badge label="Current" tone="primary" />
                  ) : null}
                </Pressable>
                {members.map((member) => (
                  <Pressable
                    key={member.userId}
                    onPress={() => void commitPatch({ assigneeId: member.userId })}
                    className="flex-row items-center justify-between rounded-xl bg-muted px-4 py-3"
                  >
                    <View>
                      <Text className="text-sm font-semibold text-foreground">{member.name}</Text>
                      <Text className="text-xs text-muted-foreground">{member.email}</Text>
                    </View>
                    {conversation.assigneeId === member.userId ? (
                      <Badge label="Assigned" tone="primary" />
                    ) : null}
                  </Pressable>
                ))}
              </>
            ) : null}

            {section === 'team' ? (
              <>
                <Pressable
                  onPress={() => void commitPatch({ teamId: null })}
                  className="flex-row items-center justify-between rounded-xl bg-muted px-4 py-3"
                >
                  <Text className="text-sm font-medium text-foreground">No Team</Text>
                  {conversation.teamId === null ? <Badge label="Current" tone="primary" /> : null}
                </Pressable>
                {teams.map((team) => (
                  <Pressable
                    key={team.id}
                    onPress={() => void commitPatch({ teamId: team.id })}
                    className="flex-row items-center justify-between rounded-xl bg-muted px-4 py-3"
                  >
                    <Text className="text-sm font-semibold text-foreground">{team.name}</Text>
                    {conversation.teamId === team.id ? (
                      <Badge label="Active" tone="primary" />
                    ) : null}
                  </Pressable>
                ))}
              </>
            ) : null}

            {section === 'labels' ? (
              labels.length === 0 ? (
                <Text className="text-sm text-muted-foreground py-4 text-center">
                  No workspace labels configured yet.
                </Text>
              ) : (
                labels.map((label) => {
                  const active = conversation.tags.includes(label.slug)
                  return (
                    <Pressable
                      key={label.id}
                      onPress={() => void toggleTag(label.slug)}
                      className="flex-row items-center justify-between rounded-xl bg-muted px-4 py-3"
                    >
                      <View className="flex-row items-center gap-2.5">
                        <View
                          className="h-3 w-3 rounded-full"
                          style={{ backgroundColor: label.colorHex }}
                        />
                        <Text className="text-sm font-semibold text-foreground">{label.title}</Text>
                      </View>
                      {active ? (
                        <AppIcon
                          sf="checkmark.circle.fill"
                          android="checkmark-circle"
                          size={18}
                          color={colors.primary}
                        />
                      ) : null}
                    </Pressable>
                  )
                })
              )
            ) : null}

            {section === 'snooze'
              ? [
                  { id: '1h' as const, title: 'In 1 hour' },
                  { id: '4h' as const, title: 'In 4 hours' },
                  { id: 'tomorrow' as const, title: 'Tomorrow at 9:00 AM' },
                  { id: 'next_week' as const, title: 'Next Monday at 9:00 AM' }
                ].map((preset) => (
                  <Pressable
                    key={preset.id}
                    onPress={() =>
                      void commitPatch({
                        status: 'snoozed',
                        snoozedUntil: buildSnoozeTimestamp(preset.id)
                      })
                    }
                    className="flex-row items-center justify-between rounded-xl bg-muted px-4 py-3.5"
                  >
                    <Text className="text-sm font-semibold text-foreground">{preset.title}</Text>
                    <AppIcon
                      sf="clock"
                      android="time-outline"
                      size={16}
                      color={colors.mutedForeground}
                    />
                  </Pressable>
                ))
              : null}
          </ScrollView>
        </View>
      )}
    </SheetModal>
  )
}
