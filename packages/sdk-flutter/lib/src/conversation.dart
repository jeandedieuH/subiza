/// Headless conversation controller — the framework-agnostic chat state
/// machine (PROTOCOL.md §6).
///
/// Owns everything a chat UI would otherwise hand-roll: initial REST load,
/// realtime merge with dedupe and seq ordering, optimistic sends with failure
/// marking, typing-indicator state with safety expiry, outbound typing
/// throttling (3s idle), read receipts in both directions, and the polling
/// fallback when the socket is disconnected.
library;

import 'dart:async';

import 'package:subiza/src/realtime.dart';
import 'package:subiza/src/session.dart';
import 'package:subiza/src/types.dart';

const _typingIdleMs = 3000;
const _typingActorExpiryMs = 7000;

/// A wire message plus client-local delivery state for optimistic sends.
class SubizaControllerMessage extends SubizaMessage {
  const SubizaControllerMessage({
    required super.id,
    required super.conversationId,
    required super.seqNum,
    required super.actorType,
    required super.actorName,
    required super.eventType,
    required super.bodyMarkdown,
    required super.attachments,
    super.replyToEventId,
    super.deliveryStatus,
    super.deliveredAt,
    super.readAt,
    super.interactivePayload,
    required super.createdAt,
    this.localState,
    this.localId,
  });

  factory SubizaControllerMessage.fromMessage(SubizaMessage message) {
    return SubizaControllerMessage(
      id: message.id,
      conversationId: message.conversationId,
      seqNum: message.seqNum,
      actorType: message.actorType,
      actorName: message.actorName,
      eventType: message.eventType,
      bodyMarkdown: message.bodyMarkdown,
      attachments: message.attachments,
      replyToEventId: message.replyToEventId,
      deliveryStatus: message.deliveryStatus,
      deliveredAt: message.deliveredAt,
      readAt: message.readAt,
      interactivePayload: message.interactivePayload,
      createdAt: message.createdAt,
    );
  }

  /// Present only on local echoes not yet confirmed by the server.
  final String? localState; // 'pending' | 'failed'

  /// Stable local id for pending/failed echoes (never collides with server ids).
  final String? localId;

  SubizaControllerMessage copyEcho({
    String? localState,
    SubizaDeliveryStatus? deliveryStatus,
    String? readAt,
  }) {
    return SubizaControllerMessage(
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
      localState: localState ?? this.localState,
      localId: localId,
    );
  }
}

/// Immutable snapshot of the conversation state machine (PROTOCOL.md §6.1).
class SubizaConversationState {
  const SubizaConversationState({
    required this.conversationId,
    required this.messages,
    required this.status,
    required this.error,
    required this.sending,
    required this.typingActors,
    required this.connected,
    required this.supportOnline,
  });

  final String? conversationId;
  final List<SubizaControllerMessage> messages;

  /// idle → loading → ready; error when the initial load or refresh failed.
  final String status;
  final String? error;
  final bool sending;

  /// Agents currently typing, snapshot semantics with client-side safety expiry.
  final List<SubizaTypingActor> typingActors;

  /// Whether the realtime socket is connected; polling fallback covers gaps.
  final bool connected;
  final bool supportOnline;

  SubizaConversationState copyWith({
    String? Function()? conversationId,
    List<SubizaControllerMessage>? messages,
    String? status,
    String? Function()? error,
    bool? sending,
    List<SubizaTypingActor>? typingActors,
    bool? connected,
    bool? supportOnline,
  }) {
    return SubizaConversationState(
      conversationId: conversationId != null ? conversationId() : this.conversationId,
      messages: messages ?? this.messages,
      status: status ?? this.status,
      error: error != null ? error() : this.error,
      sending: sending ?? this.sending,
      typingActors: typingActors ?? this.typingActors,
      connected: connected ?? this.connected,
      supportOnline: supportOnline ?? this.supportOnline,
    );
  }
}

class _PendingInput {
  _PendingInput({required this.bodyMarkdown, this.attachmentIds, this.replyToEventId});

  final String bodyMarkdown;
  final List<String>? attachmentIds;
  final String? replyToEventId;
}

