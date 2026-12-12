/// Public wire types for the Subiza end-user client API.
///
/// Hand-written for zero-dependency consumption and verified against the
/// shared wire fixtures in `packages/sdk-core/contract/fixtures` — see
/// PROTOCOL.md §4/§5. Unknown response fields are ignored on purpose
/// (forward compatibility).
library;

/// Attachment on a message (PROTOCOL.md §4.6).
class SubizaAttachment {
  const SubizaAttachment({
    required this.id,
    required this.filename,
    required this.mimeType,
    required this.sizeBytes,
    required this.url,
  });

  factory SubizaAttachment.fromJson(Map<String, dynamic> json) {
    return SubizaAttachment(
      id: json['id'] as String? ?? '',
      filename: json['filename'] as String? ?? '',
      mimeType: json['mimeType'] as String? ?? '',
      sizeBytes: (json['sizeBytes'] as num? ?? 0).toInt(),
      url: json['url'] as String? ?? '',
    );
  }

  final String id;
  final String filename;
  final String mimeType;
  final int sizeBytes;
  final String url;
}

/// Who authored a timeline message (closed set — PROTOCOL.md §4).
enum SubizaActorType {
  contact,
  agent,
  aiAgent,
  system;

  static SubizaActorType parse(String? value) {
    return switch (value) {
      'agent' => SubizaActorType.agent,
      'ai_agent' => SubizaActorType.aiAgent,
      'system' => SubizaActorType.system,
      _ => SubizaActorType.contact,
    };
  }

  String get wireValue {
    return switch (this) {
      SubizaActorType.contact => 'contact',
      SubizaActorType.agent => 'agent',
      SubizaActorType.aiAgent => 'ai_agent',
      SubizaActorType.system => 'system',
    };
  }
}

/// Delivery lifecycle of a contact-authored message (PROTOCOL.md §6.8).
enum SubizaDeliveryStatus {
  sent,
  delivered,
  read,
  failed;

  static SubizaDeliveryStatus? parse(String? value) {
    return switch (value) {
      'sent' => SubizaDeliveryStatus.sent,
      'delivered' => SubizaDeliveryStatus.delivered,
      'read' => SubizaDeliveryStatus.read,
      'failed' => SubizaDeliveryStatus.failed,
      _ => null,
    };
  }

  String get wireValue => name;
}

/// A single timeline message as exposed to end users — the same shape is
/// returned by REST init/list/send and inside realtime frames (PROTOCOL.md §4,
/// §5.3).
class SubizaMessage {
  const SubizaMessage({
    required this.id,
    required this.conversationId,
    required this.seqNum,
    required this.actorType,
    required this.actorName,
    required this.eventType,
    required this.bodyMarkdown,
    required this.attachments,
    this.replyToEventId,
    this.deliveryStatus,
    this.deliveredAt,
    this.readAt,
    this.interactivePayload,
    required this.createdAt,
  });

  factory SubizaMessage.fromJson(Map<String, dynamic> json) {
    final rawAttachments = json['attachments'];
    return SubizaMessage(
      id: json['id'] as String? ?? '',
      conversationId: json['conversationId'] as String? ?? '',
      seqNum: (json['seqNum'] as num? ?? 0).toInt(),
      actorType: SubizaActorType.parse(json['actorType'] as String?),
      actorName: json['actorName'] as String?,
      eventType: json['eventType'] as String? ?? 'message',
      bodyMarkdown: json['bodyMarkdown'] as String? ?? '',
      attachments: rawAttachments is List
          ? rawAttachments
              .whereType<Map<String, dynamic>>()
              .map(SubizaAttachment.fromJson)
              .toList()
          : const [],
      replyToEventId: json['replyToEventId'] as String?,
      deliveryStatus: SubizaDeliveryStatus.parse(json['deliveryStatus'] as String?),
      deliveredAt: json['deliveredAt'] as String?,
      readAt: json['readAt'] as String?,
      interactivePayload: json['interactivePayload'] is Map<String, dynamic>
          ? json['interactivePayload'] as Map<String, dynamic>
          : null,
      createdAt: json['createdAt'] as String? ?? '',
    );
  }

  final String id;
  final String conversationId;
  final int seqNum;
  final SubizaActorType actorType;
  final String? actorName;
  final String eventType;
  final String bodyMarkdown;
  final List<SubizaAttachment> attachments;
  final String? replyToEventId;
  final SubizaDeliveryStatus? deliveryStatus;
  final String? deliveredAt;
  final String? readAt;
  final Map<String, dynamic>? interactivePayload;
  final String createdAt;

  SubizaMessage copyWith({
    SubizaDeliveryStatus? deliveryStatus,
    String? readAt,
  }) {
    return SubizaMessage(
      id: id,
      conversationId: conversationId,
      seqNum: seqNum,
      actorType: actorType,
      actorName: actorName,
      eventType: eventType,
      bodyMarkdown: bodyMarkdown,
      attachments: attachments,
      replyToEventId: replyToEventId,
      deliveryStatus: deliveryStatus ?? this.deliveryStatus,
      deliveredAt: deliveredAt,
      readAt: readAt ?? this.readAt,
      interactivePayload: interactivePayload,
      createdAt: createdAt,
    );
  }
}

