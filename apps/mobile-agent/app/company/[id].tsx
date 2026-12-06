import { useQuery } from '@tanstack/react-query'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { ScrollView, Text, View } from 'react-native'
import { ContactRow } from '../../src/components/contacts/contact-row'
import { CustomAttributesList } from '../../src/components/contacts/custom-attributes-list'
import { Avatar } from '../../src/components/ui/avatar'
import { ErrorState, SkeletonRows } from '../../src/components/ui/state-view'
import { fetchCompanyDetail } from '../../src/lib/api-client'
import { useSessionStore } from '../../src/stores/session-store'

export default function CompanyDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const companyId = Array.isArray(id) ? (id[0] ?? '') : (id ?? '')
  const router = useRouter()
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId)

  const detailQuery = useQuery({
    queryKey: ['company-detail', activeWorkspaceId, companyId],
    queryFn: () => fetchCompanyDetail(activeWorkspaceId as string, companyId),
    enabled: Boolean(activeWorkspaceId && companyId)
  })

  if (detailQuery.isLoading) {
    return (
      <View className="flex-1 bg-background">
        <SkeletonRows count={4} />
      </View>
    )
  }

  if (detailQuery.isError || !detailQuery.data?.company) {
    return (
      <ErrorState
        message={
          detailQuery.error instanceof Error ? detailQuery.error.message : 'Company not found.'
        }
        onRetry={() => void detailQuery.refetch()}
      />
    )
  }

  const { company, contacts } = detailQuery.data

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: 16, gap: 18, paddingBottom: 40 }}
    >
      <Stack.Screen options={{ title: company.name }} />
      <View
        className="rounded-2xl bg-card border border-border p-4 flex-row items-center gap-3.5"
        style={{ borderCurve: 'continuous' }}
      >
        <Avatar name={company.name} imageUrl={company.logoUrl} size={54} />
        <View className="flex-1 min-w-0 gap-1">
          <Text selectable className="text-lg font-bold text-foreground">
            {company.name}
          </Text>
          {company.domain ? (
            <Text selectable className="text-sm text-primary-text font-medium">
              {company.domain}
            </Text>
          ) : null}
          {company.description ? (
            <Text selectable className="text-xs text-muted-foreground leading-4">
              {company.description}
            </Text>
          ) : null}
        </View>
      </View>

      <View className="gap-2">
        <Text className="text-xs font-semibold uppercase tracking-wider text-subtle-foreground">
          Company Attributes
        </Text>
        <CustomAttributesList attributes={company.attributes} />
      </View>

      <View className="gap-2">
        <Text className="text-xs font-semibold uppercase tracking-wider text-subtle-foreground">
          Contacts ({contacts.length})
        </Text>
        <View
          className="rounded-2xl overflow-hidden border border-border bg-card"
          style={{ borderCurve: 'continuous' }}
        >
          {contacts.length === 0 ? (
            <Text className="text-sm text-muted-foreground p-4">No contacts linked yet.</Text>
          ) : (
            contacts.map((contact) => (
              <ContactRow
                key={contact.id}
                contact={contact}
                onPress={() => router.push(`/contact/${contact.id}`)}
              />
            ))
          )}
        </View>
      </View>
    </ScrollView>
  )
}