/// Union-by-id merge, never replacement (PROTOCOL.md §6.3): realtime frames
/// may deliver messages newer than any REST snapshot in flight, and union
/// semantics never lose them. Local echoes always sort after confirmed ones.
List<SubizaControllerMessage> mergeMessages(
  List<SubizaControllerMessage> existing,
  List<SubizaMessage> incoming,
) {
  if (incoming.isEmpty) return existing;
  final indexById = <String, int>{
    for (var i = 0; i < existing.length; i += 1) existing[i].id: i,
  };
  final next = List<SubizaControllerMessage>.of(existing);
  var changed = false;
  var added = false;
  for (final message in incoming) {
    final existingIndex = indexById[message.id];
    if (existingIndex == null) {
      indexById[message.id] = next.length;
      next.add(SubizaControllerMessage.fromMessage(message));
      changed = true;
      added = true;
    } else {
      final current = next[existingIndex];
      if (current.localState == null &&
          (current.deliveryStatus != message.deliveryStatus ||
              current.deliveredAt != message.deliveredAt ||
              current.readAt != message.readAt)) {
        next[existingIndex] = SubizaControllerMessage.fromMessage(message);
        changed = true;
      }
    }
  }
  if (!changed) return existing;
  if (!added) return next;
  // Dart's List.sort is unstable — decorate with the insertion index so equal
  // keys (notably multiple local echoes sharing the sentinel seq) never
  // scramble. JavaScript's sort is stable, which the TS reference relies on.
  final decorated = <({int index, SubizaControllerMessage message})>[
    for (var i = 0; i < next.length; i += 1) (index: i, message: next[i]),
  ];
  decorated.sort((a, b) {
    final aLocal = a.message.localState != null;
    final bLocal = b.message.localState != null;
    if (aLocal && !bLocal) return 1;
    if (!aLocal && bLocal) return -1;
    final bySeq = a.message.seqNum.compareTo(b.message.seqNum);
    return bySeq != 0 ? bySeq : a.index.compareTo(b.index);
  });
  return [for (final item in decorated) item.message];
}

/// The headless conversation controller. Create through
/// [SubizaSession.conversation]; never construct directly in app code.
class SubizaConversationController {
  SubizaConversationController({
    required this.session,
    String? conversationId,
    bool followSession = true,
    List<SubizaMessage>? seedMessages,
    Duration pollInterval = const Duration(seconds: 5),
  })  : _pollInterval = pollInterval,
        _pinnedNull = !followSession && conversationId == null {
    final realtime = session.realtime();
    final infoAtCreation = followSession ? session.info : null;
    final initialSeed = seedMessages ??
        (infoAtCreation?.conversationId != null ? infoAtCreation?.messages : null);
    _state = SubizaConversationState(
      conversationId: followSession ? infoAtCreation?.conversationId : conversationId,
      messages: initialSeed != null ? mergeMessages(const [], initialSeed) : const [],
      status: 'idle',
      error: null,
      sending: false,
      typingActors: const [],
      connected: realtime.connected,
      supportOnline: session.info?.supportOnline ?? false,
    );

    _realtimeSubscription = realtime.events.listen(_handleRealtimeEvent);
    // Polling needs no separate connectivity watcher: `_patch` re-evaluates it
    // on every state change, and connectivity changes always come through a patch.

    if (followSession && infoAtCreation == null) {
      // Created before connect() finished: wait for the session, then bind its
      // conversation and seed atomically (PROTOCOL.md §6.2). Consumers never
      // have to care about construction ordering.
      _state = _state.copyWith(status: 'loading');
      unawaited(
        session.connect().then((info) {
          if (_destroyed) return;
          if (info != null) {
            _patch(
              conversationId: () => info.conversationId,
              // Union, not replacement: live frames may already have delivered
              // messages while the bind was in flight.
              messages: info.conversationId != null
                  ? mergeMessages(_state.messages, info.messages)
                  : _state.messages,
              supportOnline: info.supportOnline,
            );
          }
          _initializeLoaded();
        }).catchError((Object error) {
          if (_destroyed) return;
          _patch(status: 'error', error: () => error.toString());
        }),
      );
    } else {
      _initializeLoaded();
    }
    _syncPolling();
    session.trackController(this);
  }

  final SubizaSession session;
  final Duration _pollInterval;
  final bool _pinnedNull;

