/// Stateful end-user session — the single public entry point of the client
/// lane (PROTOCOL.md §2, §4).
///
/// Owns everything consumers would otherwise reimplement badly:
/// - token acquisition (self-service `/init` or externally-minted `tokenProvider`)
/// - visitor continuity through a pluggable storage adapter (anonymousToken)
/// - proactive renewal scheduled from the token's embedded `exp` at ~90% of TTL
/// - a single renew-and-retry backstop when a request unexpectedly 401s
/// - the realtime connection and conversation controllers hanging off it
library;

import 'dart:async';

import 'package:subiza/src/conversation.dart';
import 'package:subiza/src/errors.dart';
import 'package:subiza/src/realtime.dart';
import 'package:subiza/src/storage.dart';
import 'package:subiza/src/token.dart';
import 'package:subiza/src/transport.dart';
import 'package:subiza/src/types.dart';

/// Configuration for [SubizaSession] — exactly one of the two modes
/// (PROTOCOL.md §2).
sealed class SubizaSessionOptions {
  const SubizaSessionOptions({
    required this.apiUrl,
    this.storage,
  });

  final String apiUrl;
  final SubizaStorageAdapter? storage;
}

/// Mode A — self-service visitor session (anonymous or HMAC-identified).
class SubizaSelfServiceOptions extends SubizaSessionOptions {
  const SubizaSelfServiceOptions({
    required super.apiUrl,
    required this.workspaceId,
    this.identity,
    super.storage,
  });

  final String workspaceId;
  final SubizaIdentity? identity;
}

/// Mode B — externally-minted token session for bespoke integrations.
class SubizaExternalTokenOptions extends SubizaSessionOptions {
  const SubizaExternalTokenOptions({
    required super.apiUrl,
    required this.tokenProvider,
    super.storage,
  });

  final FutureOr<String> Function() tokenProvider;
}

/// Result of sending a message (PROTOCOL.md §4.4).
class SubizaSendMessageResult {
  const SubizaSendMessageResult({required this.conversationId, required this.message});

  final String conversationId;
  final SubizaMessage message;
}

// Renewal scheduling: renew at ~90% of remaining TTL, minimum 60s margin so
// clock skew and renewal latency never cut it close (PROTOCOL.md §2.4.1).
Duration? renewalDelay(String token, {DateTime? now}) {
  final claims = decodeSubizaToken(token);
  if (claims == null) return null;
  final nowMs = (now ?? DateTime.now()).millisecondsSinceEpoch;
  final remainingMs = claims.exp * 1000 - nowMs;
  if (remainingMs <= 0) return Duration.zero;
  final margin = remainingMs * 0.1 > 60000 ? remainingMs * 0.1 : 60000.0;
  final delayMs = (remainingMs - margin).clamp(0, 7 * 24 * 60 * 60 * 1000);
  return Duration(milliseconds: delayMs.round());
}

// Renewal failures retry forever with capped exponential backoff: the token is
// still valid inside its margin, and transient network failure must not strand
// the session once it recovers (PROTOCOL.md §2.4.2).
Duration renewalRetryDelay(int attempt) {
  final ms = 5000 * (1 << attempt.clamp(0, 30));
  return Duration(milliseconds: ms > 5 * 60 * 1000 ? 5 * 60 * 1000 : ms);
}

/// The end-user session. Construct with `SubizaSession(options)`, then either
/// [connect] explicitly or let the first authed call connect lazily.
class SubizaSession {
  SubizaSession(SubizaSessionOptions options)
    : _options = options,
      _transport = SubizaTransport(apiUrl: options.apiUrl),
      _storage = options.storage ?? MemoryStorage() {
    final opts = options;
    if (opts is SubizaSelfServiceOptions) {
      _storageKey = 'subiza:client:v1|${_transport.baseUrl}|${opts.workspaceId}|anonymous-token';
    }
  }

  /// Test seam: production code never injects transport/realtime pieces, but
  /// fixture-driven tests point the whole session at a localhost server simply
  /// by using its URL — no injection needed.
  final SubizaSessionOptions _options;
  final SubizaTransport _transport;
  final SubizaStorageAdapter _storage;
  String? _storageKey;

  String? _currentToken;
  SubizaSessionInfo? _sessionInfo;
  Future<SubizaSessionInfo?>? _connectFuture;
  Timer? _renewalTimer;
  Future<void>? _renewalInFlight;
  bool _destroyed = false;
  SubizaRealtimeConnection? _realtimeInstance;
  final Set<SubizaConversationController> _controllers = <SubizaConversationController>{};

  String get apiUrl => _transport.baseUrl;

