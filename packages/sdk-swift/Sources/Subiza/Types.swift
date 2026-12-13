import Foundation

// Public wire types for the Subiza end-user client API.
//
// Hand-written for minimal-dependency consumption and verified against the
// shared wire fixtures in `packages/sdk-core/contract/fixtures` — see
// PROTOCOL.md §4/§5. Unknown response fields are ignored on purpose
// (forward compatibility).

// MARK: - JSON extraction helpers
//
// JSONSerialization yields [String: Any] with NSNull for explicit nulls; these
// helpers mirror the org.json optString semantics of the Kotlin port: missing
// keys and explicit nulls both collapse to the default, except where the wire
// semantics need to distinguish null (`optNullableString`).

internal func jsonObject(_ value: Any?) -> [String: Any]? {
    value as? [String: Any]
}

internal func jsonArray(_ value: Any?) -> [Any]? {
    value as? [Any]
}

internal func optString(_ object: [String: Any], _ key: String, default fallback: String = "") -> String {
    guard let raw = object[key], !(raw is NSNull) else { return fallback }
    if let string = raw as? String { return string }
    if let number = raw as? NSNumber { return number.stringValue }
    return fallback
}

/// nil unless the key is present AND not null — the distinction matters for
/// nullable wire fields like actorName/readAt.
internal func optNullableString(_ object: [String: Any], _ key: String) -> String? {
    guard let raw = object[key], !(raw is NSNull) else { return nil }
    return raw as? String
}

internal func optInt64(_ object: [String: Any], _ key: String, default fallback: Int64 = 0) -> Int64 {
    guard let raw = object[key], !(raw is NSNull) else { return fallback }
    if let number = raw as? NSNumber { return number.int64Value }
    if let string = raw as? String { return Int64(string) ?? fallback }
    return fallback
}

internal func optBool(_ object: [String: Any], _ key: String, default fallback: Bool = false) -> Bool {
    guard let raw = object[key], !(raw is NSNull) else { return fallback }
    if let bool = raw as? Bool { return bool }
    if let number = raw as? NSNumber { return number.boolValue }
    return fallback
}

internal func optNullableBool(_ object: [String: Any], _ key: String) -> Bool? {
    guard object.keys.contains(key), !(object[key] is NSNull) else { return nil }
    return optBool(object, key)
}

// MARK: - Wire types

/// Attachment on a message (PROTOCOL.md §4.6).
public struct SubizaAttachment: Equatable, Sendable {
    public let id: String
    public let filename: String
    public let mimeType: String
    public let sizeBytes: Int64
    public let url: String

    public init(id: String, filename: String, mimeType: String, sizeBytes: Int64, url: String) {
        self.id = id
        self.filename = filename
        self.mimeType = mimeType
        self.sizeBytes = sizeBytes
        self.url = url
    }

    static func from(json: [String: Any]) -> SubizaAttachment {
        SubizaAttachment(
            id: optString(json, "id"),
            filename: optString(json, "filename"),
            mimeType: optString(json, "mimeType"),
            sizeBytes: optInt64(json, "sizeBytes"),
            url: optString(json, "url")
        )
    }
}

/// Who authored a timeline message (closed set — PROTOCOL.md §4).
public enum SubizaActorType: String, Equatable, Sendable {
    case contact
    case agent
    case aiAgent = "ai_agent"
    case system

    static func parse(_ value: String?) -> SubizaActorType {
        switch value {
        case "agent": return .agent
        case "ai_agent": return .aiAgent
        case "system": return .system
        default: return .contact
        }
    }
}

/// Delivery lifecycle of a contact-authored message (PROTOCOL.md §6.8).
public enum SubizaDeliveryStatus: String, Equatable, Sendable {
    case sent
    case delivered
    case read
    case failed

    static func parse(_ value: String?) -> SubizaDeliveryStatus? {
        guard let value else { return nil }
        return SubizaDeliveryStatus(rawValue: value)
    }
}

/// A single timeline message as exposed to end users — the same shape is
/// returned by REST init/list/send and inside realtime frames (PROTOCOL.md §4, §5.3).
public struct SubizaMessage: Equatable, Sendable {
    public let id: String
    public let conversationId: String
    public let seqNum: Int64
    public let actorType: SubizaActorType
    public let actorName: String?
    public let eventType: String
    public let bodyMarkdown: String
    public let attachments: [SubizaAttachment]
    public let replyToEventId: String?
    public let deliveryStatus: SubizaDeliveryStatus?
    public let deliveredAt: String?
    public let readAt: String?
    public let createdAt: String

