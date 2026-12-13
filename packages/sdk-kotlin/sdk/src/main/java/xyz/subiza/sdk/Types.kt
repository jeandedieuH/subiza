package xyz.subiza.sdk

import org.json.JSONArray
import org.json.JSONObject

/**
 * Public wire types for the Subiza end-user client API.
 *
 * Hand-written for minimal-dependency consumption (org.json is part of the
 * Android runtime) and verified against the shared wire fixtures in
 * `packages/sdk-core/contract/fixtures` — see PROTOCOL.md §4/§5. Unknown
 * response fields are ignored on purpose (forward compatibility).
 */

/** Attachment on a message (PROTOCOL.md §4.6). */
data class SubizaAttachment(
    val id: String,
    val filename: String,
    val mimeType: String,
    val sizeBytes: Long,
    val url: String,
) {
    companion object {
        fun fromJson(json: JSONObject): SubizaAttachment = SubizaAttachment(
            id = json.optString("id", ""),
            filename = json.optString("filename", ""),
            mimeType = json.optString("mimeType", ""),
            sizeBytes = json.optLong("sizeBytes", 0),
            url = json.optString("url", ""),
        )
    }
}

/** Who authored a timeline message (closed set — PROTOCOL.md §4). */
enum class SubizaActorType(val wireValue: String) {
    CONTACT("contact"),
    AGENT("agent"),
    AI_AGENT("ai_agent"),
    SYSTEM("system");

    companion object {
        fun parse(value: String?): SubizaActorType = when (value) {
            "agent" -> AGENT
            "ai_agent" -> AI_AGENT
            "system" -> SYSTEM
            else -> CONTACT
        }
    }
}

/** Delivery lifecycle of a contact-authored message (PROTOCOL.md §6.8). */
enum class SubizaDeliveryStatus(val wireValue: String) {
    SENT("sent"),
    DELIVERED("delivered"),
    READ("read"),
    FAILED("failed");

    companion object {
        fun parse(value: String?): SubizaDeliveryStatus? = when (value) {
            "sent" -> SENT
            "delivered" -> DELIVERED
            "read" -> READ
            "failed" -> FAILED
            else -> null
        }
    }
}

/**
 * A single timeline message as exposed to end users — the same shape is
 * returned by REST init/list/send and inside realtime frames (PROTOCOL.md §4, §5.3).
 */
data class SubizaMessage(
    val id: String,
    val conversationId: String,
    val seqNum: Long,
    val actorType: SubizaActorType,
    val actorName: String?,
    val eventType: String,
    val bodyMarkdown: String,
    val attachments: List<SubizaAttachment>,
    val replyToEventId: String?,
    val deliveryStatus: SubizaDeliveryStatus?,
    val deliveredAt: String?,
    val readAt: String?,
    val createdAt: String,
) {
    companion object {
        fun fromJson(json: JSONObject): SubizaMessage {
            val rawAttachments = json.optJSONArray("attachments")
            return SubizaMessage(
                id = json.optString("id", ""),
                conversationId = json.optString("conversationId", ""),
                seqNum = json.optLong("seqNum", 0),
                actorType = SubizaActorType.parse(json.optNullableString("actorType")),
                actorName = json.optNullableString("actorName"),
                eventType = json.optString("eventType", "message"),
                bodyMarkdown = json.optString("bodyMarkdown", ""),
                attachments = rawAttachments?.let { array ->
                    (0 until array.length()).mapNotNull { index ->
                        array.optJSONObject(index)?.let(SubizaAttachment::fromJson)
                    }
                } ?: emptyList(),
                replyToEventId = json.optNullableString("replyToEventId"),
                deliveryStatus = SubizaDeliveryStatus.parse(json.optNullableString("deliveryStatus")),
                deliveredAt = json.optNullableString("deliveredAt"),
                readAt = json.optNullableString("readAt"),
                createdAt = json.optString("createdAt", ""),
            )
        }
    }
}

