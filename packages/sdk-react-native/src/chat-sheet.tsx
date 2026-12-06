import { getBrandForeground, resolveBrandColor } from '@subiza/shared/design-tokens/contrast'
import { useCallback, useEffect, useState } from 'react'
import {
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native'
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

function buildWidgetWsUrl(apiUrl: string, widgetToken: string): string {
  const base = apiUrl.replace(/^http(s?):\/\//i, 'ws$1://').replace(/\/+$/, '')
  return `${base}/ws/widget?token=${encodeURIComponent(widgetToken)}`
}

/** React Native chat sheet with live WebSocket updates and polling fallback. */
export function SubizaChatSheet({
  client,
  widgetToken,
  conversationId: initialConversationId,
  visible,
  onClose,
  brandColor = '#D6A829',
  onPickAttachments
}: SubizaChatSheetProps) {
  const [messages, setMessages] = useState<NativeWidgetMessage[]>([])
  const [conversationId, setConversationId] = useState(initialConversationId ?? null)
  const [draft, setDraft] = useState('')
  const [pendingAttachmentIds, setPendingAttachmentIds] = useState<string[]>([])
  const [attaching, setAttaching] = useState(false)
  const [sending, setSending] = useState(false)
  const [wsConnected, setWsConnected] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const resolvedBrand = resolveBrandColor(brandColor)
  const brandForeground = getBrandForeground(resolvedBrand)

  useEffect(() => {
    if (initialConversationId !== undefined) {
      setConversationId(initialConversationId)
    }
  }, [initialConversationId])

  const loadMessages = useCallback(async () => {
    if (!conversationId) return
    const result = await client.listWidgetMessages({ widgetToken, conversationId })
    setMessages(result.messages)
  }, [client, widgetToken, conversationId])

  useEffect(() => {
    if (!visible || !conversationId) return
    let cancelled = false
    loadMessages().catch((err) => {
      if (!cancelled) setError(err instanceof Error ? err.message : String(err))
    })
    return () => {
      cancelled = true
    }
  }, [loadMessages, conversationId, visible])

  useEffect(() => {
    if (!visible || !widgetToken || typeof WebSocket === 'undefined') {
      setWsConnected(false)
      return
    }
    let disposed = false
    const socket = new WebSocket(buildWidgetWsUrl(client.apiUrl, widgetToken))

    socket.onopen = () => {
      if (disposed) {
        socket.close()
        return
      }
      setWsConnected(true)
      socket.send(JSON.stringify({ type: 'sync', lastSeq: 0 }))
    }

    socket.onmessage = (event) => {
      if (disposed) return
      try {
        const data = JSON.parse(String(event.data)) as {
          type?: string
          message?: NativeWidgetMessage
          events?: NativeWidgetMessage[]
        }
        if (data.type === 'timeline.event.created' && data.message) {
          const incoming = data.message
          if (conversationId && incoming.conversationId !== conversationId) return
          if (!conversationId) setConversationId(incoming.conversationId)
          setMessages((prev) =>
            prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
          )
        } else if (data.type === 'sync.batch' && Array.isArray(data.events)) {
          const scoped = conversationId
            ? data.events.filter((item) => item.conversationId === conversationId)
            : data.events
          if (scoped.length === 0) return
          setMessages((prev) => {
            const seen = new Set(prev.map((m) => m.id))
            const next = [...prev]
            for (const item of scoped) {
              if (!seen.has(item.id)) next.push(item)
            }
            return next.sort((a, b) => a.seqNum - b.seqNum)
          })
        } else if (data.type === 'sync.required') {
          void loadMessages().catch(() => undefined)
        }
      } catch {
        // Ignore malformed WS frames
      }
    }

    socket.onclose = () => {
      if (!disposed) setWsConnected(false)
    }

    return () => {
      disposed = true
      setWsConnected(false)
      socket.close()
    }
  }, [client.apiUrl, conversationId, loadMessages, visible, widgetToken])

  useEffect(() => {
    if (!visible || !conversationId || wsConnected) return
    const timer = setInterval(() => {
      void loadMessages().catch(() => undefined)
    }, 5000)
    return () => clearInterval(timer)
  }, [conversationId, loadMessages, visible, wsConnected])

  async function pickAttachments() {
    if (!onPickAttachments || attaching) return
    setAttaching(true)
    setError(null)
    try {
      const ids = await onPickAttachments()
      if (ids.length > 0) {
        setPendingAttachmentIds((prev) => [...prev, ...ids])
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setAttaching(false)
    }
  }

  async function send() {
    const bodyMarkdown = draft.trim()
    if ((!bodyMarkdown && pendingAttachmentIds.length === 0) || sending) return
    setSending(true)
    setError(null)
    try {
      const result = await client.sendWidgetMessage({
        widgetToken,
        ...(conversationId ? { conversationId } : {}),
        bodyMarkdown: bodyMarkdown || '(attachment)',
        ...(pendingAttachmentIds.length > 0 ? { attachmentIds: pendingAttachmentIds } : {})
      })
      setConversationId(result.conversationId)
      setMessages((current) =>
        current.some((m) => m.id === result.message.id) ? current : [...current, result.message]
      )
      setDraft('')
      setPendingAttachmentIds([])
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSending(false)
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <SafeAreaView style={styles.sheet}>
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
                    ? [styles.customerBubble, { backgroundColor: resolvedBrand }]
                    : styles.agentBubble
                ]}
              >
                {item.actorName ? (
                  <Text
                    style={[
                      styles.actor,
                      item.actorType === 'contact' ? { color: brandForeground } : null
                    ]}
                  >
                    {item.actorName}
                  </Text>
                ) : null}
                <Text
                  style={
                    item.actorType === 'contact'
                      ? [styles.customerText, { color: brandForeground }]
                      : styles.agentText
                  }
                >
                  {item.bodyMarkdown}
                </Text>
                {item.attachments?.map((attachment) => (
                  <Text
                    key={attachment.id}
                    style={[
                      styles.attachment,
                      item.actorType === 'contact' ? { color: brandForeground } : null
                    ]}
                  >
                    Attachment: {attachment.filename}
                  </Text>
                ))}
              </View>
            )}
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.composer}>
            {onPickAttachments ? (
              <Pressable
                onPress={pickAttachments}
                disabled={attaching}
                accessibilityLabel="Attach files"
                style={styles.attach}
              >
                <Text style={styles.attachText}>
                  {pendingAttachmentIds.length > 0 ? `+${pendingAttachmentIds.length}` : '+'}
                </Text>
              </Pressable>
            ) : null}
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
              style={[styles.send, { backgroundColor: resolvedBrand }]}
            >
              <Text style={[styles.sendText, { color: brandForeground }]}>
                {sending ? '…' : 'Send'}
              </Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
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
  customerText: { color: '#09090B' },
  agentText: { color: '#111827' },
  attachment: { marginTop: 5, fontSize: 12, textDecorationLine: 'underline' },
  error: { color: '#dc2626', paddingHorizontal: 14, paddingBottom: 6 },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    padding: 12,
    borderTopWidth: 1,
    borderTopColor: '#e5e7eb'
  },
  attach: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 40,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#d1d5db'
  },
  attachText: { fontSize: 16, fontWeight: '600', color: '#374151' },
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
  sendText: { fontWeight: '700' }
})