    public init(
        id: String,
        conversationId: String,
        seqNum: Int64,
        actorType: SubizaActorType,
        actorName: String? = nil,
        eventType: String = "message",
        bodyMarkdown: String,
        attachments: [SubizaAttachment] = [],
        replyToEventId: String? = nil,
        deliveryStatus: SubizaDeliveryStatus? = nil,
        deliveredAt: String? = nil,
        readAt: String? = nil,
        createdAt: String
    ) {
        self.id = id
        self.conversationId = conversationId
        self.seqNum = seqNum
        self.actorType = actorType
        self.actorName = actorName
        self.eventType = eventType
        self.bodyMarkdown = bodyMarkdown
        self.attachments = attachments
        self.replyToEventId = replyToEventId
        self.deliveryStatus = deliveryStatus
        self.deliveredAt = deliveredAt
        self.readAt = readAt
        self.createdAt = createdAt
    }

    static func from(json: [String: Any]) -> SubizaMessage {
        let attachments = (jsonArray(json["attachments"]) ?? []).compactMap(jsonObject).map(SubizaAttachment.from)
        return SubizaMessage(
            id: optString(json, "id"),
            conversationId: optString(json, "conversationId"),
            seqNum: optInt64(json, "seqNum"),
            actorType: SubizaActorType.parse(optNullableString(json, "actorType")),
            actorName: optNullableString(json, "actorName"),
            eventType: optString(json, "eventType", default: "message"),
            bodyMarkdown: optString(json, "bodyMarkdown"),
            attachments: attachments,
            replyToEventId: optNullableString(json, "replyToEventId"),
            deliveryStatus: SubizaDeliveryStatus.parse(optNullableString(json, "deliveryStatus")),
            deliveredAt: optNullableString(json, "deliveredAt"),
            readAt: optNullableString(json, "readAt"),
            createdAt: optString(json, "createdAt")
        )
    }
}

/// Branding payload carried by init (PROTOCOL.md §4.1).
public struct SubizaBranding: Equatable, Sendable {
    public let workspaceName: String
    public let brandColor: String
    public let defaultLocale: String
    public let logoUrl: String?
    public let hidePoweredBy: Bool

    public init(
        workspaceName: String,
        brandColor: String = "#1D4ED8",
        defaultLocale: String = "en",
        logoUrl: String? = nil,
        hidePoweredBy: Bool = false
    ) {
        self.workspaceName = workspaceName
        self.brandColor = brandColor
        self.defaultLocale = defaultLocale
        self.logoUrl = logoUrl
        self.hidePoweredBy = hidePoweredBy
    }

    static func from(json: [String: Any]) -> SubizaBranding {
        SubizaBranding(
            workspaceName: optString(json, "workspaceName"),
            brandColor: optString(json, "brandColor", default: "#1D4ED8"),
            defaultLocale: optString(json, "defaultLocale", default: "en"),
            logoUrl: optNullableString(json, "logoUrl"),
            hidePoweredBy: optBool(json, "hidePoweredBy")
        )
    }
}

/// Identity attributes for HMAC-identified or anonymous visitors (Mode A, PROTOCOL.md §2.1).
public struct SubizaIdentity {
    public let userId: String?
    public let userHash: String?
    public let name: String?
    public let email: String?
    public let locale: String?
    public let attributes: [String: Any]?

    public init(
        userId: String? = nil,
        userHash: String? = nil,
        name: String? = nil,
        email: String? = nil,
        locale: String? = nil,
        attributes: [String: Any]? = nil
    ) {
        self.userId = userId
        self.userHash = userHash
        self.name = name
        self.email = email
        self.locale = locale
        self.attributes = attributes
    }
}

/// Result of a successful session connect in self-service mode.
public struct SubizaSessionInfo: Equatable, Sendable {
    public let contactId: String
    public let conversationId: String?
    public let merged: Bool
    public let csatUrl: String?
    public let supportOnline: Bool
    public let lastSeq: Int64
    public let branding: SubizaBranding
    public let messages: [SubizaMessage]