  late SubizaConversationState _state;
  final StreamController<SubizaConversationState> _stateController =
      StreamController<SubizaConversationState>.broadcast(sync: true);
  late final StreamSubscription<SubizaRealtimeEvent> _realtimeSubscription;
  bool _destroyed = false;
  Timer? _typingIdleTimer;
  Timer? _typingExpiryTimer;
  Timer? _pollTimer;
  bool _isTypingSent = false;
  int _lastReadSeqSent = 0;
  int _localCounter = 0;

  /// Original send inputs are kept per echo so retries reproduce attachments
  /// and reply context exactly instead of degrading to text-only.
  final Map<String, _PendingInput> _pendingInputs = <String, _PendingInput>{};

  /// Current immutable state snapshot.
  SubizaConversationState get state => _state;

  /// Subscribe to state changes. The listener fires immediately with the
  /// current state, then on every change — same contract as the TS SDK.
  StreamSubscription<SubizaConversationState> listen(
    void Function(SubizaConversationState state) listener,
  ) {
    listener(_state);
    return _stateController.stream.listen(listener);
  }

  /// Raw state stream for StreamBuilder-style bindings.
  Stream<SubizaConversationState> get stream => _stateController.stream;

  void _emit() {
    if (!_stateController.isClosed) _stateController.add(_state);
  }

  void _patch({
    String? Function()? conversationId,
    List<SubizaControllerMessage>? messages,
    String? status,
    String? Function()? error,
    bool? sending,
    List<SubizaTypingActor>? typingActors,
    bool? connected,
    bool? supportOnline,
  }) {
    _state = _state.copyWith(
      conversationId: conversationId,
      messages: messages,
      status: status,
      error: error,
      sending: sending,
      typingActors: typingActors,
      connected: connected,
      supportOnline: supportOnline,
    );
    _syncPolling();
    _emit();
  }

  /// Force a REST refresh of the message list.
  Future<void> refresh() async {
    final conversationId = _state.conversationId;
    if (conversationId == null || _destroyed) return;
    try {
      final result = await session.listMessages(conversationId: conversationId);
      if (_destroyed) return;
      var maxSeq = 0;
      for (final message in result) {
        if (message.seqNum > maxSeq) maxSeq = message.seqNum;
      }
      if (maxSeq > 0) session.realtime().advanceLastSeq(maxSeq);
      _patch(
        messages: mergeMessages(_state.messages, result),
        status: 'ready',
        error: () => null,
      );
    } on Object catch (error) {
      if (_destroyed) return;
      _patch(
        status: (_state.status == 'idle' || _state.status == 'loading') ? 'error' : _state.status,
        error: () => error.toString(),
      );
    }
  }

  void _handleAgentRead(int seqNum, String readAt) {
    // Agents read up to seqNum: mark our own (contact) messages accordingly.
    final next = _state.messages.map((message) {
      if (message.actorType == SubizaActorType.contact &&
          message.localState == null &&
          message.seqNum <= seqNum) {
        return message.copyEcho(
          deliveryStatus: SubizaDeliveryStatus.read,
          readAt: readAt,
        );
      }
      return message;
    }).toList();
    _patch(messages: next);
  }

  void _clearTypingActors() {
    _typingExpiryTimer?.cancel();
    _typingExpiryTimer = null;
    if (_state.typingActors.isNotEmpty) {
      _patch(typingActors: const []);
    }
  }

