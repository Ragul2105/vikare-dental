import 'dart:convert';
import 'dart:typed_data';

import 'package:dental_clinic/features/visits/domain/consent_text.dart';
import 'package:dental_clinic/features/visits/domain/visit_models.dart';
import 'package:dental_clinic/features/visits/presentation/widgets/dental_findings_table.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('DentalFindingsController', () {
    test('starts with six blank rows per arch, like the case sheet', () {
      final controller = DentalFindingsController();
      expect(controller.upper, hasLength(6));
      expect(controller.lower, hasLength(6));
      expect(controller.toFindings(), isEmpty);
      controller.dispose();
    });

    test('keeps existing findings and skips blank rows', () {
      final controller = DentalFindingsController(
        initial: const [
          DentalFinding(arch: 'U', tooth: '16', finding: 'Caries'),
          DentalFinding(arch: 'L', tooth: '36', finding: 'Missing'),
        ],
      );
      controller.lower[2].finding.text = '  Mobility  ';

      final findings = controller.toFindings();
      expect(findings.map((item) => item.toJson()).toList(), [
        {'arch': 'U', 'tooth': '16', 'finding': 'Caries'},
        {'arch': 'L', 'tooth': '36', 'finding': 'Missing'},
        {'arch': 'L', 'tooth': null, 'finding': 'Mobility'},
      ]);
      controller.dispose();
    });

    test('flags a tooth number without a finding', () {
      final controller = DentalFindingsController();
      expect(controller.validate(), isNull);
      controller.upper[0].tooth.text = '21';
      expect(controller.validate(), contains('Upper tooth 21'));
      controller.dispose();
    });
  });

  test('create payload carries the consent with base64 signatures', () {
    final png = Uint8List.fromList([137, 80, 78, 71]);
    final payload = VisitCreatePayload(
      patientId: 'patient-1',
      visitDate: DateTime(2026, 12, 7),
      dentalFindings: const [
        DentalFinding(arch: 'U', tooth: '11', finding: 'Fracture'),
      ],
      consent: VisitConsentPayload(
        language: 'ta',
        doctorName: 'Vishnuprashad',
        procedures: 'Scaling',
        signerName: 'Ravi',
        signerRelationship: 'Father',
        patientSignaturePng: png,
        dentistName: 'Vishnuprashad',
        dentistSignaturePng: png,
      ),
    ).toJson();

    final consent = payload['consent'] as Map<String, dynamic>;
    expect(consent['language'], 'ta');
    expect(base64Decode(consent['patient_signature'] as String), png);
    expect(payload['dental_findings'], [
      {'arch': 'U', 'tooth': '11', 'finding': 'Fracture'},
    ]);
  });

  test('consent text exists in English and Tamil with the same sections', () {
    expect(ConsentText.of('en').languageCode, 'en');
    expect(ConsentText.of('ta').languageCode, 'ta');
    expect(
      ConsentText.tamil.paragraphs.length,
      ConsentText.english.paragraphs.length,
    );
    expect(ConsentText.tamil.intro, contains('{doctor}'));
  });
}
