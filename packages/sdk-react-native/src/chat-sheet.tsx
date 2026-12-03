import { useEffect, useState } from 'react'
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import type { NativeWidgetMessage, SubizaMobileClient } from './index'

export interface SubizaChatSheetProps {
  client: SubizaMobileClient
  widgetToken: string
  conversationId?: string | null
  visible: boolean
  onClose(): void
  brandColor?: string
  /** Host-supplied picker/upload integration returning uploaded Subiza attachment ids. Keeping
   * picker dependencies host-owned lets the same SDK run in Expo and bare React Native apps. */
  onPickAttachments?: (() => Promise<string[]>) | undefined
}

/** Lightweight React Native chat sheet backed by the same widget API as the web embed. */
export function SubizaChatSheet({
  client,
  widgetToken,
  conversationId: initialConversationId,
  visible,
  onClose,
  brandColor = '#2563eb',
  onPickAttachments
}: SubizaChatSheetProps) {
  const [messages, setMessages] = useState<NativeWidgetMessage[]>([])
  const [conversationId, setConversationId] = useState(initialConversationId ?? null)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!visible || !conversationId) return
    let cancelled = false
    client
      .listWidgetMessages({ widgetToken, conversationId })
      .then((result) => {
        if (!cancelled) setMessages(result.messages)
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      })
    return () => {
      cancelled = true
    }
  }, [client, widgetToken, conversationId, visible])

  async function send() {
    const bodyMarkdown = draft.trim()
    if (!bodyMarkdown || sending) return
    setSending(true)
    setError(null)
    try {
      const attachmentIds = onPickAttachments ? await onPickAttachments() : undefined
      const result = await client.sendWidgetMessage({
        widgetToken,
        ...(conversationId ? { conversationId } : {}),
        bodyMarkdown,
        ...(attachmentIds?.length ? { attachmentIds } : {})
      })
      setConversationId(result.conversationId)
      setMessages((current) => [...current, result.message])
      setDraft('')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSending(false)
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>Support</Text>
            <Pressable onPress={onClose} accessibilityLabel="Close chat">
              <Text style={styles.close}>×</Text>
            </Pressable>
          </View>
          <FlatList
            data={messages}
            keyExtractor={(item) => item.id}
            style={styles.messages}
            renderItem={({ item }) => (
              <View
                style={[
                  styles.bubble,
                  item.actorType === 'contact'
                    ? [styles.customerBubble, { backgroundColor: brandColor }]
                    : styles.agentBubble
                ]}
              >
                {item.actorName ? <Text style={styles.actor}>{item.actorName}</Text> : null}
                <Text style={item.actorType === 'contact' ? styles.customerText : styles.agentText}>
                  {item.bodyMarkdown}
                </Text>
                {item.attachments?.map((attachment) => (
                  <Text key={attachment.id} style={styles.attachment}>
                    Attachment: {attachment.filename}
                  </Text>
                ))}
              </View>
            )}
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.composer}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder="Write a message…"
              multiline
              style={styles.input}
            />
            <Pressable
              onPress={send}
              disabled={sending}
              style={[styles.send, { backgroundColor: brandColor }]}
            >
              <Text style={styles.sendText}>{sending ? '…' : 'Send'}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,.35)', justifyContent: 'flex-end' },
  sheet: {
    minHeight: '72%',
    maxHeight: '92%',
    backgroundColor: 'white',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: 'hidden'
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb'
  },
  title: { fontSize: 18, fontWeight: '700' },
  close: { fontSize: 30, lineHeight: 30, color: '#6b7280' },
  messages: { flex: 1, padding: 12 },
  bubble: { maxWidth: '84%', borderRadius: 16, padding: 10, marginVertical: 4 },
  customerBubble: { alignSelf: 'flex-end' },
  agentBubble: { alignSelf: 'flex-start', backgroundColor: '#f3f4f6' },
  actor: { fontSize: 11, color: '#6b7280', marginBottom: 2 },
  customerText: { color: 'white' },
  agentText: { color: '#111827' },
  attachment: { marginTop: 5, fontSize: 12, textDecorationLine: 'underline' },
  error: { color: '#dc2626', paddingHorizontal: 14, paddingBottom: 6 },
  composer: {
    flexDirection: 'row',
    gap: 8,
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: '#e5e7eb'
  },
  input: {
    flex: 1,
    minHeight: 42,
    maxHeight: 110,
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8
  },
  send: { alignSelf: 'flex-end', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 10 },
  sendText: { color: 'white', fontWeight: '700' }
})
