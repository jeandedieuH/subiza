/// Realtime transport for the `/ws/widget` protocol (PROTOCOL.md §5).
///
/// Owns the socket lifecycle completely: initial sync by `lastSeq`, ping
/// keepalive, exponential-backoff reconnect with jitter, and token refresh per
/// reconnect attempt through the injected `getToken` callback. Consumers only
/// subscribe to typed events and send presence frames.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:subiza/src/types.dart';

/// Events emitted by the realtime connection (PROTOCOL.md §5.3).
sealed class SubizaRealtimeEvent {
  const SubizaRealtimeEvent();
}

/// Socket connectivity changed; poll-based fallback should key off this.
class SubizaConnectionEvent extends SubizaRealtimeEvent {
  const SubizaConnectionEvent(this.connected);
  final bool connected;
}

/// A live public timeline event for this contact.
class SubizaMessageCreatedEvent extends SubizaRealtimeEvent {
  const SubizaMessageCreatedEvent(this.message);
  final SubizaMessage message;
}

/// Catch-up batch answering our sync request after (re)connect.
class SubizaSyncBatchEvent extends SubizaRealtimeEvent {
  const SubizaSyncBatchEvent(this.events, this.lastSeq);
  final List<SubizaMessage> events;
  final int lastSeq;
}

/// Server cannot diff-sync (gap too large) — consumers must refetch over REST.
class SubizaSyncRequiredEvent extends SubizaRealtimeEvent {
  const SubizaSyncRequiredEvent(this.reason);
  final String reason;
}

/// Snapshot of currently typing actors in a conversation; agents only matter.
class SubizaTypingEvent extends SubizaRealtimeEvent {
  const SubizaTypingEvent(this.conversationId, this.typers);
  final String conversationId;
  final List<SubizaTypingActor> typers;
}

/// An agent read the conversation up to `seqNum` (contact reads are not echoed).
class SubizaMessageReadEvent extends SubizaRealtimeEvent {
  const SubizaMessageReadEvent({
    required this.conversationId,
    required this.seqNum,
    required this.readerType,
    required this.readAt,
  });
  final String conversationId;
  final int seqNum;

  /// 'agent' or 'contact'.
  final String readerType;
  final String readAt;
}

/// Workspace support presence changed.
class SubizaSupportPresenceEvent extends SubizaRealtimeEvent {
  const SubizaSupportPresenceEvent({required this.online, required this.onlineAgents});
  final bool online;
  final int onlineAgents;
}

/// Server-side error frame or unparseable payload.
class SubizaRealtimeErrorEvent extends SubizaRealtimeEvent {
  const SubizaRealtimeErrorEvent(this.message);
  final String message;
}

/// Socket factory — injectable for tests and exotic runtimes. Defaults to
/// dart:io's [WebSocket.connect].
typedef SubizaWebSocketConnector = Future<WebSocket> Function(String url);

String buildWidgetWsUrl(String apiUrl, String token) {
  var base = apiUrl.trim();
  while (base.endsWith('/')) {
    base = base.substring(0, base.length - 1);
  }
  base = base.replaceFirst(RegExp('^http', caseSensitive: false), 'ws');
  return '$base/ws/widget?token=${Uri.encodeComponent(token)}';
}

/// The realtime connection handle. Create through
/// [SubizaRealtimeConnection.new], subscribe to [events], send presence with
/// [sendTyping]/[sendReadReceipt], and end with [close].
class SubizaRealtimeConnection {
  SubizaRealtimeConnection({
    required this.apiUrl,
    required Future<String> Function() getToken,
    int initialLastSeq = 0,
    SubizaWebSocketConnector? connector,
    void Function()? onAuthFailure,
    Duration pingInterval = const Duration(seconds: 25),
    Duration maxBackoff = const Duration(seconds: 15),
    Duration baseBackoff = const Duration(milliseconds: 500),
  })  : _getToken = getToken,
        _lastSeq = initialLastSeq,
        _connector = connector ?? WebSocket.connect,
        _onAuthFailure = onAuthFailure,
        _pingInterval = pingInterval,
        _maxBackoff = maxBackoff,
        _baseBackoff = baseBackoff;

