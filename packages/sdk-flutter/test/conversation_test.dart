import 'package:flutter_test/flutter_test.dart';
import 'package:subiza/subiza.dart';

import 'fixture_server.dart';

/// Watches controller state transitions and lets tests await predicates.
class StateWatch {
  StateWatch(SubizaConversationController controller) {
    subscription = controller.listen(states.add);
  }

  final List<SubizaConversationState> states = [];
  late final dynamic subscription;

  SubizaConversationState get latest => states.last;

  Future<SubizaConversationState> awaitWhere(
    bool Function(SubizaConversationState state) predicate, {
    Duration timeout = const Duration(seconds: 5),
    String? description,
  }) async {
    final deadline = DateTime.now().add(timeout);
    while (true) {
      for (final state in states.reversed) {
        if (predicate(state)) return state;
      }
      if (DateTime.now().isAfter(deadline)) {
        fail(
          'timed out waiting for ${description ?? 'state predicate'}; '
          'latest: status=${latest.status} messages=${latest.messages.length} '
          'connected=${latest.connected}',
        );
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

  SubizaSession selfService() {
    return SubizaSession(
      SubizaSelfServiceOptions(apiUrl: server.baseUrl, workspaceId: 'ws_example'),
    );
  }

  test('follow mode binds the init conversation and seeds its messages', () async {
    final session = selfService();
    addTearDown(session.destroy);
    final controller = session.conversation();
    addTearDown(controller.destroy);
    final watch = StateWatch(controller);

    final ready = await watch.awaitWhere(
      (s) => s.status == 'ready',
      description: 'ready state after lazy bind',
    );

    expect(ready.conversationId, 'conv_0191e9b57c007aa0800000000000100');
    expect(ready.messages, hasLength(3), reason: 'init seed must populate without a REST fetch');
    expect(ready.messages.map((m) => m.seqNum), [10, 11, 12]);
    expect(ready.supportOnline, isTrue);
    expect(
      server.requests.where((r) => r.path.contains('/messages')),
      isEmpty,
      reason: 'seeded controller must not refetch over REST',
    );
    await watch.cancel();
  });

  test('send optimistically echoes, then replaces with the server message', () async {
    final session = selfService();
    addTearDown(session.destroy);
    final controller = session.conversation();
    addTearDown(controller.destroy);
    final watch = StateWatch(controller);
    await watch.awaitWhere((s) => s.status == 'ready');

    // The echo must be visible synchronously before the network round-trip.
    final sendFuture = controller.send(bodyMarkdown: 'Thanks for your help!');
    final withEcho = watch.latest;
    expect(withEcho.messages.length, 4);
    final echo = withEcho.messages.last;
    expect(echo.localState, 'pending');
    expect(echo.actorType, SubizaActorType.contact);
    expect(echo.bodyMarkdown, 'Thanks for your help!');

    await sendFuture;
    final settled = await watch.awaitWhere(
      (s) => s.messages.any((m) => m.id == 'evt_0191e9b57c007aa0800000000000301'),
      description: 'server-confirmed message replacing the echo',
    );
    expect(
      settled.messages.where((m) => m.localState != null),
      isEmpty,
      reason: 'the pending echo must be replaced, not merged alongside',
    );
    expect(settled.sending, isFalse);
    await watch.cancel();
  });

  test('failed send marks the echo failed; retryLocal re-sends it', () async {
    server.script('POST', '/api/v1/widget/messages', [
      (<String, String>{'error': 'server exploded'}, 500),
      (loadFixtureObject('send-message-response.json'), 201),
    ]);
    final session = selfService();
    addTearDown(session.destroy);
    final controller = session.conversation();
    addTearDown(controller.destroy);
    final watch = StateWatch(controller);
    await watch.awaitWhere((s) => s.status == 'ready');

    await controller.send(bodyMarkdown: 'first attempt fails');
    final failed = await watch.awaitWhere(
      (s) => s.messages.any((m) => m.localState == 'failed'),
      description: 'failed echo',
    );
    final failedEcho = failed.messages.firstWhere((m) => m.localState == 'failed');
    expect(failedEcho.localId, isNotNull);

    await controller.retryLocal(failedEcho.localId!);
    final recovered = await watch.awaitWhere(
      (s) => s.messages.any((m) => m.id == 'evt_0191e9b57c007aa0800000000000301'),
      description: 'retry confirmed by server',
    );
    expect(recovered.messages.where((m) => m.localState != null), isEmpty);
    final sends = server.requests.where((r) => r.path == '/api/v1/widget/messages');
    expect(sends, hasLength(2), reason: 'exactly one original attempt plus one retry');
    await watch.cancel();
  });

  test('discardLocal removes a failed echo', () async {
    server.script('POST', '/api/v1/widget/messages', [
      (<String, String>{'error': 'server exploded'}, 500),
    ]);
    final session = selfService();
    addTearDown(session.destroy);
    final controller = session.conversation();
    addTearDown(controller.destroy);
    final watch = StateWatch(controller);
    await watch.awaitWhere((s) => s.status == 'ready');

    await controller.send(bodyMarkdown: 'will fail');
    final failed = await watch.awaitWhere((s) => s.messages.any((m) => m.localState == 'failed'));
    final echo = failed.messages.firstWhere((m) => m.localState == 'failed');

    controller.discardLocal(echo.localId!);
    expect(watch.latest.messages.where((m) => m.localState != null), isEmpty);
    expect(watch.latest.messages, hasLength(3), reason: 'discard must restore the pre-send list');
    await watch.cancel();
  });

  test('outbound typing: immediate true frame, idle false after 3s', () async {
    final session = selfService();
    addTearDown(session.destroy);
    final controller = session.conversation();
    addTearDown(controller.destroy);
    final watch = StateWatch(controller);
    await watch.awaitWhere((s) => s.status == 'ready');
    final socket = await server.awaitSocket();
    await socket.awaitFrames(1); // consume sync

    controller.setTyping(true);

    final deadline = DateTime.now().add(const Duration(seconds: 5));
    var sawStart = false;
    var sawStop = false;
    while (!sawStop && DateTime.now().isBefore(deadline)) {
      for (final raw in socket.receivedJson) {
        final frame = raw as Map<String, dynamic>;
        if (frame['type'] == 'presence.typing') {
          if (frame['isTyping'] == true) sawStart = true;
          if (frame['isTyping'] == false) sawStop = true;
        }
      }
      await Future<void>.delayed(const Duration(milliseconds: 25));
    }
    expect(sawStart, isTrue, reason: 'setTyping(true) must send immediately');
    expect(sawStop, isTrue, reason: 'the 3s idle timer must send isTyping=false');
    await watch.cancel();
  });

  test('inbound typing populates actors; an agent message clears them', () async {
    final session = selfService();
    addTearDown(session.destroy);
    final controller = session.conversation();
    addTearDown(controller.destroy);
    final watch = StateWatch(controller);
    await watch.awaitWhere((s) => s.status == 'ready');
    final socket = await server.awaitSocket();

    socket.send(<String, Object?>{
      'type': 'presence.typing',
      'conversationId': 'conv_0191e9b57c007aa0800000000000100',
      'typers': [
        <String, Object?>{'actorType': 'agent', 'userId': 'u_1', 'name': 'Aline', 'startedAt': '2026-01-05T10:03:00Z'},
      ],
    });

    final typing = await watch.awaitWhere(
      (s) => s.typingActors.isNotEmpty,
      description: 'typing actors populated',
    );
    expect(typing.typingActors.single.name, 'Aline');

    // The agent's actual message ends the typing state.
    final message = Map<String, dynamic>.from(
      (loadFixtureObject('send-message-response.json'))['message'] as Map<String, dynamic>,
    );
    message['id'] = 'evt_agent_reply';
    message['seqNum'] = 14;
    message['actorType'] = 'agent';
    message['actorName'] = 'Aline';
    socket.send(<String, Object?>{'type': 'timeline.event.created', 'message': message});

    await watch.awaitWhere(
      (s) => s.typingActors.isEmpty && s.messages.any((m) => m.id == 'evt_agent_reply'),
      description: 'typing cleared by agent message',
    );
    await watch.cancel();
  });

  test('markRead sends one deduped receipt for the newest support message', () async {
    final session = selfService();
    addTearDown(session.destroy);
    final controller = session.conversation();
    addTearDown(controller.destroy);
    final watch = StateWatch(controller);
    await watch.awaitWhere((s) => s.status == 'ready');
    final socket = await server.awaitSocket();
    await socket.awaitFrames(1); // consume sync

    // Push a new agent message so the read position advances past the seed.
    final message = Map<String, dynamic>.from(
      (loadFixtureObject('send-message-response.json'))['message'] as Map<String, dynamic>,
    );
    message['id'] = 'evt_agent_new';
    message['seqNum'] = 14;
    message['actorType'] = 'agent';
    socket.send(<String, Object?>{'type': 'timeline.event.created', 'message': message});
    await watch.awaitWhere((s) => s.messages.any((m) => m.id == 'evt_agent_new'));

    controller.markRead();
    controller.markRead(); // second call must be deduped

    final deadline = DateTime.now().add(const Duration(seconds: 3));
    var readFrames = 0;
    while (DateTime.now().isBefore(deadline)) {
      readFrames = socket.receivedJson
          .where((f) => (f as Map<String, dynamic>)['type'] == 'message.read')
          .length;
      if (readFrames >= 1) break;
      await Future<void>.delayed(const Duration(milliseconds: 10));
    }
    expect(readFrames, 1, reason: 'exactly one read receipt must go out');
    final frame = socket.receivedJson
        .cast<Map<String, dynamic>>()
        .firstWhere((f) => f['type'] == 'message.read');
    expect(frame['seqNum'], 14, reason: 'receipt covers the newest support message');
    await watch.cancel();
  });

  test('agent read frames mark contact messages as read', () async {
    final session = selfService();
    addTearDown(session.destroy);
    final controller = session.conversation();
    addTearDown(controller.destroy);
    final watch = StateWatch(controller);
    await watch.awaitWhere((s) => s.status == 'ready');
    final socket = await server.awaitSocket();

    // Seed has contact messages at seq 10 (already read) and 12 (delivered).
    socket.send(<String, Object?>{
      'type': 'message.read',
      'conversationId': 'conv_0191e9b57c007aa0800000000000100',
      'seqNum': 12,
      'readerType': 'agent',
      'readAt': '2026-01-05T10:06:00Z',
    });

    final read = await watch.awaitWhere(
      (s) => s.messages.any((m) => m.seqNum == 12 && m.deliveryStatus == SubizaDeliveryStatus.read),
      description: 'contact message marked read',
    );
    final seq12 = read.messages.firstWhere((m) => m.seqNum == 12);
    expect(seq12.readAt, '2026-01-05T10:06:00Z');
    await watch.cancel();
  });

  test('polling fallback refreshes while the socket is disconnected', () async {
    server.refuseWebSockets = true;
    final session = selfService();
    addTearDown(session.destroy);
    final controller = session.conversation(pollInterval: const Duration(milliseconds: 200));
    addTearDown(controller.destroy);
    final watch = StateWatch(controller);
    await watch.awaitWhere((s) => s.status == 'ready');

    expect(watch.latest.connected, isFalse, reason: 'refused upgrades must keep the socket down');

    // Initial ready state came from the seed; polling must now hit REST repeatedly.
    await server.awaitRequests('/messages', count: 2, timeout: const Duration(seconds: 3));
    await watch.cancel();
  });

  test('live frames for other conversations are ignored when pinned', () async {
    final session = selfService();
    addTearDown(session.destroy);
    final controller = session.conversation();
    addTearDown(controller.destroy);
    final watch = StateWatch(controller);
    await watch.awaitWhere((s) => s.status == 'ready');
    final socket = await server.awaitSocket();

    final message = Map<String, dynamic>.from(
      (loadFixtureObject('send-message-response.json'))['message'] as Map<String, dynamic>,
    );
    message['id'] = 'evt_other_conversation';
    message['conversationId'] = 'conv_someone_else';
    socket.send(<String, Object?>{'type': 'timeline.event.created', 'message': message});

    await Future<void>.delayed(const Duration(milliseconds: 300));
    expect(
      watch.latest.messages.any((m) => m.id == 'evt_other_conversation'),
      isFalse,
      reason: 'frames for other conversations must not merge into this one',
    );
    await watch.cancel();
  });

  test('sync.required triggers a REST refresh', () async {
    final session = selfService();
    addTearDown(session.destroy);
    final controller = session.conversation();
    addTearDown(controller.destroy);
    final watch = StateWatch(controller);
    await watch.awaitWhere((s) => s.status == 'ready');
    final socket = await server.awaitSocket();

    final before = server.requests.where((r) => r.path.contains('/messages')).length;
    socket.send(<String, Object?>{'type': 'sync.required', 'reason': 'gap-too-large'});

    await server.awaitRequests('/messages', count: before + 1);
    await watch.cancel();
  });
}
