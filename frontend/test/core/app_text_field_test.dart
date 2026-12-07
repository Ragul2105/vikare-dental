import 'package:dental_clinic/core/widgets/app_text_field.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

Future<TextEditingController> _pump(
  WidgetTester tester, {
  TextInputType? keyboardType,
  List<TextInputFormatter>? inputFormatters,
}) async {
  final controller = TextEditingController();
  addTearDown(controller.dispose);
  await tester.pumpWidget(
    MaterialApp(
      home: Scaffold(
        body: AppTextField(
          controller: controller,
          keyboardType: keyboardType,
          inputFormatters: inputFormatters,
        ),
      ),
    ),
  );
  return controller;
}

void main() {
  testWidgets('number fields drop letters, spaces and symbols', (tester) async {
    final controller = await _pump(tester, keyboardType: TextInputType.number);
    await tester.enterText(find.byType(TextField), 'ab12 c3-4');
    expect(controller.text, '1234');
  });

  testWidgets('phone fields keep digits and a plus sign only', (tester) async {
    final controller = await _pump(tester, keyboardType: TextInputType.phone);
    await tester.enterText(find.byType(TextField), '+91 98a76-54321');
    expect(controller.text, '+919876 54321'.replaceAll(' ', ''));
  });

  testWidgets('phone fields stop at 16 characters', (tester) async {
    final controller = await _pump(tester, keyboardType: TextInputType.phone);
    await tester.enterText(find.byType(TextField), '+9198765432101234567890');
    expect(controller.text.length, 16);
  });

  testWidgets('extra formatters apply after the keyboard filter', (
    tester,
  ) async {
    final controller = await _pump(
      tester,
      keyboardType: TextInputType.number,
      inputFormatters: [LengthLimitingTextInputFormatter(4)],
    );
    await tester.enterText(find.byType(TextField), '12a34567');
    expect(controller.text, '1234');
  });

  testWidgets('text fields are left alone', (tester) async {
    final controller = await _pump(tester);
    await tester.enterText(find.byType(TextField), 'Asha R. 2nd');
    expect(controller.text, 'Asha R. 2nd');
  });
}
