import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { KeyboardAwareScrollView, KeyboardToolbar } from 'react-native-keyboard-controller'
import { CustomAttributesList } from '../../src/components/contacts/custom-attributes-list'
import { ConversationRow } from '../../src/components/inbox/conversation-row'
import { Avatar } from '../../src/components/ui/avatar'
import { Badge } from '../../src/components/ui/badge'
import { Button } from '../../src/components/ui/button'
import { AppIcon } from '../../src/components/ui/icon'
import { ErrorState, SkeletonRows } from '../../src/components/ui/state-view'
import {
  createContactNote,
  fetchContactConversations,
  fetchContactDetail,
  fetchContactNotes
} from '../../src/lib/api-client'
import { formatRelativeTime } from '../../src/lib/format'
import { useThemeColors } from '../../src/lib/theme'
import { useSessionStore } from '../../src/stores/session-store'

export default function ContactDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const contactId = Array.isArray(id) ? (id[0] ?? '') : (id ?? '')
  const router = useRouter()
  const colors = useThemeColors()
  const queryClient = useQueryClient()
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId)

  const [noteDraft, setNoteDraft] = useState('')

  const detailQuery = useQuery({
    queryKey: ['contact-detail', activeWorkspaceId, contactId],
    queryFn: () => fetchContactDetail(activeWorkspaceId as string, contactId),
    enabled: Boolean(activeWorkspaceId && contactId)
  })

  const notesQuery = useQuery({
    queryKey: ['contact-notes', activeWorkspaceId, contactId],
    queryFn: () => fetchContactNotes(activeWorkspaceId as string, contactId),
    enabled: Boolean(activeWorkspaceId && contactId)
  })

  const conversationsQuery = useQuery({
    queryKey: ['contact-conversations', activeWorkspaceId, contactId],
    queryFn: () => fetchContactConversations(activeWorkspaceId as string, contactId),
    enabled: Boolean(activeWorkspaceId && contactId)
  })

  const addNoteMutation = useMutation({
    mutationFn: (bodyMarkdown: string) =>
      createContactNote(activeWorkspaceId as string, contactId, bodyMarkdown),
    onSuccess: () => {
      setNoteDraft('')
      void queryClient.invalidateQueries({
        queryKey: ['contact-notes', activeWorkspaceId, contactId]
      })
    }
  })

  if (detailQuery.isLoading) {
    return (
      <View className="flex-1 bg-background">
        <SkeletonRows count={4} />
      </View>
    )
  }

  if (detailQuery.isError || !detailQuery.data?.contact) {
    return (
      <ErrorState
        message={
          detailQuery.error instanceof Error ? detailQuery.error.message : 'Contact not found.'
        }
        onRetry={() => void detailQuery.refetch()}
      />
    )
  }

  const contact = detailQuery.data.contact
  const title = contact.name ?? contact.primaryEmail ?? contact.phone ?? 'Contact'

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen options={{ title }} />
      <KeyboardAwareScrollView
        bottomOffset={24}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, gap: 18, paddingBottom: 40 }}
      >
        <View
          className="rounded-2xl bg-card border border-border p-4 flex-row items-center gap-3.5"
          style={{ borderCurve: 'continuous' }}
        >
          <Avatar name={title} imageUrl={contact.avatarUrl} size={56} />
          <View className="flex-1 min-w-0 gap-1">
            <Text selectable className="text-lg font-bold text-foreground">
              {title}
            </Text>
            {contact.primaryEmail ? (
              <Text selectable className="text-sm text-muted-foreground">
                {contact.primaryEmail}
              </Text>
            ) : null}
            {contact.phone ? (
              <Text selectable className="text-sm text-muted-foreground">
                {contact.phone}
              </Text>
            ) : null}
            <View className="flex-row flex-wrap gap-1.5 pt-1">
              {contact.blockedAt ? <Badge label="Blocked" tone="destructive" /> : null}
              {contact.location ? <Badge label={contact.location} tone="muted" /> : null}
              {contact.locale ? (
                <Badge label={contact.locale.toUpperCase()} tone="default" />
              ) : null}
            </View>
          </View>
        </View>

        {contact.companyId && contact.companyName ? (
          <Pressable
            onPress={() => router.push(`/company/${contact.companyId}`)}
            className="flex-row items-center justify-between rounded-2xl bg-card border border-border px-4 py-3.5"
            style={{ borderCurve: 'continuous' }}
          >
            <View className="flex-row items-center gap-3">
              <AppIcon
                sf="building.2.fill"
                android="business"
                size={18}
                color={colors.primaryText}
              />
              <View>
                <Text className="text-xs text-muted-foreground">Company</Text>
                <Text className="text-sm font-semibold text-foreground">{contact.companyName}</Text>
              </View>
            </View>
            <AppIcon
              sf="chevron.right"
              android="chevron-forward"
              size={16}
              color={colors.subtleForeground}
            />
          </Pressable>
        ) : null}

        <View className="gap-2">
          <Text className="text-xs font-semibold uppercase tracking-wider text-subtle-foreground">
            Custom Attributes
          </Text>
          <CustomAttributesList attributes={contact.attributes} />
        </View>

        <View className="gap-2.5">
          <Text className="text-xs font-semibold uppercase tracking-wider text-subtle-foreground">
            Contact Notes
          </Text>
          <View
            className="rounded-2xl bg-card border border-border p-3 gap-2.5"
            style={{ borderCurve: 'continuous' }}
          >
            <TextInput
              value={noteDraft}
              onChangeText={setNoteDraft}
              multiline
              placeholder="Add an internal CRM note about this customer..."
              placeholderTextColor={colors.subtleForeground}
              className="text-sm text-foreground min-h-14"
            />
            <Button
              title="Add Note"
              size="sm"
              loading={addNoteMutation.isPending}
              disabled={noteDraft.trim().length === 0}
              onPress={() => void addNoteMutation.mutateAsync(noteDraft.trim())}
            />
          </View>

          {(notesQuery.data?.notes ?? []).map((note) => (
            <View
              key={note.id}
              className="rounded-xl bg-primary-subtle/50 border border-primary/25 p-3.5 gap-1.5"
              style={{ borderCurve: 'continuous' }}
            >
              <View className="flex-row items-center justify-between">
                <Text className="text-xs font-semibold text-primary-text">
                  {note.source === 'ai_memory' ? 'AI Memory' : (note.authorName ?? 'Agent')}
                </Text>
                <Text
                  className="text-[11px] text-subtle-foreground"
                  style={{ fontVariant: ['tabular-nums'] }}
                >
                  {formatRelativeTime(note.createdAt)}
                </Text>
              </View>
              <Text selectable className="text-sm text-foreground leading-5">
                {note.bodyMarkdown}
              </Text>
            </View>
          ))}
        </View>

        <View className="gap-2">
          <Text className="text-xs font-semibold uppercase tracking-wider text-subtle-foreground">
            Previous Conversations ({conversationsQuery.data?.conversations.length ?? 0})
          </Text>
          <View
            className="rounded-2xl overflow-hidden border border-border bg-card"
            style={{ borderCurve: 'continuous' }}
          >
            {(conversationsQuery.data?.conversations ?? []).length === 0 ? (
              <Text className="text-sm text-muted-foreground p-4">No conversations yet.</Text>
            ) : (
              (conversationsQuery.data?.conversations ?? []).map((conv) => (
                <ConversationRow
                  key={conv.id}
                  conversation={conv}
                  onPress={() => router.push(`/conversation/${conv.id}`)}
                />
              ))
            )}
          </View>
        </View>
      </KeyboardAwareScrollView>
      <KeyboardToolbar />
    </View>
  )
}
