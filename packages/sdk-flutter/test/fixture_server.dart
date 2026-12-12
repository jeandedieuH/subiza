/// Fixture-driven test harness: a real localhost `HttpServer` (plus real
/// WebSocket endpoint) serving the shared wire fixtures from
/// `packages/sdk-core/contract/fixtures`. Tests exercise actual sockets and
/// actual HTTP — no mocking frameworks, no hand-stubbed transports.
///
/// One nuance on purpose: the `sessionToken` inside init fixtures is
/// rewritten with a freshly-minted `sw1` token at serve time. The fixture
/// files are canonical for shape, but token expiry must be relative to the
/// test run or renewal-timing behavior would rot as wall-clock time passes.
library;

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart' show fail;

/// Loads a shared contract fixture as decoded JSON.
Object? loadFixture(String name) {
  final file = File('../sdk-core/contract/fixtures/$name');
  if (!file.existsSync()) {
    fail('fixture not found: ${file.path} (tests must run from the package root)');
  }
  return jsonDecode(file.readAsStringSync());
}

/// Loads a fixture as a mutable JSON object.
Map<String, dynamic> loadFixtureObject(String name) {
  return Map<String, dynamic>.from(loadFixture(name) as Map<String, dynamic>);
}

/// Mints an unsigned-shape-valid sw1 token — tests never verify the signature.
String mintToken({
  String workspaceId = 'ws_example',
  String contactId = '0191e9b5-7c00-7aa0-8000-000000000001',
  int expiresInSeconds = 3600,
  String? anonymousToken,
}) {
  final claims = <String, Object?>{
    'workspaceId': workspaceId,
    'contactId': contactId,
    'exp': (DateTime.now().millisecondsSinceEpoch ~/ 1000) + expiresInSeconds,
    if (anonymousToken != null) 'anonymousToken': anonymousToken,
  };
  final body = base64Url.encode(utf8.encode(jsonEncode(claims))).replaceAll('=', '');
  return 'sw1.$body.fakesig';
}

/// One captured HTTP request.
class CapturedRequest {
  CapturedRequest({
    required this.method,
    required this.path,
    required this.authorization,
    required this.contentType,
    required this.bodyText,
  });

  final String method;
  final String path;
  final String? authorization;
  final String? contentType;
  final String bodyText;

  Object? get json => bodyText.isEmpty ? null : jsonDecode(bodyText);
}

/// A connected WebSocket client as seen by the server.
class ServerSocket {
  ServerSocket(this.socket);

  final WebSocket socket;
  final List<String> received = [];

  static ServerSocket wrap(WebSocket socket) {
    final wrapper = ServerSocket(socket);
    socket.listen(
      (data) {
        if (data is String) wrapper.received.add(data);
      },
      onError: (Object _) {},
    );
    return wrapper;
  }

  List<dynamic> get receivedJson => received.map(jsonDecode).toList();

  void send(Object frame) {
    socket.add(jsonEncode(frame));
  }

  Future<void> closeWith([int? code]) async {
    await socket.close(code);
  }

  /// Waits until at least [count] frames have arrived (with timeout).
  Future<void> awaitFrames(int count, {Duration timeout = const Duration(seconds: 5)}) async {
    final deadline = DateTime.now().add(timeout);
    while (received.length < count) {
      if (DateTime.now().isAfter(deadline)) {
        fail('timed out waiting for $count frames; got ${received.length}: $received');
      }
      await Future<void>.delayed(const Duration(milliseconds: 10));
    }
  }
}

/// The localhost server. Handles REST routes with programmable responses and
/// upgrades `/ws/widget` connections into inspectable [ServerSocket]s.
class FixtureServer {
  FixtureServer._(this._server);

  final HttpServer _server;
  final List<CapturedRequest> requests = [];
  final List<ServerSocket> sockets = [];

  /// Route table: `METHOD /path` → response body (+ status). Values may be
  /// replaced mid-test to script failures.
  final Map<String, (Object?, int)> routes = {};

  /// Ordered response scripts: each matching request consumes the next entry;
  /// the final entry repeats once exhausted. Deterministic failure scripting
  /// (e.g. 401 once, then success) without mid-test route swapping races.
  final Map<String, List<(Object?, int)>> scripts = {};

  /// Installs an ordered response script for a route.
  void script(String method, String path, List<(Object?, int)> responses) {
    scripts['$method $path'] = List.of(responses);
  }

  /// Custom handler override — when set, it owns the response entirely.
  Future<void> Function(HttpRequest request)? onUnhandled;

  /// When true (default), init responses get a freshly-minted sessionToken.
  bool rewriteInitToken = true;

  /// When true, WebSocket upgrade requests are rejected with 400 — drives the
  /// client's disconnected/polling-fallback path deterministically.
  bool refuseWebSockets = false;

  static Future<FixtureServer> start() async {
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    final harness = FixtureServer._(server);
    server.listen(harness._handle);
    return harness;
  }