  // Live frames drive every incremental state transition; REST is only for
  // initial load and gap recovery.
  void _handleRealtimeEvent(SubizaRealtimeEvent event) {
    if (_destroyed) return;
    final conversationId = _state.conversationId;
    switch (event) {
      case SubizaConnectionEvent():
        _patch(connected: event.connected);
      case SubizaMessageCreatedEvent():
        final message = event.message;
        if (conversationId != null ? message.conversationId != conversationId : _pinnedNull) return;
        _patch(
          messages: mergeMessages(_state.messages, [message]),
          conversationId: conversationId == null ? () => message.conversationId : null,
        );
        // An agent message means they stopped typing; contact messages don't echo.
        if (message.actorType == SubizaActorType.agent || message.actorType == SubizaActorType.aiAgent) {
          _clearTypingActors();
        }
      case SubizaSyncBatchEvent():
        if (_pinnedNull && conversationId == null) return;
        final scoped = conversationId != null
            ? event.events.where((item) => item.conversationId == conversationId).toList()
            : event.events;
        if (scoped.isEmpty) return;
        _patch(messages: mergeMessages(_state.messages, scoped));
      case SubizaSyncRequiredEvent():
        unawaited(refresh());
      case SubizaTypingEvent():
        if (conversationId != null ? event.conversationId != conversationId : _pinnedNull) return;
        final agents = event.typers.where((t) => t.actorType == 'agent').toList();
        _patch(typingActors: agents);
        // Server-side typing TTL is ~6s; the safety timer covers lost frames.
        _typingExpiryTimer?.cancel();
        _typingExpiryTimer = Timer(const Duration(milliseconds: _typingActorExpiryMs), () {
          _typingExpiryTimer = null;
          _patch(typingActors: const []);
        });
      case SubizaMessageReadEvent():
        if (event.readerType != 'agent') return;
        if (conversationId != null ? event.conversationId != conversationId : _pinnedNull) return;
        _handleAgentRead(event.seqNum, event.readAt);
      case SubizaSupportPresenceEvent():
        _patch(supportOnline: event.online);
        if (!event.online) _clearTypingActors();
      case SubizaRealtimeErrorEvent():
        return;
    }
  }

  // Polling fallback: active only while the socket reports disconnected
  // (PROTOCOL.md §6.6).
  void _syncPolling() {
    final shouldPoll = !_state.connected && _state.conversationId != null && !_destroyed;
    if (shouldPoll && _pollTimer == null) {
      _pollTimer = Timer.periodic(_pollInterval, (_) {
        unawaited(refresh());
      });
    } else if (!shouldPoll && _pollTimer != null) {
      _pollTimer?.cancel();
      _pollTimer = null;
    }
  }

  // Initial load: seeds skip the fetch; without a conversation there is nothing
  // to load.
  void _initializeLoaded() {
    if (_state.messages.isNotEmpty) {
      _patch(status: 'ready', error: () => null);
    } else if (_state.conversationId != null) {
      _patch(status: 'loading');
      unawaited(refresh());
    } else {
      _patch(status: 'ready');
    }
  }

  // Sends are serialized (PROTOCOL.md §6.4.2): before the first conversation
  // exists, two concurrent sends would otherwise both POST without a
  // conversationId and create two separate conversations. The chain also makes
  // retries strictly ordered.
  Future<void> _sendChain = Future<void>.value();

  Future<void> _enqueueSend(String localId) {
    _sendChain = _sendChain.then((_) => _performSend(localId));
    return _sendChain;
  }

  Future<void> _performSend(String localId) async {
    final input = _pendingInputs[localId];
    if (input == null) {
      final stillPending = _state.messages.any((m) => m.localState == 'pending');
      if (_state.sending != stillPending) _patch(sending: stillPending);
      return;
    }
    try {
      final result = await session.sendMessage(
        conversationId: _state.conversationId,
        bodyMarkdown: input.bodyMarkdown,
        attachmentIds: input.attachmentIds,
        replyToEventId: input.replyToEventId,
      );
      if (_destroyed) return;
      // Replace the local echo with the server-confirmed message.
      _pendingInputs.remove(localId);
      final withoutEcho = _state.messages.where((m) => m.localId != localId).toList();
      final nextMessages = mergeMessages(withoutEcho, [result.message]);
      _patch(
        messages: nextMessages,
        conversationId: () => result.conversationId,
        sending: nextMessages.any((m) => m.localState == 'pending'),
      );
    } on Object catch (error) {
      if (_destroyed) return;
      final nextMessages = _state.messages
          .map((m) => m.localId == localId ? m.copyEcho(localState: 'failed') : m)
          .toList();
      _patch(
        messages: nextMessages,
        sending: nextMessages.any((m) => m.localState == 'pending'),
        error: () => error.toString(),
      );
    }
  }

