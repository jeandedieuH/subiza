import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:subiza/subiza.dart';

import 'fixture_server.dart';

SubizaRealtimeConnection connectDirect(
  FixtureServer server, {
  int initialLastSeq = 12,
  void Function()? onAuthFailure,
  Duration pingInterval = const Duration(seconds: 25),
  Duration baseBackoff = const Duration(milliseconds: 50),
}) {
  return SubizaRealtimeConnection(
    apiUrl: server.baseUrl,
    getToken: () async => mintToken(),
    initialLastSeq: initialLastSeq,
    onAuthFailure: onAuthFailure,
    pingInterval: pingInterval,
    baseBackoff: baseBackoff,
  );
}

/// Collects realtime events into a list; tests then await predicates on it.
class EventLog {
  EventLog(SubizaRealtimeConnection connection) {
    subscription = connection.events.listen(events.add);
  }

  final List<SubizaRealtimeEvent> events = [];
  late final StreamSubscription<SubizaRealtimeEvent> subscription;

  Future<T> awaitType<T extends SubizaRealtimeEvent>({
    Duration timeout = const Duration(seconds: 5),
  }) async {
    final deadline = DateTime.now().add(timeout);
    while (true) {
      for (final event in events) {
        if (event is T) return event;
      }
      if (DateTime.now().isAfter(deadline)) {
        fail('timed out waiting for $T; got ${events.map((e) => e.runtimeType).toList()}');
      }
      await Future<void>.delayed(const Duration(milliseconds: 10));
    }
  }

  Future<void> cancel() async {
    await subscription.cancel();
  }
}