  bool get isSelfService => _options is SubizaSelfServiceOptions;

  /// Init payload after connect in self-service mode; null in external-token mode.
  SubizaSessionInfo? get info => _sessionInfo;

  /// Hidden registration hook so conversation controllers cascade into session
  /// teardown (PROTOCOL.md §6.9).
  void trackController(SubizaConversationController controller) {
    _controllers.add(controller);
  }

  void untrackController(SubizaConversationController controller) {
    _controllers.remove(controller);
  }

  void _clearRenewalTimer() {
    _renewalTimer?.cancel();
    _renewalTimer = null;
  }

  void _scheduleRenewal(String token) {
    _clearRenewalTimer();
    if (_destroyed) return;
    final delay = renewalDelay(token);
    if (delay == null) return; // non-sw1 token: rely on the reactive 401 path
    _renewalTimer = Timer(delay, () {
      _renewalTimer = null;
      unawaited(_runRenewal(0));
    });
  }

  void _scheduleRenewalRetry(int attempt) {
    if (_destroyed) return;
    _clearRenewalTimer();
    _renewalTimer = Timer(renewalRetryDelay(attempt), () {
      _renewalTimer = null;
      unawaited(_runRenewal(attempt + 1));
    });
  }

  Future<void> _runRenewal(int attempt) async {
    try {
      await _renewToken();
    } on Object {
      _scheduleRenewalRetry(attempt);
    }
  }

  Future<SubizaSessionInfo> _performInit() async {
    final options = _options;
    if (options is! SubizaSelfServiceOptions) {
      throw StateError('init is only available in self-service mode');
    }
    final storageKey = _storageKey;
    String? storedAnonymous;
    if (storageKey != null) {
      try {
        final raw = await _storage.getItem(storageKey);
        if (raw != null && raw.isNotEmpty) storedAnonymous = raw;
      } on Object {
        storedAnonymous = null;
      }
    }
    final body = <String, Object?>{
      'workspaceId': options.workspaceId,
      if (storedAnonymous != null) 'anonymousToken': storedAnonymous,
    };
    final identity = options.identity;
    if (identity != null) {
      if (identity.userId != null) body['userId'] = identity.userId;
      if (identity.userHash != null) body['userHash'] = identity.userHash;
      if (identity.name != null) body['name'] = identity.name;
      if (identity.email != null) body['email'] = identity.email;
      if (identity.locale != null) body['locale'] = identity.locale;
      if (identity.attributes != null) body['attributes'] = identity.attributes;
    }

    final data = await _transport.requestJson(method: 'POST', path: '/api/v1/widget/init', body: body);

    final anonymousToken = data['anonymousToken'] as String? ?? '';
    if (storageKey != null && anonymousToken.isNotEmpty) {
      // Persistence failure (full disk, revoked access) must never fail init.
      try {
        await _storage.setItem(storageKey, anonymousToken);
      } on Object {
        // ignore
      }
    }
    _currentToken = data['sessionToken'] as String?;

    final rawMessages = data['messages'];
    final brandingJson = data['branding'];
    final info = SubizaSessionInfo(
      contactId: data['contactId'] as String? ?? '',
      conversationId: data['conversationId'] as String?,
      merged: data['merged'] as bool? ?? false,
      csatUrl: data['csatUrl'] as String?,
      supportOnline: data['supportOnline'] as bool? ?? false,
      lastSeq: (data['lastSeq'] as num? ?? 0).toInt(),
      branding: brandingJson is Map<String, dynamic>
          ? SubizaBranding.fromJson(brandingJson)
          : const SubizaBranding(workspaceName: '', brandColor: '#1D4ED8', defaultLocale: 'en'),
      messages: rawMessages is List
          ? rawMessages.whereType<Map<String, dynamic>>().map(SubizaMessage.fromJson).toList()
          : const [],
    );
    _sessionInfo = info;
    _realtimeInstance?.advanceLastSeq(info.lastSeq);
    return info;
  }

  /// Acquires a fresh token regardless of mode; used by connect, renewal, and
  /// the 401 backstop.
  Future<SubizaSessionInfo?> _acquireToken() async {
    if (isSelfService) {
      return _performInit();
    }
    final options = _options as SubizaExternalTokenOptions;
    final token = await options.tokenProvider();
    if (token.isEmpty) {
      throw StateError('Subiza tokenProvider returned an empty token');
    }
    _currentToken = token;
    return null;
  }

