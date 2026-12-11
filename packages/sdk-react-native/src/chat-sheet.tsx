import type {
  SubizaControllerMessage,
  SubizaConversationController,
  SubizaConversationState,
  SubizaSession
} from '@subiza/core/client'
import { useCallback, useEffect, useMemo, useState } from 'react'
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
import { getBrandForeground, resolveBrandColor } from './brand-contrast'

export interface SubizaChatSheetProps {
  session: SubizaSession
  visible: boolean
  onClose(): void
  brandColor?: string
  /**
   * Omit to follow the session's current conversation (the common single-inbox
   * case); pass a string to pin a specific conversation or `null` to force a
   * fresh one.
   */
  conversationId?: string | null | undefined
  /**
   * Host-supplied picker integration returning files to upload. The sheet
   * uploads them through the session's attachment endpoint, so hosts only
   * adapt their picker of choice (Expo image picker, document picker, …).
   */
  onPickAttachments?:
    | (() => Promise<Array<Blob | { uri: string; name: string; type: string }>>)
    | undefined
}

function deliveryIndicator(message: SubizaControllerMessage): {
  text: string
  read: boolean
} | null {
  if (message.localState === 'pending') return { text: '…', read: false }
  if (message.localState === 'failed') return { text: '!', read: false }
  if (message.actorType !== 'contact') return null
  if (message.deliveryStatus === 'read' || message.readAt) return { text: '✓✓', read: true }
  if (message.deliveryStatus === 'delivered') return { text: '✓✓', read: false }
  return { text: '✓', read: false }
}

function typingLabel(state: SubizaConversationState): string | null {
  if (state.typingActors.length === 0) return null
  const names = state.typingActors.map((actor) => actor.name).filter(Boolean)
  if (names.length === 0) return 'Support is typing…'
  if (names.length === 1) return `${names[0]} is typing…`
  return 'Support is typing…'
}

/**
 * React Native chat sheet bound to the core conversation controller: realtime
 * updates with polling fallback, optimistic sends, typing indicators in both
 * directions, and read receipts. All protocol logic lives in `@subiza/core`;
 * this component is only composition and rendering.
 */