  /// Optimistically appends the message, then confirms or marks it failed.
  Future<void> send({
    required String bodyMarkdown,
    List<String>? attachmentIds,
    String? replyToEventId,
  }) async {
    if (_destroyed) return;
    final trimmed = bodyMarkdown.trim();
    if (trimmed.isEmpty && (attachmentIds == null || attachmentIds.isEmpty)) return;
    _localCounter += 1;
    final localId = 'local-${DateTime.now().millisecondsSinceEpoch}-$_localCounter';
    final echo = SubizaControllerMessage(
      id: localId,
      localId: localId,
      localState: 'pending',
      conversationId: _state.conversationId ?? '',
      // Local echoes sort after confirmed messages regardless of seq — see
      // mergeMessages — so a stable huge seq keeps insertion order stable.
      seqNum: 9007199254740991,
      actorType: SubizaActorType.contact,
      actorName: null,
      eventType: 'message',
      bodyMarkdown: trimmed.isEmpty ? '(attachment)' : trimmed,
      attachments: const [],
      createdAt: DateTime.now().toUtc().toIso8601String(),
    );
    _patch(
      messages: [..._state.messages, echo],
      sending: true,
      error: () => null,
    );
    _pendingInputs[localId] = _PendingInput(
      bodyMarkdown: trimmed,
      attachmentIds: attachmentIds,
      replyToEventId: replyToEventId,
    );
    // A completed send implies the user stopped typing.
    setTyping(false);
    await _enqueueSend(localId);
  }

  /// Remove a failed local echo, e.g. when the user discards it.
  void discardLocal(String localId) {
    _pendingInputs.remove(localId);
    final nextMessages = _state.messages.where((m) => m.localId != localId).toList();
    _patch(
      messages: nextMessages,
      sending: nextMessages.any((m) => m.localState == 'pending'),
    );
  }

  /// Re-sends a failed local echo.
  Future<void> retryLocal(String localId) async {
    SubizaControllerMessage? echo;
    for (final message in _state.messages) {
      if (message.localId == localId && message.localState == 'failed') {
        echo = message;
        break;
      }
    }
    if (echo == null) return;
    _patch(
      messages: _state.messages
          .map((m) => m.localId == localId ? m.copyEcho(localState: 'pending') : m)
          .toList(),
      sending: true,
      error: () => null,
    );
    await _enqueueSend(localId);
  }

  /// Typing notification with protocol-correct timing baked in (PROTOCOL.md
  /// §6.5): calling with `true` sends immediately (edge-triggered) and arms a
  /// 3s idle timer that sends `false`.
  void setTyping(bool isTyping) {
    final conversationId = _state.conversationId;
    if (conversationId == null || _destroyed) return;
    _typingIdleTimer?.cancel();
    _typingIdleTimer = null;
    if (isTyping) {
      if (!_isTypingSent) {
        _isTypingSent = true;
        session.realtime().sendTyping(conversationId: conversationId, isTyping: true);
      }
      // Reference behavior: silence for 3s means "stopped typing".
      _typingIdleTimer = Timer(const Duration(milliseconds: _typingIdleMs), () {
        _typingIdleTimer = null;
        _isTypingSent = false;
        session.realtime().sendTyping(conversationId: conversationId, isTyping: false);
      });
    } else if (_isTypingSent) {
      _isTypingSent = false;
      session.realtime().sendTyping(conversationId: conversationId, isTyping: false);
    }
  }

  /// Sends a read receipt for the newest support message if one is due
  /// (PROTOCOL.md §6.7). UIs call this when the conversation becomes visible
  /// and when new support messages arrive while visible. Deduped internally.
  void markRead() {
    final conversationId = _state.conversationId;
    if (conversationId == null || _destroyed) return;
    // Read position is defined by the newest support-authored message.
    var maxSupportSeq = 0;
    for (final message in _state.messages) {
      if (message.localState == null &&
          message.actorType != SubizaActorType.contact &&
          message.seqNum > maxSupportSeq) {
        maxSupportSeq = message.seqNum;
      }
    }
    if (maxSupportSeq <= 0 || maxSupportSeq <= _lastReadSeqSent) return;
    if (session.realtime().sendReadReceipt(conversationId: conversationId, seqNum: maxSupportSeq)) {
      _lastReadSeqSent = maxSupportSeq;
    }
  }

  /// Tears the controller down. Never throws (PROTOCOL.md §6.9).
  void destroy() {
    if (_destroyed) return;
    _destroyed = true;
    _typingIdleTimer?.cancel();
    _typingExpiryTimer?.cancel();
    _pollTimer?.cancel();
    unawaited(_realtimeSubscription.cancel());
    session.untrackController(this);
    unawaited(_stateController.close());
  }
}