  /// Deduplicated token renewal — concurrent callers share one in-flight renewal.
  Future<void> _renewToken() {
    final inFlight = _renewalInFlight;
    if (inFlight != null) return inFlight;
    final future = () async {
      try {
        await _acquireToken();
        final token = _currentToken;
        if (token != null) _scheduleRenewal(token);
      } finally {
        _renewalInFlight = null;
      }
    }();
    _renewalInFlight = future;
    return future;
  }

  bool _isTokenExpired(String token) {
    final claims = decodeSubizaToken(token);
    return claims != null && claims.exp * 1000 <= DateTime.now().millisecondsSinceEpoch;
  }

  Future<String> _ensureToken() async {
    if (_destroyed) throw StateError('Subiza session has been destroyed');
    final current = _currentToken;
    if (current == null) {
      await connect();
    } else if (_isTokenExpired(current)) {
      _currentToken = null;
      await _renewToken();
    }
    final token = _currentToken;
    if (token == null) throw StateError('Subiza session has no active token');
    return token;
  }

  /// Wraps every authenticated call: exactly one renew-and-retry on unexpected
  /// 401 (PROTOCOL.md §2.4.4).
  Future<T> _authed<T>(Future<T> Function(String token) fn) async {
    final token = await _ensureToken();
    try {
      return await fn(token);
    } on SubizaApiError catch (error) {
      if (!error.isUnauthorized) rethrow;
      await _renewToken();
      final retried = await _ensureToken();
      return fn(retried);
    }
  }

  /// Connects the session: acquires the first token (running init in
  /// self-service mode) and arms proactive renewal. Concurrent callers share
  /// one attempt; failures allow re-connecting.
  Future<SubizaSessionInfo?> connect() {
    if (_destroyed) throw StateError('Subiza session has been destroyed');
    final existing = _connectFuture;
    if (existing != null) return existing;
    late final Future<SubizaSessionInfo?> future;
    future = () async {
      try {
        final info = await _acquireToken();
        final token = _currentToken;
        if (token != null) _scheduleRenewal(token);
        return info;
      } finally {
        if (identical(_connectFuture, future)) _connectFuture = null;
      }
    }();
    _connectFuture = future;
    return future;
  }

  /// Imperatively replace the token (external-token mode escape hatch).
  void updateToken(String token) {
    _currentToken = token;
    _scheduleRenewal(token);
  }

  // --- Resource methods (PROTOCOL.md §4) ---

  Future<List<SubizaConversationSummary>> listConversations() {
    return _authed((token) async {
      final data = await _transport.requestJson(path: '/api/v1/client/conversations', token: token);
      final list = data['conversations'];
      return list is List
          ? list.whereType<Map<String, dynamic>>().map(SubizaConversationSummary.fromJson).toList()
          : const <SubizaConversationSummary>[];
    });
  }

  Future<SubizaSendMessageResult> createConversation({
    String? subject,
    required String bodyMarkdown,
    List<String>? attachmentIds,
  }) {
    return _authed((token) async {
      final data = await _transport.requestJson(
        method: 'POST',
        path: '/api/v1/client/conversations',
        body: <String, Object?>{
          if (subject != null) 'subject': subject,
          'bodyMarkdown': bodyMarkdown,
          if (attachmentIds != null && attachmentIds.isNotEmpty) 'attachmentIds': attachmentIds,
        },
        token: token,
      );
      return _parseSendResult(data);
    });
  }

  Future<List<SubizaMessage>> listMessages({required String conversationId}) {
    return _authed((token) async {
      final data = await _transport.requestJson(
        path: '/api/v1/client/conversations/${Uri.encodeComponent(conversationId)}/messages',
        token: token,
      );
      final list = data['messages'];
      return list is List
          ? list.whereType<Map<String, dynamic>>().map(SubizaMessage.fromJson).toList()
          : const <SubizaMessage>[];
    });
  }

  Future<SubizaSendMessageResult> sendMessage({
    String? conversationId,
    String? subject,
    required String bodyMarkdown,
    List<String>? attachmentIds,
    String? replyToEventId,
    Map<String, dynamic>? interactiveSubmission,
  }) {
    return _authed((token) async {
      final data = await _transport.requestJson(
        method: 'POST',
        path: '/api/v1/widget/messages',
        body: <String, Object?>{
          if (conversationId != null) 'conversationId': conversationId,
          if (subject != null) 'subject': subject,
          'bodyMarkdown': bodyMarkdown,
          if (attachmentIds != null && attachmentIds.isNotEmpty) 'attachmentIds': attachmentIds,
          if (replyToEventId != null) 'replyToEventId': replyToEventId,
          if (interactiveSubmission != null) 'interactiveSubmission': interactiveSubmission,
        },
        token: token,
      );
      return _parseSendResult(data);
    });
  }

