import 'dart:convert';
import 'dart:typed_data';

import '../../../core/config/app_config.dart';

class VisitPhoto {
  const VisitPhoto({
    required this.id,
    required this.photoUrl,
    this.caption,
    required this.uploadedBy,
    required this.uploadedAt,
  });

  final String id;
  final String photoUrl;
  final String? caption;
  final String uploadedBy;
  final DateTime uploadedAt;

  factory VisitPhoto.fromJson(Map<String, dynamic> json) => VisitPhoto(
    id: json['id'] as String,
    photoUrl: AppConfig.resolveUrl(json['photo_url'] as String),
    caption: json['caption'] as String?,
    uploadedBy: json['uploaded_by'] as String,
    uploadedAt: DateTime.parse(json['uploaded_at'] as String),
  );
}

class VisitTreatment {
  const VisitTreatment({
    required this.id,
    required this.treatmentId,
    required this.treatmentName,
    this.notes,
  });

  final String id;
  final String treatmentId;
  final String treatmentName;
  final String? notes;

  factory VisitTreatment.fromJson(Map<String, dynamic> json) => VisitTreatment(
    id: json['id'] as String,
    treatmentId: json['treatment_id'] as String,
    treatmentName: json['treatment_name'] as String? ?? '',
    notes: json['notes'] as String?,
  );
}

class VisitMedication {
  const VisitMedication({
    required this.id,
    required this.medicationId,
    required this.medicationName,
    required this.dosage,
    required this.quantity,
  });

  final String id;
  final String medicationId;
  final String medicationName;
  final String dosage;
  final int quantity;

  factory VisitMedication.fromJson(Map<String, dynamic> json) =>
      VisitMedication(
        id: json['id'] as String,
        medicationId: json['medication_id'] as String,
        medicationName: json['medication_name'] as String? ?? '',
        dosage: json['dosage'] as String? ?? '',
        quantity: json['quantity'] as int? ?? 1,
      );
}

/// One row of the U / L table: a tooth and what was found on it.
class DentalFinding {
  const DentalFinding({required this.arch, this.tooth, required this.finding});

  /// 'U' (upper) or 'L' (lower).
  final String arch;
  final String? tooth;
  final String finding;

  factory DentalFinding.fromJson(Map<String, dynamic> json) => DentalFinding(
    arch: json['arch'] as String? ?? 'U',
    tooth: json['tooth'] as String?,
    finding: json['finding'] as String? ?? '',
  );

  Map<String, dynamic> toJson() => {
    'arch': arch,
    'tooth': (tooth ?? '').trim().isEmpty ? null : tooth!.trim(),
    'finding': finding.trim(),
  };
}

/// The signed consent form saved with a visit.
class VisitConsent {
  const VisitConsent({
    required this.id,
    required this.language,
    required this.doctorName,
    required this.procedures,
    required this.signerName,
    this.signerRelationship,
    this.patientSignatureUrl,
    required this.dentistName,
    this.dentistSignatureUrl,
    this.dentistNotes,
    required this.signedAt,
  });

  final String id;

  /// 'en' or 'ta'.
  final String language;
  final String doctorName;
  final String procedures;
  final String signerName;
  final String? signerRelationship;
  final String? patientSignatureUrl;
  final String dentistName;
  final String? dentistSignatureUrl;
  final String? dentistNotes;
  final DateTime signedAt;

  factory VisitConsent.fromJson(Map<String, dynamic> json) {
    String? url(String key) {
      final value = json[key] as String?;
      return value == null ? null : AppConfig.resolveUrl(value);
    }

    return VisitConsent(
      id: json['id'] as String,
      language: json['language'] as String? ?? 'en',
      doctorName: json['doctor_name'] as String? ?? '',
      procedures: json['procedures'] as String? ?? '',
      signerName: json['signer_name'] as String? ?? '',
      signerRelationship: json['signer_relationship'] as String?,
      patientSignatureUrl: url('patient_signature_url'),
      dentistName: json['dentist_name'] as String? ?? '',
      dentistSignatureUrl: url('dentist_signature_url'),
      dentistNotes: json['dentist_notes'] as String?,
      signedAt: DateTime.parse(json['signed_at'] as String).toLocal(),
    );
  }
}

/// Consent captured on the tablet, sent once when the visit is created.
class VisitConsentPayload {
  const VisitConsentPayload({
    required this.language,
    required this.doctorName,
    required this.procedures,
    required this.signerName,
    this.signerRelationship,
    required this.patientSignaturePng,
    required this.dentistName,
    required this.dentistSignaturePng,
    this.dentistNotes,
  });

  final String language;
  final String doctorName;
  final String procedures;
  final String signerName;
  final String? signerRelationship;
  final Uint8List patientSignaturePng;
  final String dentistName;
  final Uint8List dentistSignaturePng;
  final String? dentistNotes;

  Map<String, dynamic> toJson() => {
    'language': language,
    'doctor_name': doctorName,
    'procedures': procedures,
    'signer_name': signerName,
    'signer_relationship': signerRelationship,
    'patient_signature': base64Encode(patientSignaturePng),
    'dentist_name': dentistName,
    'dentist_signature': base64Encode(dentistSignaturePng),
    'dentist_notes': dentistNotes,
  };
}

class Visit {
  const Visit({
    required this.id,
    required this.patientId,
    this.appointmentId,
    required this.visitDate,
    this.notes,
    this.diagnosis,
    required this.photos,
    required this.treatments,
    required this.medications,
    this.followUpRequired = false,
    this.followUpDate,
    this.followUpNotes,
    this.dentalFindings = const <DentalFinding>[],
    this.consent,
  });

