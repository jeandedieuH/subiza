package xyz.subiza.sdk.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import xyz.subiza.sdk.SubizaActorType
import xyz.subiza.sdk.SubizaAttachmentUpload
import xyz.subiza.sdk.SubizaControllerMessage
import xyz.subiza.sdk.SubizaConversationController
import xyz.subiza.sdk.SubizaDeliveryStatus
import xyz.subiza.sdk.SubizaSession

/**
 * The drop-in native chat UI — a behavioral port of the React Native SDK's
 * chat sheet: realtime message list with polling fallback, optimistic sends
 * with tap-to-retry, typing indicators in both directions, read receipts,
 * and delivery ticks. All protocol logic lives in the headless controller;
 * this composable is only composition and rendering.
 *
 * Presentation is host-owned: embed inside your own modal bottom sheet,
 * dialog, or full-screen surface. The composable fills the space it is given
 * and applies `imePadding` for the keyboard.
 */

/** Files the host app picked through its own attachment UI; the sheet uploads them on send. */
typealias SubizaAttachmentPicker = suspend () -> List<SubizaAttachmentUpload>

private data class DeliveryIndicator(val text: String, val read: Boolean)

/** Delivery indicator semantics, identical to the RN/Flutter reference. */
private fun deliveryIndicator(message: SubizaControllerMessage): DeliveryIndicator? {
    if (message.localState == "pending") return DeliveryIndicator("…", false)
    if (message.localState == "failed") return DeliveryIndicator("!", false)
    if (message.actorType != SubizaActorType.CONTACT) return null
    if (message.deliveryStatus == SubizaDeliveryStatus.READ || message.readAt != null) {
        return DeliveryIndicator("✓✓", true)
    }
    if (message.deliveryStatus == SubizaDeliveryStatus.DELIVERED) {
        return DeliveryIndicator("✓✓", false)
    }
    return DeliveryIndicator("✓", false)
}

/**
 * Chat sheet bound to the session's conversation controller.
 *
 * The sheet owns its controller for its composition lifetime and destroys it
 * when leaving composition — matching the RN/Flutter lifecycle.
 */
@Composable
fun SubizaChatSheet(
    session: SubizaSession,
    modifier: Modifier = Modifier,
    conversationId: String? = null,
    pinEmptyConversation: Boolean = false,
    brandColor: Color = DefaultBrandColor,
    strings: SubizaChatStrings = SubizaChatStrings(),
    onClose: (() -> Unit)? = null,
    onPickAttachments: SubizaAttachmentPicker? = null,
) {
    val controller = remember(session, conversationId, pinEmptyConversation) {
        session.conversation(conversationId = conversationId, pinNull = pinEmptyConversation)
    }
    DisposableEffect(controller) {
        onDispose {
            controller.setTyping(false)
            controller.destroy()
        }
    }

    val state by controller.state.collectAsState()
    val scope = rememberCoroutineScope()
    val brandForeground = remember(brandColor) { brandForeground(brandColor) }

    var draft by remember { mutableStateOf("") }
    val pendingUploads = remember { mutableStateListOf<Pair<String, String>>() }
    var attaching by remember { mutableStateOf(false) }
    var pickError by remember { mutableStateOf<String?>(null) }

    // Read receipts fire only while the sheet is visible — new support messages
    // arriving while open re-trigger through the seq comparison.
    val newestSupportSeq = state.messages
        .filter { it.localState == null && it.actorType != SubizaActorType.CONTACT }
        .maxOfOrNull { it.seqNum } ?: 0
    DisposableEffect(controller, newestSupportSeq) {
        if (newestSupportSeq > 0) controller.markRead()
        onDispose { }
    }

    Column(modifier = modifier.fillMaxSize().imePadding().background(Color.White)) {
        SheetHeader(strings, state.supportOnline, onClose)

        Box(modifier = Modifier.weight(1f)) {
            when {
                state.status == "error" && state.messages.isEmpty() -> LoadErrorState(
                    strings = strings,
                    brandColor = brandColor,
                    onRetry = { scope.launch { controller.refresh() } },
                )
                state.messages.isEmpty() && state.status == "ready" -> EmptyState(strings)
                else -> MessageList(
                    messages = state.messages,
                    brandColor = brandColor,
                    brandForeground = brandForeground,
                    strings = strings,
                    onRetryMessage = { localId -> scope.launch { controller.retryLocal(localId) } },
                )
            }
        }

        if (state.typingActors.isNotEmpty()) {
            TypingLabel(state.typingActors.map { it.name }.filter { it.isNotEmpty() }, strings)
        }

        val errorText = pickError ?: if (state.status == "error") null else state.error
        if (!errorText.isNullOrEmpty()) {
            androidx.compose.foundation.text.BasicText(
                text = errorText,
                style = TextStyle(fontSize = 12.sp, color = Color(0xFFDC2626)),
                modifier = Modifier.padding(start = 14.dp, end = 14.dp, bottom = 6.dp),
            )
        }

        Composer(
            draft = draft,
            onDraftChange = { value ->
                draft = value
                controller.setTyping(value.trim().isNotEmpty())
            },
            strings = strings,
            brandColor = brandColor,
            brandForeground = brandForeground,
            sending = state.sending,
            canSend = (draft.trim().isNotEmpty() || pendingUploads.isNotEmpty()) && !state.sending,
            showAttach = onPickAttachments != null,
            attachCount = pendingUploads.size,
            attaching = attaching,
            onAttach = {
                val picker = onPickAttachments ?: return@Composer
                if (attaching) return@Composer
                attaching = true
                pickError = null
                scope.launch {
                    try {
                        for (file in picker()) {
                            val attachment = session.uploadAttachment(file)
                            pendingUploads.add(attachment.id to file.filename)
                        }
                    } catch (error: Exception) {
                        pickError = error.message ?: error.toString()
                    } finally {
                        attaching = false
                    }
                }
            },
            onSend = {
                val bodyMarkdown = draft.trim()
                val attachmentIds = pendingUploads.map { it.first }
                if ((bodyMarkdown.isNotEmpty() || attachmentIds.isNotEmpty()) && !state.sending) {
                    pickError = null
                    draft = ""
                    pendingUploads.clear()
                    scope.launch {
                        controller.send(
                            bodyMarkdown = bodyMarkdown,
                            attachmentIds = attachmentIds.ifEmpty { null },
                        )
                    }
                }
            },
        )
    }
}