/// Branding payload carried by init (PROTOCOL.md §4.1). Prechat config is
/// parsed but not yet rendered by the Flutter UI (documented scope).
class SubizaBranding {
  const SubizaBranding({
    required this.workspaceName,
    required this.brandColor,
    required this.defaultLocale,
    this.logoUrl,
    this.hidePoweredBy = false,
    this.prechat,
  });

  factory SubizaBranding.fromJson(Map<String, dynamic> json) {
    return SubizaBranding(
      workspaceName: json['workspaceName'] as String? ?? '',
      brandColor: json['brandColor'] as String? ?? '#1D4ED8',
      defaultLocale: json['defaultLocale'] as String? ?? 'en',
      logoUrl: json['logoUrl'] as String?,
      hidePoweredBy: json['hidePoweredBy'] as bool? ?? false,
      prechat: json['prechat'] is Map<String, dynamic>
          ? json['prechat'] as Map<String, dynamic>
          : null,
    );
  }

  final String workspaceName;
  final String brandColor;
  final String defaultLocale;
  final String? logoUrl;
  final bool hidePoweredBy;
  final Map<String, dynamic>? prechat;
}

/// Identity attributes for HMAC-identified or anonymous visitors (Mode A,
/// PROTOCOL.md §2.1).
class SubizaIdentity {
  const SubizaIdentity({
    this.userId,
    this.userHash,
    this.name,
    this.email,
    this.locale,
    this.attributes,
  });

  final String? userId;
  final String? userHash;
  final String? name;
  final String? email;
  final String? locale;
  final Map<String, dynamic>? attributes;
}

/// Result of a successful session connect in self-service mode.
class SubizaSessionInfo {
  const SubizaSessionInfo({
    required this.contactId,
    required this.conversationId,
    required this.merged,
    this.csatUrl,
    required this.supportOnline,
    required this.lastSeq,
    required this.branding,
    required this.messages,
  });

  final String contactId;
  final String? conversationId;
  final bool merged;
  final String? csatUrl;
  final bool supportOnline;
  final int lastSeq;
  final SubizaBranding branding;
  final List<SubizaMessage> messages;
}

/// Conversation list entry (PROTOCOL.md §4.2).
class SubizaConversationSummary {
  const SubizaConversationSummary({
    required this.id,
    required this.channel,
    required this.status,
    required this.priority,
    required this.subject,
    required this.lastEventAt,
    required this.lastEventPreview,
    required this.createdAt,
    required this.updatedAt,
  });

  factory SubizaConversationSummary.fromJson(Map<String, dynamic> json) {
    return SubizaConversationSummary(
      id: json['id'] as String? ?? '',
      channel: json['channel'] as String? ?? '',
      status: json['status'] as String? ?? '',
      priority: json['priority'] as String? ?? '',
      subject: json['subject'] as String?,
      lastEventAt: json['lastEventAt'] as String?,
      lastEventPreview: json['lastEventPreview'] as String?,
      createdAt: json['createdAt'] as String? ?? '',
      updatedAt: json['updatedAt'] as String? ?? '',
    );
  }

  final String id;
  final String channel;
  final String status;
  final String priority;
  final String? subject;
  final String? lastEventAt;
  final String? lastEventPreview;
  final String createdAt;
  final String updatedAt;
}

/// Proactive trigger payload (PROTOCOL.md §4.8).
class SubizaProactiveTrigger {
  const SubizaProactiveTrigger({
    required this.id,
    required this.messageMarkdown,
    required this.delaySeconds,
    this.oncePerContact,
  });

  factory SubizaProactiveTrigger.fromJson(Map<String, dynamic> json) {
    return SubizaProactiveTrigger(
      id: json['id'] as String? ?? '',
      messageMarkdown: json['messageMarkdown'] as String? ?? '',
      delaySeconds: (json['delaySeconds'] as num? ?? 0).toInt(),
      oncePerContact: json['oncePerContact'] as bool?,
    );
  }

  final String id;
  final String messageMarkdown;
  final int delaySeconds;
  final bool? oncePerContact;
}

/// Typing actor inside `presence.typing` frames (PROTOCOL.md §5.3).
class SubizaTypingActor {
  const SubizaTypingActor({
    required this.userId,
    required this.name,
    required this.actorType,
  });

  factory SubizaTypingActor.fromJson(Map<String, dynamic> json) {
    return SubizaTypingActor(
      userId: json['userId'] as String? ?? '',
      name: json['name'] as String? ?? '',
      actorType: json['actorType'] == 'agent' ? 'agent' : 'contact',
    );
  }

  final String userId;
  final String name;

  /// 'agent' or 'contact' — the wire enum is narrower here than timeline
  /// actors, so it stays a plain string like the TS implementation.
  final String actorType;
}