void main() {
  late FixtureServer server;

  setUp(() async {
    server = await FixtureServer.start();
    server.useStandardFixtures();
  });

  tearDown(() async {
    await server.close();
  });

  test('connects lazily and sends sync with the initial lastSeq', () async {
    final connection = connectDirect(server, initialLastSeq: 12);
    addTearDown(connection.close);
    expect(server.sockets, isEmpty, reason: 'constructing must not open sockets');

    final log = EventLog(connection);
    final socket = await server.awaitSocket();

    await socket.awaitFrames(1);
    final syncFrame = jsonDecode(socket.received.first) as Map<String, dynamic>;
    expect(syncFrame['type'], 'sync');
    expect(syncFrame['lastSeq'], 12);

    final connected = await log.awaitType<SubizaConnectionEvent>();
    expect(connected.connected, isTrue);
    await log.cancel();
  });

  test('timeline.event.created delivers a typed message and advances lastSeq', () async {
    final connection = connectDirect(server);
    addTearDown(connection.close);
    final log = EventLog(connection);
    final socket = await server.awaitSocket();

    final message = (loadFixtureObject('send-message-response.json'))['message'];
    socket.send(<String, Object?>{'type': 'timeline.event.created', 'message': message});

    final event = await log.awaitType<SubizaMessageCreatedEvent>();
    expect(event.message.id, 'evt_0191e9b57c007aa0800000000000301');
    expect(event.message.seqNum, 13);
    expect(connection.lastSeq, 13);
    await log.cancel();
  });

  test('sync.batch delivers the batch and updates the cursor', () async {
    final connection = connectDirect(server);
    addTearDown(connection.close);
    final log = EventLog(connection);
    final socket = await server.awaitSocket();

    final messages = (loadFixtureObject('messages-list.json'))['messages'] as List<dynamic>;
    socket.send(<String, Object?>{'type': 'sync.batch', 'events': messages, 'lastSeq': 12});

    final event = await log.awaitType<SubizaSyncBatchEvent>();
    expect(event.events, hasLength(3));
    expect(event.lastSeq, 12);
    await log.cancel();
  });

  test('presence and read frames map to typed events', () async {
    final connection = connectDirect(server);
    addTearDown(connection.close);
    final log = EventLog(connection);
    final socket = await server.awaitSocket();

    socket.send(<String, Object?>{
      'type': 'presence.typing',
      'conversationId': 'conv_1',
      'typers': [
        <String, Object?>{'actorType': 'agent', 'userId': 'u_1', 'name': 'Aline', 'startedAt': '2026-01-05T10:03:00Z'},
      ],
    });
    socket.send(<String, Object?>{
      'type': 'message.read',
      'conversationId': 'conv_1',
      'seqNum': 12,
      'readerType': 'agent',
      'readAt': '2026-01-05T10:04:00Z',
    });
    socket.send(<String, Object?>{'type': 'presence.support', 'online': true, 'onlineAgents': 2});

    final typing = await log.awaitType<SubizaTypingEvent>();
    expect(typing.typers.single.name, 'Aline');
    final read = await log.awaitType<SubizaMessageReadEvent>();
    expect(read.readerType, 'agent');
    expect(read.seqNum, 12);
    final presence = await log.awaitType<SubizaSupportPresenceEvent>();
    expect(presence.online, isTrue);
    expect(presence.onlineAgents, 2);
    await log.cancel();
  });

  test('sends ping frames at the configured interval', () async {
    final connection = connectDirect(server, pingInterval: const Duration(milliseconds: 200));
    addTearDown(connection.close);
    EventLog(connection);
    final socket = await server.awaitSocket();

    // sync + at least one ping within a second.
    await socket.awaitFrames(2, timeout: const Duration(seconds: 2));
    final types = socket.receivedJson.map((f) => (f as Map<String, dynamic>)['type']).toList();
    expect(types, contains('ping'));
  });

  test('close code 1008 reports auth failure', () async {
    var authFailures = 0;
    final connection = connectDirect(server, onAuthFailure: () => authFailures += 1);
    addTearDown(connection.close);
    EventLog(connection);
    final socket = await server.awaitSocket();

    await socket.closeWith(1008);

    final deadline = DateTime.now().add(const Duration(seconds: 3));
    while (authFailures == 0 && DateTime.now().isBefore(deadline)) {
      await Future<void>.delayed(const Duration(milliseconds: 10));
    }
    expect(authFailures, 1);
  });

  test('reconnects after an abnormal close', () async {
    final connection = connectDirect(server);
    addTearDown(connection.close);
    EventLog(connection);
    final first = await server.awaitSocket();
    await first.closeWith(1011);

    // Abnormal closure must schedule a backoff reconnect — a second socket appears.
    final deadline = DateTime.now().add(const Duration(seconds: 5));
    while (server.sockets.length < 2 && DateTime.now().isBefore(deadline)) {
      await Future<void>.delayed(const Duration(milliseconds: 10));
    }
    expect(server.sockets.length, greaterThanOrEqualTo(2), reason: 'client must reconnect');
  });

  test('close() is permanent — no reconnect', () async {
    final connection = connectDirect(server);
    EventLog(connection);
    await server.awaitSocket();
    await connection.close();

    final countAfterClose = server.sockets.length;
    await Future<void>.delayed(const Duration(milliseconds: 700));
    expect(server.sockets.length, countAfterClose);
  });

  test('sendTyping and sendReadReceipt emit protocol frames', () async {
    final connection = connectDirect(server);
    addTearDown(connection.close);
    EventLog(connection);
    final socket = await server.awaitSocket();

    connection.sendTyping(conversationId: 'conv_1', isTyping: true);
    connection.sendReadReceipt(conversationId: 'conv_1', seqNum: 14);

    await socket.awaitFrames(3); // sync + typing + read
    final frames = socket.receivedJson.cast<Map<String, dynamic>>();
    final typing = frames.firstWhere((f) => f['type'] == 'presence.typing');
    expect(typing['conversationId'], 'conv_1');
    expect(typing['isTyping'], isTrue);
    final read = frames.firstWhere((f) => f['type'] == 'message.read');
    expect(read['seqNum'], 14);
  });
}