  SubizaSendMessageResult _parseSendResult(Map<String, dynamic> data) {
    final message = data['message'];
    return SubizaSendMessageResult(
      conversationId: data['conversationId'] as String? ?? '',
      message: message is Map<String, dynamic>
          ? SubizaMessage.fromJson(message)
          : throw const SubizaApiError(200, 'send response missing message'),
    );
  }

  Future<SubizaAttachment> uploadAttachment(SubizaAttachmentUpload file) {
    return _authed((token) async {
      final data = await _transport.requestForm(
        path: '/api/v1/widget/attachments',
        file: file,
        token: token,
      );
      final attachment = data['attachment'];
      if (attachment is! Map<String, dynamic>) {
        throw const SubizaApiError(200, 'upload response missing attachment');
      }
      return SubizaAttachment.fromJson(attachment);
    });
  }

  Future<bool> registerPushDevice({
    required String platform, // 'ios' | 'android' | 'web'
    required String pushToken,
    String? appVersion,
    String? locale,
    String? timezone,
  }) {
    return _authed((token) async {
      final data = await _transport.requestJson(
        method: 'POST',
        path: '/api/v1/widget/mobile/devices',
        body: <String, Object?>{
          'platform': platform,
          'pushToken': pushToken,
          if (appVersion != null) 'appVersion': appVersion,
          if (locale != null) 'locale': locale,
          if (timezone != null) 'timezone': timezone,
        },
        token: token,
      );
      return data['registered'] as bool? ?? false;
    });
  }

  Future<SubizaProactiveTrigger?> evaluateProactive({
    String? pageUrl,
    int timeOnPageSeconds = 0,
    List<String> events = const [],
    Map<String, dynamic> attributes = const {},
  }) {
    return _authed((token) async {
      final data = await _transport.requestJson(
        method: 'POST',
        path: '/api/v1/widget/proactive/evaluate',
        body: <String, Object?>{
          if (pageUrl != null) 'pageUrl': pageUrl,
          'timeOnPageSeconds': timeOnPageSeconds,
          'events': events,
          'attributes': attributes,
        },
        token: token,
      );
      final trigger = data['trigger'];
      return trigger is Map<String, dynamic> ? SubizaProactiveTrigger.fromJson(trigger) : null;
    });
  }

  /// CSAT authenticates through the link token in the body — no bearer token
  /// (PROTOCOL.md §4.9).
  Future<int> submitCsat({required String token, required int score, String? comment}) async {
    final data = await _transport.requestJson(
      method: 'POST',
      path: '/api/v1/csat',
      body: <String, Object?>{
        'token': token,
        'score': score,
        if (comment != null) 'comment': comment,
      },
    );
    final rating = data['rating'];
    if (rating is Map<String, dynamic>) return (rating['score'] as num? ?? score).toInt();
    return score;
  }

  /// Shared realtime connection, created lazily on first access.
  SubizaRealtimeConnection realtime() {
    final existing = _realtimeInstance;
    if (existing != null) return existing;
    final instance = SubizaRealtimeConnection(
      apiUrl: _transport.baseUrl,
      getToken: _ensureToken,
      initialLastSeq: _sessionInfo?.lastSeq ?? 0,
      onAuthFailure: () {
        // The server actively rejected our token — force-expire it so the next
        // reconnect attempt mints a fresh one instead of looping on the dead one.
        _currentToken = null;
        unawaited(_renewToken().catchError((_) {}));
      },
    );
    _realtimeInstance = instance;
    return instance;
  }

  /// Creates a headless conversation controller (PROTOCOL.md §6).
  ///
  /// Pass-through semantics: omitted conversationId = follow the session's
  /// current conversation (bound lazily, even before connect); explicit null
  /// pins "no conversation yet"; a string pins that conversation.
  SubizaConversationController conversation({
    String? conversationId,
    bool pinNull = false,
    List<SubizaMessage>? seedMessages,
    Duration pollInterval = const Duration(seconds: 5),
  }) {
    return SubizaConversationController(
      session: this,
      conversationId: conversationId,
      followSession: conversationId == null && !pinNull,
      seedMessages: seedMessages,
      pollInterval: pollInterval,
    );
  }

  /// Tears everything down: renewal timers, realtime, controllers. Never throws.
  void destroy() {
    _destroyed = true;
    _clearRenewalTimer();
    unawaited(_realtimeInstance?.close());
    _realtimeInstance = null;
    for (final controller in _controllers.toList()) {
      controller.destroy();
    }
    _controllers.clear();
    _transport.close();
  }
}
