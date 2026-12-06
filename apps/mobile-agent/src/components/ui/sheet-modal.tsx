import { Modal, Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useThemeColors } from '../../lib/theme'
import { AppIcon } from './icon'

/** Reusable modal bottom sheet respecting safe areas and Subiza surface tokens. */
export function SheetModal({
  visible,
  title,
  onClose,
  children
}: {
  visible: boolean
  title: string
  onClose: () => void
  children: React.ReactNode
}) {
  const insets = useSafeAreaInsets()
  const colors = useThemeColors()

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View className="flex-1 justify-end bg-black/50">
        <Pressable className="flex-1" onPress={onClose} accessibilityLabel="Dismiss sheet" />
        <View
          className="rounded-t-2xl bg-card border-t border-border px-4 pt-3"
          style={{
            paddingBottom: Math.max(insets.bottom, 16),
            borderCurve: 'continuous'
          }}
        >
          <View className="self-center h-1 w-10 rounded-full bg-border mb-3" />
          <View className="flex-row items-center justify-between pb-3 border-b border-border">
            <Text className="text-base font-semibold text-foreground">{title}</Text>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close"
              className="h-8 w-8 items-center justify-center rounded-full bg-muted"
            >
              <AppIcon sf="xmark" android="close" size={16} color={colors.mutedForeground} />
            </Pressable>
          </View>
          <View className="pt-3">{children}</View>
        </View>
      </View>
    </Modal>
  )
}