  final String id;
  final String patientId;
  final String? appointmentId;
  final DateTime visitDate;
  final String? notes;
  final String? diagnosis;
  final List<VisitPhoto> photos;
  final List<VisitTreatment> treatments;
  final List<VisitMedication> medications;
  final bool followUpRequired;
  final DateTime? followUpDate;
  final String? followUpNotes;
  final List<DentalFinding> dentalFindings;
  final VisitConsent? consent;

  factory Visit.fromJson(Map<String, dynamic> json) => Visit(
    id: json['id'] as String,
    patientId: json['patient_id'] as String,
    appointmentId: json['appointment_id'] as String?,
    visitDate: DateTime.parse(json['visit_date'] as String),
    notes: json['notes'] as String?,
    diagnosis: json['diagnosis'] as String?,
    photos: (json['photos'] as List<dynamic>? ?? const <dynamic>[])
        .map((item) => VisitPhoto.fromJson(item as Map<String, dynamic>))
        .toList(growable: false),
    treatments: (json['treatments'] as List<dynamic>? ?? const <dynamic>[])
        .map((item) => VisitTreatment.fromJson(item as Map<String, dynamic>))
        .toList(growable: false),
    medications: (json['medications'] as List<dynamic>? ?? const <dynamic>[])
        .map((item) => VisitMedication.fromJson(item as Map<String, dynamic>))
        .toList(growable: false),
    followUpRequired: json['follow_up_required'] as bool? ?? false,
    followUpDate: json['follow_up_date'] == null
        ? null
        : DateTime.parse(json['follow_up_date'] as String),
    followUpNotes: json['follow_up_notes'] as String?,
    dentalFindings:
        (json['dental_findings'] as List<dynamic>? ?? const <dynamic>[])
            .map((item) => DentalFinding.fromJson(item as Map<String, dynamic>))
            .toList(growable: false),
    consent: json['consent'] == null
        ? null
        : VisitConsent.fromJson(json['consent'] as Map<String, dynamic>),
  );
}

class VisitMedicationItemPayload {
  const VisitMedicationItemPayload({
    required this.medicationId,
    required this.dosage,
    required this.quantity,
  });

  final String medicationId;
  final String dosage;
  final int quantity;

  Map<String, dynamic> toJson() => {
    'medication_id': medicationId,
    'dosage': dosage,
    'quantity': quantity,
  };
}

class VisitCreatePayload {
  const VisitCreatePayload({
    required this.patientId,
    required this.visitDate,
    this.notes,
    this.diagnosis,
    this.appointmentId,
    this.treatmentIds = const <String>[],
    this.medicationItems = const <VisitMedicationItemPayload>[],
    this.followUpRequired = false,
    this.followUpDate,
    this.followUpNotes,
    this.dentalFindings = const <DentalFinding>[],
    required this.consent,
  });

  final String patientId;
  final DateTime visitDate;
  final String? notes;
  final String? diagnosis;
  final String? appointmentId;
  final List<String> treatmentIds;
  final List<VisitMedicationItemPayload> medicationItems;
  final bool followUpRequired;
  final DateTime? followUpDate;
  final String? followUpNotes;
  final List<DentalFinding> dentalFindings;
  final VisitConsentPayload consent;

  Map<String, dynamic> toJson() => {
    'patient_id': patientId,
    'appointment_id': appointmentId,
    'visit_date':
        '${visitDate.year.toString().padLeft(4, '0')}-${visitDate.month.toString().padLeft(2, '0')}-${visitDate.day.toString().padLeft(2, '0')}',
    'notes': notes,
    'diagnosis': diagnosis,
    'treatment_ids': treatmentIds,
    'medication_items': medicationItems.map((item) => item.toJson()).toList(),
    'follow_up_required': followUpRequired,
    'follow_up_date': followUpDate?.toIso8601String().split('T').first,
    'follow_up_notes': followUpNotes,
    'dental_findings': dentalFindings.map((item) => item.toJson()).toList(),
    'consent': consent.toJson(),
  };
}

class VisitUpdatePayload {
  const VisitUpdatePayload({
    this.notes,
    this.diagnosis,
    this.treatmentIds,
    this.medicationItems,
    this.followUpRequired,
    this.followUpDate,
    this.followUpNotes,
    this.dentalFindings,
  });

  final String? notes;
  final String? diagnosis;
  final List<String>? treatmentIds;
  final List<VisitMedicationItemPayload>? medicationItems;
  final bool? followUpRequired;
  final DateTime? followUpDate;
  final String? followUpNotes;
  final List<DentalFinding>? dentalFindings;

  Map<String, dynamic> toJson() => {
    if (notes != null) 'notes': notes,
    if (diagnosis != null) 'diagnosis': diagnosis,
    if (treatmentIds != null) 'treatment_ids': treatmentIds,
    if (medicationItems != null)
      'medication_items': medicationItems!
          .map((item) => item.toJson())
          .toList(),
    if (followUpRequired != null) 'follow_up_required': followUpRequired,
    if (followUpDate != null)
      'follow_up_date': followUpDate!.toIso8601String().split('T').first,
    if (followUpNotes != null) 'follow_up_notes': followUpNotes,
    if (dentalFindings != null)
      'dental_findings': dentalFindings!.map((item) => item.toJson()).toList(),
  };
}
