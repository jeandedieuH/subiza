import 'package:flutter_test/flutter_test.dart';
import 'package:subiza/subiza.dart';

import 'fixture_server.dart';

void main() {
  late FixtureServer server;

  setUp(() async {
    server = await FixtureServer.start();
    server.useStandardFixtures();
  });

  tearDown(() async {
    await server.close();
  });

  SubizaSession selfService({SubizaStorageAdapter? storage, SubizaIdentity? identity}) {
    return SubizaSession(
      SubizaSelfServiceOptions(
        apiUrl: server.baseUrl,
        workspaceId: 'ws_example',
        identity: identity,
        storage: storage,
      ),
    );
  }

  group('self-service connect', () {
    test('sends the correct init shape and parses session info', () async {
      final session = selfService();
      addTearDown(session.destroy);

      final info = await session.connect();

      expect(info, isNotNull);
      expect(info!.contactId, 'cnt_0191e9b57c007aa0800000000000001');
      expect(info.conversationId, 'conv_0191e9b57c007aa0800000000000100');
      expect(info.merged, isTrue);
      expect(info.supportOnline, isTrue);
      expect(info.lastSeq, 12);
      expect(info.branding.workspaceName, 'Fixture Co');
      expect(info.branding.brandColor, '#1D4ED8');
      expect(info.messages, hasLength(3));
      expect(info.messages[1].actorType, SubizaActorType.agent);
      expect(info.messages[1].actorName, 'Aline');
      expect(info.messages[0].deliveryStatus, SubizaDeliveryStatus.read);

      final init = server.requests.singleWhere((r) => r.path == '/api/v1/widget/init');
      expect(init.method, 'POST');
      final body = init.json! as Map<String, dynamic>;
      expect(body['workspaceId'], 'ws_example');
      expect(
        body.containsKey('anonymousToken'),
        isFalse,
        reason: 'first visit must not send an anonymousToken',
      );
    });

    test('persists anonymousToken and reuses it on the next session', () async {
      final storage = MemoryStorage();

      final first = selfService(storage: storage);
      await first.connect();
      first.destroy();

      final second = selfService(storage: storage);
      addTearDown(second.destroy);
      await second.connect();

      final inits = server.requests.where((r) => r.path == '/api/v1/widget/init').toList();
      expect(inits, hasLength(2));
      final secondBody = inits[1].json! as Map<String, dynamic>;
      expect(secondBody['anonymousToken'], 'anon_8f42ac19d3e24f10a1b2c3d4e5f60718');
    });

    test('sends identity fields when provided', () async {
      final session = selfService(
        identity: const SubizaIdentity(
          userId: 'user_42',
          userHash: 'deadbeef',
          name: 'Jean',
          email: 'jean@example.com',
        ),
      );
      addTearDown(session.destroy);
      await session.connect();

      final init = server.requests.singleWhere((r) => r.path == '/api/v1/widget/init');
      final body = init.json! as Map<String, dynamic>;
      expect(body['userId'], 'user_42');
      expect(body['userHash'], 'deadbeef');
      expect(body['name'], 'Jean');
      expect(body['email'], 'jean@example.com');
    });
  });

  group('authenticated requests', () {
    test('carries the session token as a bearer token', () async {
      final session = selfService();
      addTearDown(session.destroy);
      await session.listConversations();

      final request = server.requests.singleWhere((r) => r.path == '/api/v1/client/conversations');
      expect(request.authorization, startsWith('Bearer sw1.'));
    });

    test('unexpected 401 forces renewal and retries exactly once', () async {
      server.script('GET', '/api/v1/client/conversations', [
        (loadFixtureObject('error-401.json'), 401),
        (loadFixtureObject('conversations-list.json'), 200),
      ]);
      final session = selfService();
      addTearDown(session.destroy);

      final conversations = await session.listConversations();

      expect(conversations, isNotEmpty);
      final inits = server.requests.where((r) => r.path == '/api/v1/widget/init');
      expect(inits, hasLength(2), reason: 'the 401 must trigger exactly one token renewal');
      final fetches = server.requests.where((r) => r.path == '/api/v1/client/conversations');
      expect(fetches, hasLength(2), reason: 'the failed request must be retried exactly once');
    });

    test('repeated 401 surfaces the api error', () async {
      server.script('GET', '/api/v1/client/conversations', [
        (loadFixtureObject('error-401.json'), 401),
        (loadFixtureObject('error-401.json'), 401),
      ]);
      final session = selfService();
      addTearDown(session.destroy);

      await expectLater(
        session.listConversations(),
        throwsA(
          isA<SubizaApiError>().having((e) => e.status, 'status', 401),
        ),
      );
      // 1 init + 1 renewal + 2 attempts — no infinite retry loop.
      final fetches = server.requests.where((r) => r.path == '/api/v1/client/conversations');
      expect(fetches, hasLength(2));
    });
  });

  group('resource methods parse fixtures', () {
    test('listConversations', () async {
      final session = selfService();
      addTearDown(session.destroy);
      final conversations = await session.listConversations();

      expect(conversations, isNotEmpty);
      final first = conversations.first;
      expect(first.id, startsWith('conv_'));
      expect(first.lastEventPreview, isNotNull);
    });

    test('listMessages', () async {
      final session = selfService();
      addTearDown(session.destroy);
      final messages = await session.listMessages(
        conversationId: 'conv_0191e9b57c007aa0800000000000100',
      );

      expect(messages, hasLength(3));
      expect(messages.map((m) => m.seqNum), [10, 11, 12]);
      expect(messages[1].actorName, 'Aline');
    });

    test('sendMessage posts the correct body and parses the result', () async {
      final session = selfService();
      addTearDown(session.destroy);
      final result = await session.sendMessage(
        conversationId: 'conv_0191e9b57c007aa0800000000000100',
        bodyMarkdown: 'Thanks for your help!',
      );

      expect(result.conversationId, 'conv_0191e9b57c007aa0800000000000100');
      expect(result.message.seqNum, 13);
      expect(result.message.actorType, SubizaActorType.contact);
      expect(result.message.deliveryStatus, SubizaDeliveryStatus.sent);

      final request = server.requests.singleWhere((r) => r.path == '/api/v1/widget/messages');
      final body = request.json! as Map<String, dynamic>;
      expect(body['bodyMarkdown'], 'Thanks for your help!');
      expect(body['conversationId'], 'conv_0191e9b57c007aa0800000000000100');
      // Absent optionals must not be serialized at all.
      expect(body.containsKey('subject'), isFalse);
      expect(body.containsKey('attachmentIds'), isFalse);
    });

    test('createConversation posts without conversationId', () async {
      final session = selfService();
      addTearDown(session.destroy);
      final result = await session.createConversation(
        subject: 'Order question',
        bodyMarkdown: 'Hi there',
      );

      expect(result.message.seqNum, 13);
      final request = server.requests.singleWhere(
        (r) => r.method == 'POST' && r.path == '/api/v1/client/conversations',
      );
      final body = request.json! as Map<String, dynamic>;
      expect(body['subject'], 'Order question');
      expect(body['bodyMarkdown'], 'Hi there');
    });

    test('uploadAttachment sends a well-formed multipart body', () async {
      final session = selfService();
      addTearDown(session.destroy);
      final upload = SubizaAttachmentUpload.fromBytes(
        bytes: [1, 2, 3, 4, 5],
        filename: 'photo.jpg',
        mimeType: 'image/jpeg',
      );
      final attachment = await session.uploadAttachment(upload);

      expect(attachment.id, isNotEmpty);
      expect(attachment.mimeType, 'image/png', reason: 'the SDK parses whatever the server returns');

      final request = server.requests.singleWhere((r) => r.path == '/api/v1/widget/attachments');
      expect(request.contentType, startsWith('multipart/form-data; boundary='));
      expect(request.bodyText, contains('name="file"'));
      expect(request.bodyText, contains('filename="photo.jpg"'));
      expect(request.bodyText, contains('Content-Type: image/jpeg'));
    });

    test('registerPushDevice posts device info', () async {
      final session = selfService();
      addTearDown(session.destroy);
      final registered = await session.registerPushDevice(
        platform: 'android',
        pushToken: 'fcm-token-123',
        appVersion: '1.2.3',
      );

      expect(registered, isTrue);
      final request = server.requests.singleWhere((r) => r.path == '/api/v1/widget/mobile/devices');
      final body = request.json! as Map<String, dynamic>;
      expect(body['platform'], 'android');
      expect(body['pushToken'], 'fcm-token-123');
    });

    test('evaluateProactive parses a trigger', () async {
      final session = selfService();
      addTearDown(session.destroy);
      final trigger = await session.evaluateProactive(pageUrl: 'https://shop.example.com/cart');

      expect(trigger, isNotNull);
      final request = server.requests.singleWhere((r) => r.path == '/api/v1/widget/proactive/evaluate');
      final body = request.json! as Map<String, dynamic>;
      expect(body['pageUrl'], 'https://shop.example.com/cart');
    });

    test('submitCsat parses the rating without bearer auth', () async {
      final session = selfService();
      addTearDown(session.destroy);
      final score = await session.submitCsat(token: 'csat-token', score: 5, comment: 'Great!');

      expect(score, isA<int>());
      final request = server.requests.singleWhere((r) => r.path == '/api/v1/csat');
      expect(request.authorization, isNull, reason: 'CSAT authenticates through the link token');
      final body = request.json! as Map<String, dynamic>;
      expect(body['score'], 5);
    });
  });

  group('external token mode', () {
    test('never calls init and uses the provider token', () async {
      final providerToken = mintToken();
      var providerCalls = 0;
      final session = SubizaSession(
        SubizaExternalTokenOptions(
          apiUrl: server.baseUrl,
          tokenProvider: () {
            providerCalls += 1;
            return providerToken;
          },
        ),
      );
      addTearDown(session.destroy);

      final conversations = await session.listConversations();
      expect(conversations, isNotEmpty);
      expect(providerCalls, 1);
      expect(
        server.requests.where((r) => r.path == '/api/v1/widget/init'),
        isEmpty,
        reason: 'external-token mode must never run self-service init',
      );
      final request = server.requests.singleWhere((r) => r.path == '/api/v1/client/conversations');
      expect(request.authorization, 'Bearer $providerToken');
    });
  });
}
