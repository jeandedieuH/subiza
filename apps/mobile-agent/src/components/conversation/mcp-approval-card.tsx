import type { McpApprovalDto, TimelineEventDto } from '@subiza/shared'
import * as Haptics from 'expo-haptics'
import { Text, View } from 'react-native'
import { useThemeColors } from '../../lib/theme'
import { Badge } from '../ui/badge'
import { Button } from '../ui/button'
import { AppIcon } from '../ui/icon'

/**
 * Interactive MCP human-in-the-loop approval card rendered inline in the mobile timeline.
 * Allows agents to approve or reject pending AI tool calls on the go.
 */
export function McpApprovalCard({
  event,
  approval,
  isBusy,
  onApprove,
  onReject
}: {
  event: TimelineEventDto
  approval?: McpApprovalDto
  isBusy: boolean
  onApprove: (approvalId: string) => void
  onReject: (approvalId: string) => void
}) {
  const colors = useThemeColors()
  const meta = event.channelMeta as Record<string, unknown>
  const approvalId =
    approval?.id ?? (typeof meta.approvalId === 'string' ? meta.approvalId : undefined)
  const toolName =
    approval?.toolName ?? (typeof meta.toolName === 'string' ? meta.toolName : 'MCP Tool Call')
  const serverName =
    approval?.serverName ?? (typeof meta.serverName === 'string' ? meta.serverName : 'MCP Server')
  const status = approval?.status ?? (typeof meta.status === 'string' ? meta.status : 'pending')
  const argsPreview = JSON.stringify(
    approval?.arguments ?? meta.arguments ?? meta.argumentsJson ?? {},
    null,
    2
  )

  const statusTone =
    status === 'approved' || status === 'executed'
      ? 'success'
      : status === 'rejected' || status === 'failed'
        ? 'destructive'
        : 'warning'

  return (
    <View className="px-4 py-1.5">
      <View
        className="rounded-xl bg-card border border-primary/40 p-3.5 gap-2.5"
        style={{ borderCurve: 'continuous' }}
      >
        <View className="flex-row items-center justify-between gap-2">
          <View className="flex-row items-center gap-2 flex-1 min-w-0">
            <View className="h-7 w-7 items-center justify-center rounded-lg bg-primary-subtle">
              <AppIcon
                sf="wrench.and.screwdriver.fill"
                android="construct"
                size={14}
                color={colors.primaryText}
              />
            </View>
            <View className="flex-1 min-w-0">
              <Text numberOfLines={1} className="text-sm font-semibold text-foreground">
                {toolName}
              </Text>
              <Text numberOfLines={1} className="text-xs text-muted-foreground">
                {serverName}
              </Text>
            </View>
          </View>
          <Badge label={status.toUpperCase()} tone={statusTone} />
        </View>

        <View className="rounded-lg bg-muted p-2.5 border border-border">
          <Text selectable className="text-xs font-mono text-foreground leading-4">
            {argsPreview}
          </Text>
        </View>

        {status === 'pending' && approvalId ? (
          <View className="flex-row items-center gap-2 pt-0.5">
            <Button
              title="Reject"
              variant="outline"
              size="sm"
              disabled={isBusy}
              className="flex-1"
              onPress={() => {
                if (process.env.EXPO_OS === 'ios') {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
                }
                onReject(approvalId)
              }}
            />
            <Button
              title="Approve & Run"
              variant="primary"
              size="sm"
              loading={isBusy}
              className="flex-1"
              onPress={() => {
                if (process.env.EXPO_OS === 'ios') {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
                }
                onApprove(approvalId)
              }}
            />
          </View>
        ) : approval?.resultJson ? (
          <Text selectable className="text-xs text-muted-foreground leading-4">
            {typeof approval.resultJson === 'string'
              ? approval.resultJson
              : JSON.stringify(approval.resultJson)}
          </Text>
        ) : null}
      </View>
    </View>
  )
}
