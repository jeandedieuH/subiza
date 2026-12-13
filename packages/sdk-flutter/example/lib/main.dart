import 'package:flutter/widgets.dart';
import 'package:subiza/subiza.dart';

void main() {
  final session = SubizaSession(
    const SubizaSelfServiceOptions(
      apiUrl: 'https://api.subiza.xyz',
      workspaceId: 'ws_your_workspace',
    ),
  );

  runApp(
    Directionality(
      textDirection: TextDirection.ltr,
      child: SubizaChatSheet(session: session),
    ),
  );
}