  String get baseUrl => 'http://${InternetAddress.loopbackIPv4.address}:${_server.port}';
  int get port => _server.port;

  /// Registers a JSON route returning [body] with [status].
  void respond(String method, String path, Object? body, {int status = 200}) {
    routes['$method $path'] = (body, status);
  }

  /// Installs the standard fixture-backed routes.
  void useStandardFixtures({bool returningVisitor = true}) {
    respond(
      'POST',
      '/api/v1/widget/init',
      loadFixtureObject(
        returningVisitor ? 'init-response-returning.json' : 'init-response-new-visitor.json',
      ),
    );
    respond('GET', '/api/v1/client/conversations', loadFixtureObject('conversations-list.json'));
    respond(
      'GET',
      '/api/v1/client/conversations/conv_0191e9b57c007aa0800000000000100/messages',
      loadFixtureObject('messages-list.json'),
    );
    respond('POST', '/api/v1/widget/messages', loadFixtureObject('send-message-response.json'), status: 201);
    respond(
      'POST',
      '/api/v1/client/conversations',
      loadFixtureObject('send-message-response.json'),
      status: 201,
    );
    respond(
      'POST',
      '/api/v1/widget/attachments',
      loadFixtureObject('attachment-upload-response.json'),
      status: 201,
    );
    respond('POST', '/api/v1/widget/mobile/devices', loadFixtureObject('register-push-response.json'));
    respond('POST', '/api/v1/widget/proactive/evaluate', loadFixtureObject('proactive-trigger.json'));
    respond('POST', '/api/v1/csat', loadFixtureObject('csat-response.json'));
  }

  Future<void> _handle(HttpRequest request) async {
    final path = request.uri.path;

    if (path == '/ws/widget') {
      if (!refuseWebSockets && WebSocketTransformer.isUpgradeRequest(request)) {
        final socket = await WebSocketTransformer.upgrade(request);
        sockets.add(ServerSocket.wrap(socket));
      } else {
        request.response.statusCode = 400;
        await request.response.close();
      }
      return;
    }

    final key = '${request.method} $path';
    // Read raw bytes then decode leniently: multipart uploads carry binary
    // payloads that are not valid UTF-8, and strict decoding would throw.
    final buffer = BytesBuilder();
    await for (final chunk in request) {
      buffer.add(chunk);
    }
    final bodyText = utf8.decode(buffer.takeBytes(), allowMalformed: true);
    requests.add(
      CapturedRequest(
        method: request.method,
        path: path,
        authorization: request.headers.value('authorization'),
        contentType: request.headers.value('content-type'),
        bodyText: bodyText,
      ),
    );

    var entry = routes[key];
    final scriptEntries = scripts[key];
    if (scriptEntries != null && scriptEntries.isNotEmpty) {
      entry = scriptEntries.removeAt(0);
      // The final entry repeats forever once the script is exhausted.
      if (scriptEntries.isEmpty) scriptEntries.add(entry);
    }
    if (entry != null) {
      var (body, status) = entry;
      if (key == 'POST /api/v1/widget/init' && rewriteInitToken && body is Map<String, dynamic>) {
        body = Map<String, dynamic>.from(body);
        body['sessionToken'] = mintToken();
      }
      request.response
        ..statusCode = status
        ..headers.contentType = ContentType.json
        ..write(jsonEncode(body));
      await request.response.close();
      return;
    }

    final custom = onUnhandled;
    if (custom != null) {
      await custom(request);
      return;
    }

    request.response
      ..statusCode = 404
      ..headers.contentType = ContentType.json
      ..write(jsonEncode(<String, String>{'error': 'not found'}));
    await request.response.close();
  }

  /// Waits until at least [count] requests matching [pathSubstring] arrived.
  Future<void> awaitRequests(
    String pathSubstring, {
    int count = 1,
    Duration timeout = const Duration(seconds: 5),
  }) async {
    final deadline = DateTime.now().add(timeout);
    while (requests.where((r) => r.path.contains(pathSubstring)).length < count) {
      if (DateTime.now().isAfter(deadline)) {
        fail(
          'timed out waiting for $count requests to $pathSubstring; '
          'got ${requests.map((r) => '${r.method} ${r.path}').toList()}',
        );
      }
      await Future<void>.delayed(const Duration(milliseconds: 10));
    }
  }

  /// Waits until at least one socket is connected.
  Future<ServerSocket> awaitSocket({Duration timeout = const Duration(seconds: 5)}) async {
    final deadline = DateTime.now().add(timeout);
    while (sockets.isEmpty) {
      if (DateTime.now().isAfter(deadline)) {
        fail('timed out waiting for a WebSocket connection');
      }
      await Future<void>.delayed(const Duration(milliseconds: 10));
    }
    return sockets.last;
  }

  Future<void> close() async {
    for (final socket in sockets) {
      try {
        await socket.socket.close();
      } on Object {
        // teardown must never throw
      }
    }
    await _server.close(force: true);
  }
}