  final String apiUrl;
  final Future<String> Function() _getToken;
  final SubizaWebSocketConnector _connector;
  final void Function()? _onAuthFailure;
  final Duration _pingInterval;
  final Duration _maxBackoff;
  final Duration _baseBackoff;
  final Random _random = Random();

  final StreamController<SubizaRealtimeEvent> _events =
      StreamController<SubizaRealtimeEvent>.broadcast(sync: true);

  WebSocket? _socket;
  StreamSubscription<dynamic>? _socketSubscription;
  bool _closed = false;
  bool _isConnected = false;
  int _lastSeq;
  int _attempt = 0;
  Timer? _reconnectTimer;
  Timer? _pingTimer;
  int _connectGeneration = 0;

  /// Typed event stream — the socket connects lazily on the first listener,
  /// so merely constructing a session never opens sockets consumers don't use.
  Stream<SubizaRealtimeEvent> get events {
    ensureStarted();
    return _events.stream;
  }

  bool get connected => _isConnected;

  /// Current sync cursor; advances as live frames arrive.
  int get lastSeq => _lastSeq;

  /// Connect lazily on first subscription. The generation counter increments
  /// synchronously inside [connect], so repeat calls before the first attempt
  /// resolves are harmless.
  void ensureStarted() {
    if (_socket != null || _closed || _connectGeneration > 0) return;
    unawaited(connect());
  }

  void _emit(SubizaRealtimeEvent event) {
    if (!_events.isClosed) _events.add(event);
  }

  void _setConnected(bool connected) {
    if (_isConnected == connected) return;
    _isConnected = connected;
    _emit(SubizaConnectionEvent(connected));
  }

  void _cancelPing() {
    _pingTimer?.cancel();
    _pingTimer = null;
  }

  void _cancelReconnect() {
    _reconnectTimer?.cancel();
    _reconnectTimer = null;
  }

  void _scheduleReconnect() {
    if (_closed || _reconnectTimer != null) return;
    final exponential = _baseBackoff.inMilliseconds * (1 << _attempt.clamp(0, 20));
    final delayMs = min(_maxBackoff.inMilliseconds, exponential) + _random.nextInt(400);
    _attempt += 1;
    _reconnectTimer = Timer(Duration(milliseconds: delayMs), () {
      _reconnectTimer = null;
      unawaited(connect());
    });
  }

  void _handleFrame(String raw) {
    final Object? decoded;
    try {
      decoded = jsonDecode(raw);
    } on FormatException {
      return;
    }
    if (decoded is! Map<String, dynamic>) return;
    switch (decoded['type']) {
      case 'timeline.event.created':
        final message = decoded['message'];
        if (message is! Map<String, dynamic>) return;
        final parsed = SubizaMessage.fromJson(message);
        _lastSeq = max(_lastSeq, parsed.seqNum);
        _emit(SubizaMessageCreatedEvent(parsed));
      case 'sync.batch':
        final events = decoded['events'];
        final batchLastSeq = decoded['lastSeq'] is num ? (decoded['lastSeq'] as num).toInt() : _lastSeq;
        _lastSeq = max(_lastSeq, batchLastSeq);
        _emit(
          SubizaSyncBatchEvent(
            events is List
                ? events.whereType<Map<String, dynamic>>().map(SubizaMessage.fromJson).toList()
                : const [],
            batchLastSeq,
          ),
        );
      case 'sync.required':
        _emit(SubizaSyncRequiredEvent(decoded['reason'] is String ? decoded['reason'] as String : ''));
      case 'presence.typing':
        final typers = decoded['typers'];
        _emit(
          SubizaTypingEvent(
            decoded['conversationId']?.toString() ?? '',
            typers is List
                ? typers.whereType<Map<String, dynamic>>().map(SubizaTypingActor.fromJson).toList()
                : const [],
          ),
        );
      case 'message.read':
        _emit(
          SubizaMessageReadEvent(
            conversationId: decoded['conversationId']?.toString() ?? '',
            seqNum: decoded['seqNum'] is num ? (decoded['seqNum'] as num).toInt() : 0,
            readerType: decoded['readerType'] == 'contact' ? 'contact' : 'agent',
            readAt: decoded['readAt'] is String
                ? decoded['readAt'] as String
                : DateTime.now().toUtc().toIso8601String(),
          ),
        );
      case 'presence.support':
        _emit(
          SubizaSupportPresenceEvent(
            online: decoded['online'] == true,
            onlineAgents: decoded['onlineAgents'] is num ? (decoded['onlineAgents'] as num).toInt() : 0,
          ),
        );
      case 'error':
        _emit(
          SubizaRealtimeErrorEvent(
            decoded['message'] is String ? decoded['message'] as String : 'Realtime error',
          ),
        );
      // pong and unknown frames carry no consumer value.
      default:
        return;
    }
  }

