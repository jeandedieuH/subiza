import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:subiza/subiza.dart';

import 'fixture_server.dart';

/// End-to-end widget smoke test: the real sheet, the real headless core, and
/// a real localhost server — no mocks anywhere in the stack. `tester.runAsync`
/// is required because the transport performs genuine socket I/O, which the
/// default fake-async test zone would freeze.
void main() {
  // TestWidgetsFlutterBinding installs a mock HttpOverrides that fails every
  // request with 400. These tests deliberately exercise the real networking
  // stack against a localhost fixture server, so the real client behavior is
  // restored for this suite (each test file runs in its own isolate — no
  // leakage into other suites).
  TestWidgetsFlutterBinding.ensureInitialized();
  HttpOverrides.global = null;

  late FixtureServer server;

  setUp(() async {
    server = await FixtureServer.start();
    server.useStandardFixtures();
  });

  tearDown(() async {
    await server.close();
  });

  /// Pumps frames while real time passes, until [predicate] finds a match or
  /// the deadline hits — the runAsync equivalent of pumpAndSettle.
  Future<void> pumpUntil(
    WidgetTester tester,
    bool Function() predicate, {
    Duration timeout = const Duration(seconds: 5),
    String? description,
  }) async {
    final deadline = DateTime.now().add(timeout);
    while (!predicate()) {
      if (DateTime.now().isAfter(deadline)) {
        fail('timed out waiting for ${description ?? 'widget condition'}');
      }
      await Future<void>.delayed(const Duration(milliseconds: 25));
      await tester.pump();
    }
    await tester.pump();
  }

  Widget wrap(Widget child) {
    return WidgetsApp(
      color: const Color(0xFFFFFFFF),
      pageRouteBuilder: <T>(settings, builder) => PageRouteBuilder<T>(
        settings: settings,
        pageBuilder: (context, animation, secondaryAnimation) => builder(context),
      ),
      home: MediaQuery(
        data: const MediaQueryData(size: Size(400, 800)),
        child: child,
      ),
    );
  }

  testWidgets('sheet renders seeded messages and sends end-to-end', (tester) async {
    await tester.runAsync(() async {
      final session = SubizaSession(
        SubizaSelfServiceOptions(apiUrl: server.baseUrl, workspaceId: 'ws_example'),
      );
      addTearDown(session.destroy);

      await tester.pumpWidget(
        wrap(SubizaChatSheet(session: session, onClose: () {})),
      );

      // Init seeds the conversation; the sheet must render all three messages.
      await pumpUntil(
        tester,
        () => find.text('Hi, I need help with my order').evaluate().isNotEmpty,
        description: 'seeded messages rendering',
      );
      expect(find.text("Hello! Happy to help. What's the order number?"), findsOneWidget);
      expect(find.text('Aline'), findsOneWidget, reason: 'agent names render on their bubbles');
      expect(find.text("It's #4417"), findsOneWidget);
      // The fixture's newest contact message is delivered, not read: plain ✓✓.
      expect(find.text('✓✓'), findsWidgets);
      expect(find.text('Online'), findsOneWidget);

      // Type a draft — outbound typing must hit the socket.
      final socket = await server.awaitSocket();
      await tester.enterText(find.byType(EditableText), 'one more thing');
      await pumpUntil(
        tester,
        () => socket.receivedJson.any(
          (f) => (f as Map)['type'] == 'presence.typing' && f['isTyping'] == true,
        ),
        description: 'outbound typing frame',
      );

      // Send: the optimistic echo appears, then the server-confirmed message.
      await tester.tap(find.text('Send'));
      await tester.pump();
      expect(find.text('…'), findsWidgets, reason: 'pending echo renders the pending indicator');

      await pumpUntil(
        tester,
        () => find.text('Thanks for your help!').evaluate().isNotEmpty,
        description: 'server-confirmed message replacing the echo',
      );
      // Exactly one bubble carries the body — the echo was replaced, not duplicated.
      expect(find.text('Thanks for your help!'), findsOneWidget);
      expect(find.text('…'), findsNothing, reason: 'no pending indicators remain');

      // The composer cleared after a successful send.
      final editable = tester.widget<EditableText>(find.byType(EditableText));
      expect(editable.controller.text, isEmpty);
    });
  });

  testWidgets('close affordance and brand color plumbing', (tester) async {
    await tester.runAsync(() async {
      final session = SubizaSession(
        SubizaSelfServiceOptions(apiUrl: server.baseUrl, workspaceId: 'ws_example'),
      );
      addTearDown(session.destroy);

      var closed = false;
      await tester.pumpWidget(
        wrap(
          SubizaChatSheet(
            session: session,
            brandColor: const Color(0xFF111111),
            onClose: () => closed = true,
          ),
        ),
      );
      await pumpUntil(
        tester,
        () => find.text('Hi, I need help with my order').evaluate().isNotEmpty,
        description: 'sheet ready',
      );

      await tester.tap(find.text('×'));
      expect(closed, isTrue);
    });
  });
}
