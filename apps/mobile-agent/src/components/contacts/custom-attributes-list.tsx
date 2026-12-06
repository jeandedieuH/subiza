import { Text, View } from 'react-native'

export function CustomAttributesList({ attributes }: { attributes: Record<string, unknown> }) {
  const entries = Object.entries(attributes).filter(
    ([, val]) => val !== null && val !== undefined && String(val).length > 0
  )

  if (entries.length === 0) {
    return <Text className="text-sm text-muted-foreground">No custom attributes recorded yet.</Text>
  }

  return (
    <View
      className="rounded-xl bg-card border border-border overflow-hidden"
      style={{ borderCurve: 'continuous' }}
    >
      {entries.map(([key, value], index) => (
        <View
          key={key}
          className={`flex-row items-center justify-between px-4 py-3 ${
            index < entries.length - 1 ? 'border-b border-border' : ''
          }`}
        >
          <Text className="text-xs font-medium text-muted-foreground">{key}</Text>
          <Text selectable className="text-sm font-medium text-foreground max-w-[60%] text-right">
            {typeof value === 'object' ? JSON.stringify(value) : String(value)}
          </Text>
        </View>
      ))}
    </View>
  )
}
