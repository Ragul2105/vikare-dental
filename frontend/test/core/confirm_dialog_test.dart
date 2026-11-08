import 'package:dental_clinic/core/widgets/confirm_dialog.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets('long confirm labels do not overflow the dialog', (tester) async {
    // Tablet-sized window, the app's target device.
    tester.view.physicalSize = const Size(1600, 1000);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    late Future<bool> result;
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) => Scaffold(
            body: TextButton(
              onPressed: () => result = ConfirmDialog.show(
                context,
                title: 'Cancel appointment',
                message: 'Cancel this appointment for App Test Patient?',
                confirmLabel: 'Cancel appointment',
              ),
              child: const Text('open'),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();

    // A RenderFlex overflow is reported as a FlutterError, which fails the test.
    expect(tester.takeException(), isNull);

    await tester.tap(find.widgetWithText(FilledButton, 'Cancel appointment'));
    await tester.pumpAndSettle();
    expect(await result, isTrue);
  });

  testWidgets('the cancel button dismisses with false', (tester) async {
    late Future<bool> result;
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) => Scaffold(
            body: TextButton(
              onPressed: () => result = ConfirmDialog.show(
                context,
                title: 'Delete',
                message: 'Sure?',
              ),
              child: const Text('open'),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Cancel'));
    await tester.pumpAndSettle();
    expect(await result, isFalse);
  });
}