  /// One connect attempt. Token renewal failure, stale generations, and
  /// runtimes without sockets all degrade to the backoff path — never throws.
  Future<void> connect() async {
    if (_closed) return;
    final generation = ++_connectGeneration;

    final String token;
    try {
      token = await _getToken();
    } on Object {
      // Token renewal itself failed (offline/expired provider) — back off and retry.
      if (generation == _connectGeneration) _scheduleReconnect();
      return;
    }
    if (_closed || generation != _connectGeneration) return;

    final WebSocket ws;
    try {
      ws = await _connector(buildWidgetWsUrl(apiUrl, token));
    } on WebSocketException catch (error) {
      if (_closed || generation != _connectGeneration) return;
      if (error.message.contains('401')) {
        _onAuthFailure?.call();
      }
      _scheduleReconnect();
      return;
    } on Object {
      if (_closed || generation != _connectGeneration) return;
      _scheduleReconnect();
      return;
    }
    if (_closed || generation != _connectGeneration) {
      // A newer connect superseded this one while the handshake was in flight.
      unawaited(ws.close().catchError((_) {}));
      return;
    }
    _socket = ws;

    _socketSubscription = ws.listen(
      (data) {
        if (_socket != ws || _closed) return;
        if (data is String) _handleFrame(data);
      },
      onError: (Object _) {
        // The close (done) event follows errors in practice; nothing to do here.
      },
      onDone: () {
        if (_socket != ws || _closed) return;
        _socket = null;
        _cancelPing();
        _setConnected(false);
        if (ws.closeCode == 1008) {
          // Token rejected — force the session layer to mint a fresh one
          // before the next attempt rather than retrying the dead token forever.
          _onAuthFailure?.call();
        }
        _scheduleReconnect();
      },
      cancelOnError: false,
    );

    _attempt = 0;
    _setConnected(true);
    ws.add(jsonEncode(<String, Object>{'type': 'sync', 'lastSeq': _lastSeq}));
    _cancelPing();
    _pingTimer = Timer.periodic(_pingInterval, (_) {
      if (_socket?.readyState == WebSocket.open) {
        _socket?.add(jsonEncode(<String, Object>{'type': 'ping'}));
      }
    });
  }

  void sendTyping({required String conversationId, required bool isTyping}) {
    if (_socket?.readyState != WebSocket.open) return;
    _socket?.add(
      jsonEncode(<String, Object>{
        'type': 'presence.typing',
        'conversationId': conversationId,
        'isTyping': isTyping,
      }),
    );
  }

  void advanceLastSeq(int seq) {
    if (seq > _lastSeq) _lastSeq = seq;
  }

  bool sendReadReceipt({required String conversationId, required int seqNum}) {
    if (_socket?.readyState != WebSocket.open) return false;
    _socket?.add(
      jsonEncode(<String, Object>{
        'type': 'message.read',
        'conversationId': conversationId,
        'seqNum': seqNum,
      }),
    );
    return true;
  }

  /// Permanently closes the connection; no further reconnects. Never throws.
  Future<void> close() async {
    _closed = true;
    _connectGeneration += 1;
    _cancelPing();
    _cancelReconnect();
    final current = _socket;
    _socket = null;
    _setConnected(false);
    try {
      await _socketSubscription?.cancel();
      await current?.close();
    } on Object {
      // close() must never throw during teardown.
    }
    if (!_events.isClosed) await _events.close();
  }
}