@Composable
private fun SheetHeader(strings: SubizaChatStrings, supportOnline: Boolean, onClose: (() -> Unit)?) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .border(width = 1.dp, color = Color(0xFFE5E7EB), shape = androidx.compose.ui.graphics.RectangleShape)
            .padding(16.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column {
            androidx.compose.foundation.text.BasicText(
                text = "Support",
                style = TextStyle(fontSize = 18.sp, fontWeight = FontWeight.Bold, color = Color(0xFF111827)),
            )
            if (supportOnline) {
                androidx.compose.foundation.text.BasicText(
                    text = strings.onlineLabel,
                    style = TextStyle(fontSize = 12.sp, color = Color(0xFF059669)),
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
        }
        if (onClose != null) {
            androidx.compose.foundation.text.BasicText(
                text = "×",
                style = TextStyle(fontSize = 30.sp, color = Color(0xFF6B7280)),
                modifier = Modifier
                    .clickable(onClick = onClose)
                    .semantics { contentDescription = strings.closeButtonLabel }
                    .padding(8.dp),
            )
        }
    }
}

@Composable
private fun LoadErrorState(strings: SubizaChatStrings, brandColor: Color, onRetry: () -> Unit) {
    Column(
        modifier = Modifier.fillMaxSize(),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        androidx.compose.foundation.text.BasicText(
            text = strings.failedToLoadLabel,
            style = TextStyle(color = Color(0xFF6B7280)),
        )
        androidx.compose.foundation.text.BasicText(
            text = strings.retryLoadLabel,
            style = TextStyle(color = brandColor, fontWeight = FontWeight.Bold),
            modifier = Modifier.clickable(onClick = onRetry).padding(8.dp),
        )
    }
}

@Composable
private fun EmptyState(strings: SubizaChatStrings) {
    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        androidx.compose.foundation.text.BasicText(
            text = strings.emptyConversationLabel,
            style = TextStyle(color = Color(0xFF9CA3AF)),
        )
    }
}

@Composable
private fun MessageList(
    messages: List<SubizaControllerMessage>,
    brandColor: Color,
    brandForeground: Color,
    strings: SubizaChatStrings,
    onRetryMessage: (String) -> Unit,
) {
    LazyColumn(modifier = Modifier.fillMaxSize().padding(12.dp)) {
        items(messages, key = { it.localId ?: it.id }) { message ->
            MessageBubble(
                message = message,
                brandColor = brandColor,
                brandForeground = brandForeground,
                strings = strings,
                onRetry = onRetryMessage,
            )
        }
    }
}