    public init(
        contactId: String,
        conversationId: String? = nil,
        merged: Bool = false,
        csatUrl: String? = nil,
        supportOnline: Bool = false,
        lastSeq: Int64 = 0,
        branding: SubizaBranding,
        messages: [SubizaMessage] = []
    ) {
        self.contactId = contactId
        self.conversationId = conversationId
        self.merged = merged
        self.csatUrl = csatUrl
        self.supportOnline = supportOnline
        self.lastSeq = lastSeq
        self.branding = branding
        self.messages = messages
    }

    static func from(json: [String: Any]) -> SubizaSessionInfo {
        SubizaSessionInfo(
            contactId: optString(json, "contactId"),
            conversationId: optNullableString(json, "conversationId"),
            merged: optBool(json, "merged"),
            csatUrl: optNullableString(json, "csatUrl"),
            supportOnline: optBool(json, "supportOnline"),
            lastSeq: optInt64(json, "lastSeq"),
            branding: SubizaBranding.from(json: jsonObject(json["branding"]) ?? [:]),
            messages: (jsonArray(json["messages"]) ?? []).compactMap(jsonObject).map(SubizaMessage.from)
        )
    }
}

/// Conversation list entry (PROTOCOL.md §4.2).
public struct SubizaConversationSummary: Equatable, Sendable {
    public let id: String
    public let channel: String
    public let status: String
    public let priority: String
    public let subject: String?
    public let lastEventAt: String?
    public let lastEventPreview: String?
    public let createdAt: String
    public let updatedAt: String

    public init(
        id: String,
        channel: String,
        status: String,
        priority: String,
        subject: String? = nil,
        lastEventAt: String? = nil,
        lastEventPreview: String? = nil,
        createdAt: String,
        updatedAt: String
    ) {
        self.id = id
        self.channel = channel
        self.status = status
        self.priority = priority
        self.subject = subject
        self.lastEventAt = lastEventAt
        self.lastEventPreview = lastEventPreview
        self.createdAt = createdAt
        self.updatedAt = updatedAt
    }

    static func from(json: [String: Any]) -> SubizaConversationSummary {
        SubizaConversationSummary(
            id: optString(json, "id"),
            channel: optString(json, "channel"),
            status: optString(json, "status"),
            priority: optString(json, "priority"),
            subject: optNullableString(json, "subject"),
            lastEventAt: optNullableString(json, "lastEventAt"),
            lastEventPreview: optNullableString(json, "lastEventPreview"),
            createdAt: optString(json, "createdAt"),
            updatedAt: optString(json, "updatedAt")
        )
    }
}

/// Proactive trigger payload (PROTOCOL.md §4.8).
public struct SubizaProactiveTrigger: Equatable, Sendable {
    public let id: String
    public let messageMarkdown: String
    public let delaySeconds: Int64
    public let oncePerContact: Bool?

    public init(
        id: String,
        messageMarkdown: String,
        delaySeconds: Int64,
        oncePerContact: Bool? = nil
    ) {
        self.id = id
        self.messageMarkdown = messageMarkdown
        self.delaySeconds = delaySeconds
        self.oncePerContact = oncePerContact
    }

    static func from(json: [String: Any]) -> SubizaProactiveTrigger {
        SubizaProactiveTrigger(
            id: optString(json, "id"),
            messageMarkdown: optString(json, "messageMarkdown"),
            delaySeconds: optInt64(json, "delaySeconds"),
            oncePerContact: optNullableBool(json, "oncePerContact")
        )
    }
}

/// Typing actor inside `presence.typing` frames (PROTOCOL.md §5.3).
public struct SubizaTypingActor: Equatable, Sendable {
    public let userId: String
    public let name: String
    /// 'agent' or 'contact' — the wire enum is narrower here than timeline actors.
    public let actorType: String

    public init(userId: String, name: String, actorType: String) {
        self.userId = userId
        self.name = name
        self.actorType = actorType
    }

    static func from(json: [String: Any]) -> SubizaTypingActor {
        SubizaTypingActor(
            userId: optString(json, "userId"),
            name: optString(json, "name"),
            actorType: optString(json, "actorType") == "agent" ? "agent" : "contact"
        )
    }
}

/// Parse a JSON array of message objects, tolerating malformed entries by skipping them.
internal func parseMessageArray(_ value: Any?) -> [SubizaMessage] {
    (jsonArray(value) ?? []).compactMap(jsonObject).map(SubizaMessage.from)
}
