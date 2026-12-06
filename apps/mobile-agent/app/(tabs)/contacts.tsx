import { FlashList } from '@shopify/flash-list'
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, RefreshControl, Text, TextInput, View } from 'react-native'
import { CompanyRow } from '../../src/components/contacts/company-row'
import { ContactRow } from '../../src/components/contacts/contact-row'
import { AppIcon } from '../../src/components/ui/icon'
import { EmptyState, ErrorState, SkeletonRows } from '../../src/components/ui/state-view'
import { fetchCompanies, fetchContacts } from '../../src/lib/api-client'
import { cn } from '../../src/lib/cn'
import { useThemeColors } from '../../src/lib/theme'
import { useSessionStore } from '../../src/stores/session-store'

export default function ContactsTabScreen() {
  const router = useRouter()
  const colors = useThemeColors()
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId)

  const [segment, setSegment] = useState<'contacts' | 'companies'>('contacts')
  const [search, setSearch] = useState('')

  const contactsQuery = useQuery({
    queryKey: ['contacts', activeWorkspaceId, search],
    queryFn: () => fetchContacts(activeWorkspaceId as string, { search, limit: 60 }),
    enabled: Boolean(activeWorkspaceId) && segment === 'contacts'
  })

  const companiesQuery = useQuery({
    queryKey: ['companies', activeWorkspaceId, search],
    queryFn: () => fetchCompanies(activeWorkspaceId as string, { search, limit: 60 }),
    enabled: Boolean(activeWorkspaceId) && segment === 'companies'
  })

  const activeQuery = segment === 'contacts' ? contactsQuery : companiesQuery

  return (
    <View className="flex-1 bg-background">
      <View className="px-4 pt-3 pb-2.5 gap-2.5 border-b border-border bg-card">
        <View className="flex-row rounded-xl bg-muted p-1 border border-border">
          <Pressable
            onPress={() => setSegment('contacts')}
            className={cn(
              'flex-1 items-center rounded-lg py-1.5',
              segment === 'contacts' ? 'bg-card' : 'bg-transparent'
            )}
          >
            <Text
              className={cn(
                'text-xs font-semibold',
                segment === 'contacts' ? 'text-foreground' : 'text-muted-foreground'
              )}
            >
              Contacts
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setSegment('companies')}
            className={cn(
              'flex-1 items-center rounded-lg py-1.5',
              segment === 'companies' ? 'bg-card' : 'bg-transparent'
            )}
          >
            <Text
              className={cn(
                'text-xs font-semibold',
                segment === 'companies' ? 'text-foreground' : 'text-muted-foreground'
              )}
            >
              Companies
            </Text>
          </Pressable>
        </View>

        <View className="flex-row items-center gap-2 rounded-xl border border-input bg-background px-3 py-2">
          <AppIcon
            sf="magnifyingglass"
            android="search"
            size={16}
            color={colors.subtleForeground}
          />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder={segment === 'contacts' ? 'Filter contacts...' : 'Filter companies...'}
            placeholderTextColor={colors.subtleForeground}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            className="flex-1 text-sm text-foreground p-0"
          />
          {search.length > 0 ? (
            <Pressable onPress={() => setSearch('')} hitSlop={8}>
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

      {activeQuery.isLoading ? (
        <SkeletonRows />
      ) : activeQuery.isError ? (
        <ErrorState
          message={
            activeQuery.error instanceof Error
              ? activeQuery.error.message
              : 'Unable to load directory.'
          }
          onRetry={() => void activeQuery.refetch()}
        />
      ) : segment === 'contacts' ? (
        <FlashList
          data={contactsQuery.data?.contacts ?? []}
          keyExtractor={(item) => item.id}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={contactsQuery.isRefetching}
              onRefresh={() => void contactsQuery.refetch()}
              tintColor={colors.primary}
            />
          }
          ListEmptyComponent={
            <EmptyState
              title="No contacts found"
              description={
                search
                  ? 'Try another name, email, or phone number.'
                  : 'Contacts appear automatically as customers reach out.'
              }
              iconSf="person.2"
              iconAndroid="people-outline"
            />
          }
          renderItem={({ item }) => (
            <ContactRow contact={item} onPress={() => router.push(`/contact/${item.id}`)} />
          )}
        />
      ) : (
        <FlashList
          data={companiesQuery.data?.companies ?? []}
          keyExtractor={(item) => item.id}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={companiesQuery.isRefetching}
              onRefresh={() => void companiesQuery.refetch()}
              tintColor={colors.primary}
            />
          }
          ListEmptyComponent={
            <EmptyState
              title="No companies found"
              description={
                search
                  ? 'No companies match your search query.'
                  : 'Create companies in Subiza to organize B2B customer accounts.'
              }
              iconSf="building.2"
              iconAndroid="business-outline"
            />
          }
          renderItem={({ item }) => (
            <CompanyRow company={item} onPress={() => router.push(`/company/${item.id}`)} />
          )}
        />
      )}
    </View>
  )
}