@Composable
private fun MessageBubble(
    message: SubizaControllerMessage,
    brandColor: Color,
    brandForeground: Color,
    strings: SubizaChatStrings,
    onRetry: (String) -> Unit,
) {
    val isContact = message.actorType == SubizaActorType.CONTACT
    val indicator = deliveryIndicator(message)
    val failed = message.localState == "failed"
    val pending = message.localState == "pending"

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp),
        contentAlignment = if (isContact) Alignment.CenterEnd else Alignment.CenterStart,
    ) {
        Column(
            modifier = Modifier
                .widthIn(max = 300.dp)
                .alpha(if (pending) 0.6f else if (failed) 0.85f else 1f)
                .clip(RoundedCornerShape(16.dp))
                .background(if (isContact) brandColor else Color(0xFFF3F4F6))
                .then(
                    if (failed) {
                        Modifier.border(1.dp, Color(0xFFFCA5A5), RoundedCornerShape(16.dp))
                    } else {
                        Modifier
                    },
                )
                .then(
                    if (failed && message.localId != null) {
                        Modifier.clickable { onRetry(message.localId!!) }
                    } else {
                        Modifier
                    },
                )
                .padding(10.dp),
        ) {
            if (!message.actorName.isNullOrEmpty()) {
                androidx.compose.foundation.text.BasicText(
                    text = message.actorName!!,
                    style = TextStyle(
                        fontSize = 11.sp,
                        color = if (isContact) brandForeground else Color(0xFF6B7280),
                    ),
                    modifier = Modifier.padding(bottom = 2.dp),
                )
            }
            androidx.compose.foundation.text.BasicText(
                text = message.bodyMarkdown,
                style = TextStyle(
                    fontSize = 15.sp,
                    color = if (isContact) brandForeground else Color(0xFF111827),
                ),
            )
            for (attachment in message.attachments) {
                androidx.compose.foundation.text.BasicText(
                    text = "Attachment: ${attachment.filename}",
                    style = TextStyle(
                        fontSize = 12.sp,
                        textDecoration = TextDecoration.Underline,
                        color = if (isContact) brandForeground else Color(0xFF111827),
                    ),
                    modifier = Modifier.padding(top = 5.dp),
                )
            }
            Row(
                modifier = Modifier.fillMaxWidth().padding(top = 3.dp),
                horizontalArrangement = Arrangement.End,
            ) {
                if (failed) {
                    androidx.compose.foundation.text.BasicText(
                        text = strings.failedRetryLabel,
                        style = TextStyle(fontSize = 10.sp, color = Color(0xFFDC2626)),
                    )
                } else if (indicator != null) {
                    androidx.compose.foundation.text.BasicText(
                        text = indicator.text,
                        style = TextStyle(
                            fontSize = 10.sp,
                            color = if (isContact) brandForeground else Color(0xFF6B7280),
                            fontWeight = if (indicator.read) FontWeight.Bold else FontWeight.Normal,
                        ),
                    )
                }
            }
        }
    }
}

@Composable
private fun TypingLabel(names: List<String>, strings: SubizaChatStrings) {
    // Caller guarantees actors exist; names may still be empty (fallback label).
    androidx.compose.foundation.text.BasicText(
        text = strings.typingLabel(names),
        style = TextStyle(fontSize = 12.sp, color = Color(0xFF6B7280), fontStyle = FontStyle.Italic),
        modifier = Modifier.padding(start = 14.dp, end = 14.dp, bottom = 4.dp),
    )
}

@Composable
private fun Composer(
    draft: String,
    onDraftChange: (String) -> Unit,
    strings: SubizaChatStrings,
    brandColor: Color,
    brandForeground: Color,
    sending: Boolean,
    canSend: Boolean,
    showAttach: Boolean,
    attachCount: Int,
    attaching: Boolean,
    onAttach: () -> Unit,
    onSend: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .border(width = 1.dp, color = Color(0xFFE5E7EB), shape = androidx.compose.ui.graphics.RectangleShape)
            .padding(12.dp),
        verticalAlignment = Alignment.Bottom,
    ) {
        if (showAttach) {
            Box(
                modifier = Modifier
                    .heightIn(min = 42.dp)
                    .widthIn(min = 40.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .border(1.dp, Color(0xFFD1D5DB), RoundedCornerShape(12.dp))
                    .clickable(enabled = !attaching, onClick = onAttach)
                    .semantics { contentDescription = strings.attachmentsButtonLabel }
                    .padding(horizontal = 8.dp),
                contentAlignment = Alignment.Center,
            ) {
                androidx.compose.foundation.text.BasicText(
                    text = if (attachCount > 0) "+$attachCount" else "+",
                    style = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = Color(0xFF374151)),
                )
            }
            Box(modifier = Modifier.padding(end = 8.dp))
        }

        Box(
            modifier = Modifier
                .weight(1f)
                .heightIn(min = 42.dp, max = 110.dp)
                .clip(RoundedCornerShape(12.dp))
                .border(1.dp, Color(0xFFD1D5DB), RoundedCornerShape(12.dp))
                .padding(horizontal = 12.dp, vertical = 8.dp),
        ) {
            // BasicTextField has no placeholder affordance; the overlay is the
            // idiomatic foundation-layer solution.
            if (draft.isEmpty()) {
                androidx.compose.foundation.text.BasicText(
                    text = strings.composerPlaceholder,
                    style = TextStyle(fontSize = 15.sp, color = Color(0xFF9CA3AF)),
                )
            }
            BasicTextField(
                value = draft,
                onValueChange = onDraftChange,
                textStyle = TextStyle(fontSize = 15.sp, color = Color(0xFF111827)),
                cursorBrush = SolidColor(brandColor),
                modifier = Modifier.fillMaxWidth(),
            )
        }

        Box(modifier = Modifier.padding(end = 8.dp))

        Box(
            modifier = Modifier
                .alpha(if (canSend) 1f else 0.5f)
                .clip(RoundedCornerShape(12.dp))
                .background(brandColor)
                .clickable(enabled = canSend, onClick = onSend)
                .padding(horizontal = 16.dp, vertical = 10.dp),
        ) {
            androidx.compose.foundation.text.BasicText(
                text = if (sending) "…" else strings.sendButtonLabel,
                style = TextStyle(fontWeight = FontWeight.Bold, color = brandForeground),
            )
        }
    }
}
