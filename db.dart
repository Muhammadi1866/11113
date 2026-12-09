import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:arxeologiya_tarixshunosligi/core/theme.dart';
import 'package:arxeologiya_tarixshunosligi/ui/widgets.dart';

void main() {
  testWidgets('Mavzu va asosiy vidjetlar chiziladi', (tester) async {
    await tester.pumpWidget(MaterialApp(
      theme: buildTheme(),
      home: const Scaffold(body: Column(children: [
        SectionTitle('Sinov'),
        InfoRow('Даври', null),
        ReviewBadge(),
      ])),
    ));
    expect(find.text('Sinov'), findsOneWidget);
    expect(find.text('Маълумот киритилмаган'), findsOneWidget);
    expect(find.text('Текшириш талаб этилади'), findsOneWidget);
  });
}
