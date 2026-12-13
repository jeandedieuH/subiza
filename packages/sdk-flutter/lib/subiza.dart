/// Flutter SDK for the Subiza support chat platform.
///
/// Three layers, each usable independently:
/// - headless session client (`SubizaSession`) — REST + realtime protocol,
///   token lifecycle, offline-tolerant state machines. Pure `dart:io`, no
///   Flutter imports, no third-party dependencies.
/// - conversation controller (`SubizaConversationController`) — the chat state
///   machine any UI or state-management flavor can bind to.
/// - `SubizaChatSheet` — the drop-in native chat UI.
library;

export 'src/conversation.dart'
    show
        SubizaConversationController,
        SubizaConversationState,
        SubizaControllerMessage,
        mergeMessages;
export 'src/errors.dart' show SubizaApiError, SubizaNetworkError;
export 'src/realtime.dart'
    show
        SubizaConnectionEvent,
        SubizaMessageCreatedEvent,
        SubizaMessageReadEvent,
        SubizaRealtimeConnection,
        SubizaRealtimeErrorEvent,
        SubizaRealtimeEvent,
        SubizaSupportPresenceEvent,
        SubizaSyncBatchEvent,
        SubizaSyncRequiredEvent,
        SubizaTypingEvent;
export 'src/session.dart'
    show
        SubizaExternalTokenOptions,
        SubizaSelfServiceOptions,
        SubizaSendMessageResult,
        SubizaSession,
        SubizaSessionOptions;
export 'src/storage.dart' show MemoryStorage, SubizaStorageAdapter;
export 'src/token.dart' show SubizaTokenClaims, decodeSubizaToken;
export 'src/transport.dart' show SubizaAttachmentUpload, SubizaTransport;
export 'src/types.dart'
    show
        SubizaActorType,
        SubizaAttachment,
        SubizaBranding,
        SubizaConversationSummary,
        SubizaDeliveryStatus,
        SubizaIdentity,
        SubizaMessage,
        SubizaProactiveTrigger,
        SubizaSessionInfo,
        SubizaTypingActor;
export 'src/ui/brand_contrast.dart' show brandForeground, defaultBrandColor;
export 'src/ui/chat_sheet.dart' show SubizaChatSheet, showSubizaChatSheet;
export 'src/ui/chat_strings.dart' show SubizaChatStrings;