export function SubizaChatSheet({
  session,
  visible,
  onClose,
  brandColor = '#D6A829',
  conversationId,
  onPickAttachments
}: SubizaChatSheetProps) {
  const controller: SubizaConversationController = useMemo(
    () =>
      conversationId === undefined
        ? session.conversation()
        : session.conversation({ conversationId }),
    [session, conversationId]
  )
  const [state, setState] = useState<SubizaConversationState>(() => controller.getState())
  const [draft, setDraft] = useState('')
  const [pendingUploads, setPendingUploads] = useState<Array<{ id: string; name: string }>>([])
  const [attaching, setAttaching] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const resolvedBrand = resolveBrandColor(brandColor)
  const brandForeground = getBrandForeground(resolvedBrand)

  useEffect(() => {
    setState(controller.getState())
    const unsubscribe = controller.subscribe(setState)
    return () => {
      unsubscribe()
      controller.destroy()
    }
  }, [controller])

  // Read receipts fire only while the sheet is actually visible — reading is a
  // user action, not a network event. New support messages arriving while open
  // re-trigger through the messages dependency.
  const newestSupportSeq = state.messages.reduce(
    (max, message) =>
      !message.localState && message.actorType !== 'contact' ? Math.max(max, message.seqNum) : max,
    0
  )
  useEffect(() => {
    if (visible && newestSupportSeq > 0) controller.markRead()
  }, [visible, controller, newestSupportSeq])

  // Closing the sheet ends any in-flight typing notification.
  useEffect(() => {
    if (!visible) controller.setTyping(false)
  }, [visible, controller])

  const updateDraft = useCallback(
    (value: string) => {
      setDraft(value)
      controller.setTyping(value.trim().length > 0)
    },
    [controller]
  )

  async function pickAttachments() {
    if (!onPickAttachments || attaching) return
    setAttaching(true)
    setError(null)
    try {
      const files = await onPickAttachments()
      for (const file of files) {
        const name = file instanceof Blob ? 'attachment' : file.name
        const result = await session.attachments.upload({ file })
        setPendingUploads((prev) => [...prev, { id: result.attachment.id, name }])
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setAttaching(false)
    }
  }

  async function send() {
    const bodyMarkdown = draft.trim()
    const attachmentIds = pendingUploads.map((upload) => upload.id)
    if ((!bodyMarkdown && attachmentIds.length === 0) || state.sending) return
    setError(null)
    await controller.send({
      bodyMarkdown: bodyMarkdown || '(attachment)',
      ...(attachmentIds.length > 0 ? { attachmentIds } : {})
    })
    const postSend = controller.getState()
    if (!postSend.error) {
      setDraft('')
      setPendingUploads([])
    } else {
      setError(postSend.error)
    }
  }

  const typingText = typingLabel(state)

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <SafeAreaView style={styles.sheet}>
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>Support</Text>
              {state.supportOnline ? <Text style={styles.presence}>Online</Text> : null}
            </View>
            <Pressable onPress={onClose} accessibilityLabel="Close chat">
              <Text style={styles.close}>×</Text>
            </Pressable>
          </View>
          <FlatList
            data={state.messages}
            keyExtractor={(item) => item.localId ?? item.id}
            style={styles.messages}
            renderItem={({ item }) => {
              const isContact = item.actorType === 'contact'
              const indicator = deliveryIndicator(item)
              const failed = item.localState === 'failed'
              const bubble = (
                <View
                  style={[
                    styles.bubble,
                    isContact
                      ? [styles.customerBubble, { backgroundColor: resolvedBrand }]
                      : styles.agentBubble,
                    item.localState === 'pending' ? styles.pendingBubble : null,
                    failed ? styles.failedBubble : null
                  ]}
                >
                  {item.actorName ? (
                    <Text style={[styles.actor, isContact ? { color: brandForeground } : null]}>
                      {item.actorName}
                    </Text>
                  ) : null}
                  <Text
                    style={
                      isContact
                        ? [styles.customerText, { color: brandForeground }]
                        : styles.agentText
                    }
                  >
                    {item.bodyMarkdown}
                  </Text>
                  {item.attachments?.map((attachment) => (
                    <Text
                      key={attachment.id}
                      style={[styles.attachment, isContact ? { color: brandForeground } : null]}
                    >
                      Attachment: {attachment.filename}
                    </Text>
                  ))}
                  <View style={styles.metaRow}>
                    {failed ? <Text style={styles.failedLabel}>Failed — tap to retry</Text> : null}
                    {indicator && !failed ? (
                      <Text
                        style={[
                          styles.indicator,
                          isContact ? { color: brandForeground } : null,
                          indicator.read ? styles.indicatorRead : null
                        ]}
                      >
                        {indicator.text}
                      </Text>
                    ) : null}
                  </View>
                </View>
              )
              if (!failed) return bubble
              return (
                <Pressable
                  onPress={() => {
                    if (item.localId) void controller.retryLocal(item.localId)
                  }}
                  accessibilityLabel="Retry sending message"
                >
                  {bubble}
                </Pressable>
              )
            }}
          />
          {typingText ? <Text style={styles.typing}>{typingText}</Text> : null}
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
                  {pendingUploads.length > 0 ? `+${pendingUploads.length}` : '+'}
                </Text>
              </Pressable>
            ) : null}
            <TextInput
              value={draft}
              onChangeText={updateDraft}
              placeholder="Write a message…"
              multiline
              style={styles.input}
            />
            <Pressable
              onPress={send}
              disabled={state.sending}
              style={[styles.send, { backgroundColor: resolvedBrand }]}
            >
              <Text style={[styles.sendText, { color: brandForeground }]}>
                {state.sending ? '…' : 'Send'}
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
  presence: { fontSize: 12, color: '#059669', marginTop: 2 },
  close: { fontSize: 30, lineHeight: 30, color: '#6b7280' },
  messages: { flex: 1, padding: 12 },
  bubble: { maxWidth: '84%', borderRadius: 16, padding: 10, marginVertical: 4 },
  customerBubble: { alignSelf: 'flex-end' },
  agentBubble: { alignSelf: 'flex-start', backgroundColor: '#f3f4f6' },
  pendingBubble: { opacity: 0.6 },
  failedBubble: { opacity: 0.85, borderWidth: 1, borderColor: '#fca5a5' },
  actor: { fontSize: 11, color: '#6b7280', marginBottom: 2 },
  customerText: { color: '#09090B' },
  agentText: { color: '#111827' },
  attachment: { marginTop: 5, fontSize: 12, textDecorationLine: 'underline' },
  metaRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 3, gap: 6 },
  indicator: { fontSize: 10, opacity: 0.7 },
  indicatorRead: { opacity: 1, fontWeight: '700' },
  failedLabel: { fontSize: 10, color: '#dc2626' },
  typing: {
    fontSize: 12,
    color: '#6b7280',
    fontStyle: 'italic',
    paddingHorizontal: 14,
    paddingBottom: 4
  },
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
