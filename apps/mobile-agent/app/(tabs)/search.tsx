import { FlashList } from '@shopify/flash-list'
import type { ContactSummaryDto, ConversationSummaryDto } from '@subiza/shared'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useEffect, useMemo, useState } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { ContactRow } from '../../src/components/contacts/contact-row'
import { ConversationRow } from '../../src/components/inbox/conversation-row'
import { AppIcon } from '../../src/components/ui/icon'
import { EmptyState, ErrorState, SkeletonRows } from '../../src/components/ui/state-view'
import { fetchContacts, fetchConversations } from '../../src/lib/api-client'
import { useThemeColors } from '../../src/lib/theme'
import { useSessionStore } from '../../src/stores/session-store'

type SearchRow =
  | { kind: 'header'; id: string; title: string }
  | { kind: 'conversation'; id: string; data: ConversationSummaryDto }
  | { kind: 'contact'; id: string; data: ContactSummaryDto }

export default function SearchTabScreen() {
  const router = useRouter()
  const colors = useThemeColors()
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId)

  const [queryText, setQueryText] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(queryText.trim())
    }, 260)
    return () => clearTimeout(timer)
  }, [queryText])

  const searchEnabled = Boolean(activeWorkspaceId) && debouncedQuery.length >= 2

  const convSearch = useQuery({
    queryKey: ['search-conversations', activeWorkspaceId, debouncedQuery],
    queryFn: () =>
      fetchConversations(activeWorkspaceId as string, {
        view: 'all_open',
        search: debouncedQuery,
        limit: 25
      }),
    enabled: searchEnabled
  })

  const contactSearch = useQuery({
    queryKey: ['search-contacts', activeWorkspaceId, debouncedQuery],
    queryFn: () =>
      fetchContacts(activeWorkspaceId as string, {
        search: debouncedQuery,
        limit: 25
      }),
    enabled: searchEnabled
  })

  const rows = useMemo<SearchRow[]>(() => {
    const items: SearchRow[] = []
    const convs = convSearch.data?.conversations ?? []
    const contacts = contactSearch.data?.contacts ?? []

    if (convs.length > 0) {
      items.push({ kind: 'header', id: 'hdr-conv', title: `Conversations (${convs.length})` })
      for (const conv of convs) {
        items.push({ kind: 'conversation', id: `conv-${conv.id}`, data: conv })
      }
    }
    if (contacts.length > 0) {
      items.push({ kind: 'header', id: 'hdr-contact', title: `Contacts (${contacts.length})` })
      for (const contact of contacts) {
        items.push({ kind: 'contact', id: `contact-${contact.id}`, data: contact })
      }
    }
    return items
  }, [contactSearch.data?.contacts, convSearch.data?.conversations])

  const isLoading = searchEnabled && (convSearch.isLoading || contactSearch.isLoading)
  const isError = searchEnabled && (convSearch.isError || contactSearch.isError)

  return (
    <View className="flex-1 bg-background">
      <View className="px-4 py-3 border-b border-border bg-card">
        <View className="flex-row items-center gap-2 rounded-xl border border-input bg-background px-3 py-2.5">
          <AppIcon
            sf="magnifyingglass"
            android="search"
            size={16}
            color={colors.subtleForeground}
          />
          <TextInput
            value={queryText}
            onChangeText={setQueryText}
            placeholder="Search conversations, subjects, or contacts..."
            placeholderTextColor={colors.subtleForeground}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            className="flex-1 text-sm text-foreground p-0"
          />
          {queryText.length > 0 ? (
            <Pressable onPress={() => setQueryText('')} hitSlop={8}>
              <AppIcon
                sf="xmark.circle.fill"
                android="close-circle"
                size={16}
                color={colors.subtleForeground}
              />
            </Pressable>
          ) : null}
        </View>
      </View>

      {!searchEnabled ? (
        <EmptyState
          title="Search your workspace"
          description="Type at least 2 characters to search across conversations and contacts."
          iconSf="magnifyingglass"
          iconAndroid="search"
        />
      ) : isLoading ? (
        <SkeletonRows />
      ) : isError ? (
        <ErrorState
          message="Search failed. Check your connection and try again."
          onRetry={() => {
            void convSearch.refetch()
            void contactSearch.refetch()
          }}
        />
      ) : (
        <FlashList
          data={rows}
          keyExtractor={(item) => item.id}
          getItemType={(item) => item.kind}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <EmptyState
              title="No matching results"
              description={`Nothing matched "${debouncedQuery}".`}
              iconSf="doc.text.magnifyingglass"
              iconAndroid="search-outline"
            />
          }
          renderItem={({ item }) => {
            if (item.kind === 'header') {
              return (
                <View className="px-4 py-2 bg-muted border-b border-border">
                  <Text className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    {item.title}
                  </Text>
                </View>
              )
            }
            if (item.kind === 'conversation') {
              return (
                <ConversationRow
                  conversation={item.data}
                  onPress={() => router.push(`/conversation/${item.data.id}`)}
                />
              )
            }
            return (
              <ContactRow
                contact={item.data}
                onPress={() => router.push(`/contact/${item.data.id}`)}
              />
            )
          }}
        />
      )}
    </View>
  )
}
