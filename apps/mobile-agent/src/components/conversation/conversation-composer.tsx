import { FlashList } from '@shopify/flash-list'
import type { AttachmentDto, WorkspaceMemberSummaryDto } from '@subiza/shared'
import * as DocumentPicker from 'expo-document-picker'
import * as Haptics from 'expo-haptics'
import * as ImagePicker from 'expo-image-picker'
import { useMemo, useState } from 'react'
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { type MacroSummaryDto, uploadAttachment } from '../../lib/api-client'
import { cn } from '../../lib/cn'
import { detectComposerTrigger, replaceComposerTrigger } from '../../lib/composer-triggers'
import { useThemeColors } from '../../lib/theme'
import type { ReplyTarget } from '../../stores/inbox-store'
import { AppIcon } from '../ui/icon'
import { SheetModal } from '../ui/sheet-modal'

type SuggestionItem =
  | { kind: 'macro'; macro: MacroSummaryDto }
  | { kind: 'mention'; member: WorkspaceMemberSummaryDto }

/**
 * Mobile agent composer supporting Public Replies, Internal Notes, quoted replies,
 * inline `#` macro & `@` mention FlashList autocomplete, 1-tap Copilot drafts, and media uploads.
 */
export function ConversationComposer({
  workspaceId,
  value,
  onChangeText,
  replyTarget,
  onClearReplyTarget,
  macros,
  members,
  isSending,
  isGeneratingCopilot,
  onSend,
  onRunMacro,
  onGenerateCopilot
}: {
  workspaceId: string
  value: string
  onChangeText: (text: string) => void
  replyTarget: ReplyTarget | null
  onClearReplyTarget: () => void
  macros: MacroSummaryDto[]
  members: WorkspaceMemberSummaryDto[]
  isSending: boolean
  isGeneratingCopilot: boolean
  onSend: (payload: {
    bodyMarkdown: string
    visibility: 'public' | 'internal'
    attachmentIds: string[]
    replyToEventId?: string
  }) => Promise<void>
  onRunMacro: (macro: MacroSummaryDto) => Promise<void>
  onGenerateCopilot: () => Promise<void>
}) {
  const insets = useSafeAreaInsets()
  const colors = useThemeColors()
  const [visibility, setVisibility] = useState<'public' | 'internal'>('public')
  const [cursorIndex, setCursorIndex] = useState(value.length)
  const [attachments, setAttachments] = useState<AttachmentDto[]>([])
  const [isUploading, setIsUploading] = useState(false)
  const [attachSheetOpen, setAttachSheetOpen] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)

  const activeTrigger = useMemo(
    () => detectComposerTrigger(value, cursorIndex),
    [cursorIndex, value]
  )

  const suggestions = useMemo<SuggestionItem[]>(() => {
    if (!activeTrigger) return []
    const q = activeTrigger.query.toLowerCase()
    if (activeTrigger.kind === 'macro') {
      return macros
        .filter((m) => m.name.toLowerCase().includes(q))
        .slice(0, 8)
        .map((macro) => ({ kind: 'macro', macro }))
    }
    return members
      .filter((m) => m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q))
      .slice(0, 8)
      .map((member) => ({ kind: 'mention', member }))
  }, [activeTrigger, macros, members])

  const handleSelectSuggestion = async (item: SuggestionItem) => {
    if (!activeTrigger) return
    if (process.env.EXPO_OS === 'ios') {
      void Haptics.selectionAsync()
    }
    if (item.kind === 'mention') {
      const next = replaceComposerTrigger(value, activeTrigger, `@[${item.member.userId}]`)
      onChangeText(next.text)
      setCursorIndex(next.cursorIndex)
      return
    }

    const stripped = replaceComposerTrigger(value, activeTrigger, '')
    onChangeText(stripped.text)
    setCursorIndex(stripped.cursorIndex)
    await onRunMacro(item.macro)
  }

  const handleUploadAsset = async (asset: { uri: string; name: string; mimeType: string }) => {
    setAttachSheetOpen(false)
    setUploadError(null)
    setIsUploading(true)
    try {
      const uploaded = await uploadAttachment(workspaceId, asset)
      setAttachments((prev) => [...prev, uploaded])
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'Upload failed')
    } finally {
      setIsUploading(false)
    }
  }

  const pickImage = async (fromCamera: boolean) => {
    const permission = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!permission.granted) {
      setUploadError('Permission is required to access photos or camera.')
      return
    }
    const result = fromCamera
      ? await ImagePicker.launchCameraAsync({ quality: 0.85 })
      : await ImagePicker.launchImageLibraryAsync({ quality: 0.85, mediaTypes: ['images'] })

    if (result.canceled || !result.assets[0]) return
    const asset = result.assets[0]
    await handleUploadAsset({
      uri: asset.uri,
      name: asset.fileName ?? `photo-${Date.now()}.jpg`,
      mimeType: asset.mimeType ?? 'image/jpeg'
    })
  }

  const pickDocument = async () => {
    const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true })
    if (result.canceled || !result.assets[0]) return
    const asset = result.assets[0]
    await handleUploadAsset({
      uri: asset.uri,
      name: asset.name,
      mimeType: asset.mimeType ?? 'application/octet-stream'
    })
  }

  const canSend = (value.trim().length > 0 || attachments.length > 0) && !isSending && !isUploading

  const handleSend = async () => {
    if (!canSend) return
    if (process.env.EXPO_OS === 'ios') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
    }
    const body = value.trim()
    const ids = attachments.map((a) => a.id)
    const replyId = replyTarget?.eventId
    onChangeText('')
    setAttachments([])
    onClearReplyTarget()
    await onSend({
      bodyMarkdown: body,
      visibility,
      attachmentIds: ids,
      ...(replyId ? { replyToEventId: replyId } : {})
    })
  }

  return (
    <View
      className="border-t border-border bg-card"
      style={{ paddingBottom: Math.max(insets.bottom, 8) }}
    >
      {suggestions.length > 0 ? (
        <View className="max-h-48 border-b border-border bg-popover">
          <FlashList
            data={suggestions}
            keyExtractor={(item) =>
              item.kind === 'macro' ? `macro-${item.macro.id}` : `member-${item.member.userId}`
            }
            keyboardShouldPersistTaps="always"
            renderItem={({ item }) => (
              <Pressable
                onPress={() => void handleSelectSuggestion(item)}
                className="flex-row items-center gap-2.5 px-4 py-2.5 border-b border-border/60"
              >
                <View className="h-7 w-7 items-center justify-center rounded-lg bg-primary-subtle">
                  <AppIcon
                    sf={item.kind === 'macro' ? 'bolt.fill' : 'at'}
                    android={item.kind === 'macro' ? 'flash' : 'at'}
                    size={14}
                    color={colors.primaryText}
                  />
                </View>
                <View className="flex-1 min-w-0">
                  <Text numberOfLines={1} className="text-sm font-semibold text-foreground">
                    {item.kind === 'macro' ? `#${item.macro.name}` : item.member.name}
                  </Text>
                  <Text numberOfLines={1} className="text-xs text-muted-foreground">
                    {item.kind === 'macro'
                      ? `${item.macro.actionsJson.length} actions`
                      : item.member.email}
                  </Text>
                </View>
              </Pressable>
            )}
          />
        </View>
      ) : null}

      {replyTarget ? (
        <View className="flex-row items-center gap-2 px-4 py-2 bg-muted/70 border-b border-border">
          <View className="w-0.5 h-7 rounded-full bg-primary" />
          <View className="flex-1 min-w-0">
            <Text numberOfLines={1} className="text-xs font-semibold text-foreground">
              Replying to {replyTarget.authorName}
            </Text>
            <Text numberOfLines={1} className="text-xs text-muted-foreground">
              {replyTarget.previewText}
            </Text>
          </View>
          <Pressable onPress={onClearReplyTarget} hitSlop={8} accessibilityLabel="Cancel reply">
            <AppIcon
              sf="xmark.circle.fill"
              android="close-circle"
              size={18}
              color={colors.subtleForeground}
            />
          </Pressable>
        </View>
      ) : null}

      {attachments.length > 0 || uploadError ? (
        <View className="flex-row flex-wrap items-center gap-2 px-4 pt-2">
          {attachments.map((att) => (
            <View
              key={att.id}
              className="flex-row items-center gap-1.5 rounded-full bg-secondary border border-border px-2.5 py-1"
            >
              <AppIcon sf="paperclip" android="attach" size={12} color={colors.mutedForeground} />
              <Text numberOfLines={1} className="text-xs text-foreground max-w-36">
                {att.filename}
              </Text>
              <Pressable
                onPress={() => setAttachments((prev) => prev.filter((item) => item.id !== att.id))}
                hitSlop={6}
              >
                <AppIcon sf="xmark" android="close" size={12} color={colors.mutedForeground} />
              </Pressable>
            </View>
          ))}
          {uploadError ? <Text className="text-xs text-destructive">{uploadError}</Text> : null}
        </View>
      ) : null}

      <View className="flex-row items-center justify-between px-3 pt-2 pb-1">
        <View className="flex-row items-center rounded-lg bg-muted p-0.5 border border-border">
          <Pressable
            onPress={() => setVisibility('public')}
            className={cn(
              'px-2.5 py-1 rounded-md',
              visibility === 'public' ? 'bg-card' : 'bg-transparent'
            )}
          >
            <Text
              className={cn(
                'text-xs font-semibold',
                visibility === 'public' ? 'text-foreground' : 'text-muted-foreground'
              )}
            >
              Reply
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setVisibility('internal')}
            className={cn(
              'flex-row items-center gap-1 px-2.5 py-1 rounded-md',
              visibility === 'internal' ? 'bg-primary-subtle' : 'bg-transparent'
            )}
          >
            <AppIcon
              sf="lock.fill"
              android="lock-closed"
              size={10}
              color={visibility === 'internal' ? colors.primaryText : colors.mutedForeground}
            />
            <Text
              className={cn(
                'text-xs font-semibold',
                visibility === 'internal' ? 'text-primary-text' : 'text-muted-foreground'
              )}
            >
              Internal Note
            </Text>
          </Pressable>
        </View>

        <View className="flex-row items-center gap-1.5">
          <Pressable
            onPress={() => void onGenerateCopilot()}
            disabled={isGeneratingCopilot}
            className="flex-row items-center gap-1 rounded-full bg-primary-subtle border border-primary/30 px-2.5 py-1"
          >
            {isGeneratingCopilot ? (
              <ActivityIndicator size="small" color={colors.primaryText} />
            ) : (
              <AppIcon sf="sparkles" android="sparkles" size={12} color={colors.primaryText} />
            )}
            <Text className="text-xs font-semibold text-primary-text">Copilot Draft</Text>
          </Pressable>
        </View>
      </View>

      <View className="flex-row items-end gap-2 px-3 pt-1 pb-1">
        <Pressable
          onPress={() => setAttachSheetOpen(true)}
          disabled={isUploading}
          accessibilityLabel="Attach file or photo"
          className="h-10 w-10 items-center justify-center rounded-full bg-muted border border-border"
        >
          {isUploading ? (
            <ActivityIndicator size="small" color={colors.primaryText} />
          ) : (
            <AppIcon sf="plus" android="add" size={20} color={colors.foreground} />
          )}
        </Pressable>

        <View
          className={cn(
            'flex-1 rounded-2xl border px-3.5 py-2 min-h-10 max-h-32 justify-center',
            visibility === 'internal'
              ? 'bg-primary-subtle/50 border-primary/40'
              : 'bg-background border-input'
          )}
          style={{ borderCurve: 'continuous' }}
        >
          <TextInput
            value={value}
            onChangeText={onChangeText}
            onSelectionChange={(e) => setCursorIndex(e.nativeEvent.selection.start)}
            multiline
            placeholder={
              visibility === 'internal'
                ? 'Write an internal note (@mention, #macro)...'
                : 'Write a reply (#macro)...'
            }
            placeholderTextColor={colors.subtleForeground}
            className="text-[15px] leading-5 text-foreground p-0"
          />
        </View>

        <Pressable
          onPress={() => void handleSend()}
          disabled={!canSend}
          accessibilityLabel="Send message"
          className={cn(
            'h-10 w-10 items-center justify-center rounded-full',
            canSend ? 'bg-primary' : 'bg-muted'
          )}
        >
          {isSending ? (
            <ActivityIndicator size="small" color={colors.primaryForeground} />
          ) : (
            <AppIcon
              sf="arrow.up"
              android="send"
              size={18}
              color={canSend ? colors.primaryForeground : colors.subtleForeground}
            />
          )}
        </Pressable>
      </View>

      <SheetModal
        visible={attachSheetOpen}
        title="Add Attachment"
        onClose={() => setAttachSheetOpen(false)}
      >
        <View className="gap-2">
          <Pressable
            onPress={() => void pickImage(true)}
            className="flex-row items-center gap-3 rounded-xl bg-muted px-4 py-3.5"
          >
            <AppIcon sf="camera.fill" android="camera" size={20} color={colors.primaryText} />
            <Text className="text-sm font-semibold text-foreground">Take Photo</Text>
          </Pressable>
          <Pressable
            onPress={() => void pickImage(false)}
            className="flex-row items-center gap-3 rounded-xl bg-muted px-4 py-3.5"
          >
            <AppIcon sf="photo.fill" android="image" size={20} color={colors.primaryText} />
            <Text className="text-sm font-semibold text-foreground">Photo Library</Text>
          </Pressable>
          <Pressable
            onPress={() => void pickDocument()}
            className="flex-row items-center gap-3 rounded-xl bg-muted px-4 py-3.5"
          >
            <AppIcon sf="doc.fill" android="document" size={20} color={colors.primaryText} />
            <Text className="text-sm font-semibold text-foreground">Browse Files</Text>
          </Pressable>
        </View>
      </SheetModal>
    </View>
  )
}