/** org.json's optString returns "" for explicit nulls — wire semantics need real nulls. */
internal fun JSONObject.optNullableString(key: String): String? =
    if (has(key) && !isNull(key)) optString(key, "") else null

/** Branding payload carried by init (PROTOCOL.md §4.1). */
data class SubizaBranding(
    val workspaceName: String,
    val brandColor: String,
    val defaultLocale: String,
    val logoUrl: String?,
    val hidePoweredBy: Boolean,
) {
    companion object {
        fun fromJson(json: JSONObject): SubizaBranding = SubizaBranding(
            workspaceName = json.optString("workspaceName", ""),
            brandColor = json.optString("brandColor", "#1D4ED8"),
            defaultLocale = json.optString("defaultLocale", "en"),
            logoUrl = json.optNullableString("logoUrl"),
            hidePoweredBy = json.optBoolean("hidePoweredBy", false),
        )
    }
}

/** Identity attributes for HMAC-identified or anonymous visitors (Mode A, PROTOCOL.md §2.1). */
data class SubizaIdentity(
    val userId: String? = null,
    val userHash: String? = null,
    val name: String? = null,
    val email: String? = null,
    val locale: String? = null,
    val attributes: Map<String, Any?>? = null,
)

/** Result of a successful session connect in self-service mode. */
data class SubizaSessionInfo(
    val contactId: String,
    val conversationId: String?,
    val merged: Boolean,
    val csatUrl: String?,
    val supportOnline: Boolean,
    val lastSeq: Long,
    val branding: SubizaBranding,
    val messages: List<SubizaMessage>,
)

/** Conversation list entry (PROTOCOL.md §4.2). */
data class SubizaConversationSummary(
    val id: String,
    val channel: String,
    val status: String,
    val priority: String,
    val subject: String?,
    val lastEventAt: String?,
    val lastEventPreview: String?,
    val createdAt: String,
    val updatedAt: String,
) {
    companion object {
        fun fromJson(json: JSONObject): SubizaConversationSummary = SubizaConversationSummary(
            id = json.optString("id", ""),
            channel = json.optString("channel", ""),
            status = json.optString("status", ""),
            priority = json.optString("priority", ""),
            subject = json.optNullableString("subject"),
            lastEventAt = json.optNullableString("lastEventAt"),
            lastEventPreview = json.optNullableString("lastEventPreview"),
            createdAt = json.optString("createdAt", ""),
            updatedAt = json.optString("updatedAt", ""),
        )
    }
}

/** Proactive trigger payload (PROTOCOL.md §4.8). */
data class SubizaProactiveTrigger(
    val id: String,
    val messageMarkdown: String,
    val delaySeconds: Long,
    val oncePerContact: Boolean?,
) {
    companion object {
        fun fromJson(json: JSONObject): SubizaProactiveTrigger = SubizaProactiveTrigger(
            id = json.optString("id", ""),
            messageMarkdown = json.optString("messageMarkdown", ""),
            delaySeconds = json.optLong("delaySeconds", 0),
            oncePerContact = if (json.has("oncePerContact") && !json.isNull("oncePerContact")) {
                json.optBoolean("oncePerContact")
            } else {
                null
            },
        )
    }
}

/** Typing actor inside `presence.typing` frames (PROTOCOL.md §5.3). */
data class SubizaTypingActor(
    val userId: String,
    val name: String,
    /** 'agent' or 'contact' — the wire enum is narrower here than timeline actors. */
    val actorType: String,
) {
    companion object {
        fun fromJson(json: JSONObject): SubizaTypingActor = SubizaTypingActor(
            userId = json.optString("userId", ""),
            name = json.optString("name", ""),
            actorType = if (json.optString("actorType") == "agent") "agent" else "contact",
        )
    }
}

/** Parse a JSONArray of message objects, tolerating malformed entries by skipping them. */
internal fun parseMessageArray(array: JSONArray?): List<SubizaMessage> =
    array?.let { arr ->
        (0 until arr.length()).mapNotNull { index ->
            arr.optJSONObject(index)?.let(SubizaMessage::fromJson)
        }
    } ?: emptyList()
