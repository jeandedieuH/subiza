import 'package:flutter_test/flutter_test.dart';
import 'package:subiza/src/token.dart';

import 'fixture_server.dart';

void main() {
  group('decodeSubizaToken', () {
    test('decodes a well-formed sw1 token', () {
      final token = mintToken(
        workspaceId: 'ws_test',
        contactId: 'cnt_123',
        expiresInSeconds: 7200,
        anonymousToken: 'anon_abc',
      );
      final claims = decodeSubizaToken(token);
      expect(claims, isNotNull);
      expect(claims!.workspaceId, 'ws_test');
      expect(claims.contactId, 'cnt_123');
      expect(claims.anonymousToken, 'anon_abc');
      final expectedExp = DateTime.now().millisecondsSinceEpoch ~/ 1000 + 7200;
      expect((claims.exp - expectedExp).abs(), lessThan(2));
    });

    test('decodes the fixture token shape', () {
      // The canonical fixture token as shipped in init-response-*.json.
      const token =
          'sw1.eyJ3b3Jrc3BhY2VJZCI6IndzX2V4YW1wbGUiLCJjb250YWN0SWQiOiIwMTkxZTliNS03YzAwLTdhYTAtODAwMC0wMDAwMDAwMDAwMDEiLCJleHAiOjE3OTk5OTk5OTl9.examplehmac';
      final claims = decodeSubizaToken(token);
      expect(claims, isNotNull);
      expect(claims!.workspaceId, 'ws_example');
      expect(claims.exp, 1799999999);
    });

    test('rejects malformed tokens without throwing', () {
      expect(decodeSubizaToken(''), isNull);
      expect(decodeSubizaToken('not-a-token'), isNull);
      expect(decodeSubizaToken('sw1.onlyone'), isNull);
      expect(decodeSubizaToken('sw2.abc.def'), isNull);
      expect(decodeSubizaToken('sw1..sig'), isNull);
      expect(decodeSubizaToken('sw1.!!!invalid!!!.sig'), isNull);
      // Valid base64 but not the claims shape.
      expect(decodeSubizaToken('sw1.e30.sig'), isNull); // {}
    });
  });
}
