import 'package:flutter/material.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../../core/utils/date_formatter.dart';
import '../../../../core/widgets/app_button.dart';
import '../../../../core/widgets/app_card.dart';
import '../../../../core/widgets/app_text_field.dart';
import '../../../../core/widgets/signature_pad.dart';
import '../../../../core/widgets/snack_service.dart';
import '../../domain/consent_text.dart';
import '../../domain/visit_models.dart';

/// Opens the consent form full screen. Returns the signed consent, or null if
/// the form was closed without confirming.
Future<VisitConsentPayload?> showConsentForm(
  BuildContext context, {
  required String patientName,
  required String doctorName,
  required String procedures,
  String initialLanguage = 'en',
}) {
  return Navigator.of(context).push<VisitConsentPayload>(
    MaterialPageRoute(
      fullscreenDialog: true,
      builder: (_) => ConsentFormScreen(
        patientName: patientName,
        doctorName: doctorName,
        procedures: procedures,
        initialLanguage: initialLanguage,
      ),
    ),
  );
}

class ConsentFormScreen extends StatefulWidget {
  const ConsentFormScreen({
    super.key,
    required this.patientName,
    required this.doctorName,
    required this.procedures,
    this.initialLanguage = 'en',
  });

  final String patientName;
  final String doctorName;
  final String procedures;
  final String initialLanguage;

  @override
  State<ConsentFormScreen> createState() => _ConsentFormScreenState();
}

class _ConsentFormScreenState extends State<ConsentFormScreen> {
  late String _language = widget.initialLanguage;
  late final _doctorController = TextEditingController(text: widget.doctorName);
  late final _proceduresController = TextEditingController(
    text: widget.procedures,
  );
  late final _signerNameController = TextEditingController(
    text: widget.patientName,
  );
  final _relationshipController = TextEditingController();
  late final _dentistNameController = TextEditingController(
    text: widget.doctorName,
  );
  final _dentistNotesController = TextEditingController();
  final _patientSignature = SignatureController();
  final _dentistSignature = SignatureController();
  bool _signedBySelf = true;
  bool _saving = false;

  ConsentText get _text => ConsentText.of(_language);

  @override
  void initState() {
    super.initState();
    for (final listenable in <Listenable>[
      _doctorController,
      _proceduresController,
      _signerNameController,
      _relationshipController,
      _dentistNameController,
      _patientSignature,
      _dentistSignature,
    ]) {
      listenable.addListener(_refresh);
    }
  }

  void _refresh() {
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    _doctorController.dispose();
    _proceduresController.dispose();
    _signerNameController.dispose();
    _relationshipController.dispose();
    _dentistNameController.dispose();
    _dentistNotesController.dispose();
    _patientSignature.dispose();
    _dentistSignature.dispose();
    super.dispose();
  }

  /// What is still missing before the form can be confirmed.
  List<String> get _missing => [
    if (_doctorController.text.trim().isEmpty) 'doctor name',
    if (_proceduresController.text.trim().isEmpty) 'procedure(s)',
    if (_signerNameController.text.trim().isEmpty) 'signer name',
    if (!_signedBySelf && _relationshipController.text.trim().isEmpty)
      'relationship',
    if (!_patientSignature.hasSignature) 'patient signature',
    if (_dentistNameController.text.trim().isEmpty) "dentist's name",
    if (!_dentistSignature.hasSignature) 'dentist signature',
  ];

  Future<void> _confirm() async {
    if (_missing.isNotEmpty) {
      SnackService.showWarning(context, 'Still needed: ${_missing.join(', ')}');
      return;
    }
    setState(() => _saving = true);
    final patientPng = await _patientSignature.toPng();
    final dentistPng = await _dentistSignature.toPng();
    if (!mounted) return;
    setState(() => _saving = false);
    if (patientPng == null || dentistPng == null) {
      SnackService.showError(context, 'Could not capture the signatures.');
      return;
    }
    final notes = _dentistNotesController.text.trim();
    Navigator.of(context).pop(
      VisitConsentPayload(
        language: _language,
        doctorName: _doctorController.text.trim(),
        procedures: _proceduresController.text.trim(),
        signerName: _signerNameController.text.trim(),
        signerRelationship: _signedBySelf
            ? null
            : _relationshipController.text.trim(),
        patientSignaturePng: patientPng,
        dentistName: _dentistNameController.text.trim(),
        dentistSignaturePng: dentistPng,
        dentistNotes: notes.isEmpty ? null : notes,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final text = _text;
    final theme = Theme.of(context);
    // The form already prints "Dr." / "டாக்டர்" before the name.
    final doctorName = _doctorController.text.trim().replaceFirst(
      RegExp(r'^dr\.?\s*', caseSensitive: false),
      '',
    );
    final doctor = doctorName.isEmpty ? '..........' : doctorName;
    final today = DateFormatter.shortDate(DateTime.now());

    return Scaffold(
      appBar: AppBar(
        title: const Text('Patient Consent'),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: AppSpacing.md),
            child: SegmentedButton<String>(
              segments: [
                for (final option in [ConsentText.english, ConsentText.tamil])
                  ButtonSegment(
                    value: option.languageCode,
                    label: Text(option.languageLabel),
                  ),
              ],
              selected: {_language},
              showSelectedIcon: false,
              onSelectionChanged: (value) =>
                  setState(() => _language = value.first),
            ),
          ),
        ],
      ),
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 920),
            child: ListView(
              padding: const EdgeInsets.all(AppSpacing.lg),
              children: [
                AppCard(
                  padding: const EdgeInsets.all(AppSpacing.lg),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text(
                        ConsentText.clinicName,
                        textAlign: TextAlign.center,
                        style: theme.textTheme.headlineSmall?.copyWith(
                          fontWeight: FontWeight.w800,
                          letterSpacing: 1.2,
                        ),
                      ),
                      const SizedBox(height: AppSpacing.xs),
                      Text(
                        ConsentText.clinicAddress,
                        textAlign: TextAlign.center,
                        style: theme.textTheme.bodySmall,
                      ),
                      const SizedBox(height: AppSpacing.md),
                      Center(
                        child: Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: AppSpacing.md,
                            vertical: AppSpacing.xs,
                          ),
                          decoration: BoxDecoration(
                            color: AppColors.textPrimary,
                            borderRadius: BorderRadius.circular(
                              AppSpacing.radiusMd,
                            ),
                          ),
                          child: Text(
                            text.title,
                            style: theme.textTheme.titleLarge?.copyWith(
                              color: Colors.white,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                      ),
                      if (text.subtitle != null) ...[
                        const SizedBox(height: AppSpacing.sm),
                        Text(
                          text.subtitle!,
                          textAlign: TextAlign.center,
                          style: theme.textTheme.titleMedium?.copyWith(
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ],
                      const SizedBox(height: AppSpacing.lg),
                      AppTextField(
                        controller: _doctorController,
                        label: '${text.doctorLabel} (treating doctor)',
                        isRequired: true,
                      ),
                      const SizedBox(height: AppSpacing.md),
                      _ConsentParagraph(text.intro, doctor: doctor),
                      const SizedBox(height: AppSpacing.sm),
                      AppTextField(
                        controller: _proceduresController,
                        label: text.proceduresLabel,
                        isRequired: true,
                        maxLines: 4,
                        minLines: 2,
                      ),
                      const SizedBox(height: AppSpacing.md),
                      for (final paragraph in text.paragraphs) ...[
                        _ConsentParagraph(paragraph, doctor: doctor),
                        const SizedBox(height: AppSpacing.md),
                      ],
                    ],
                  ),
                ),
                const SizedBox(height: AppSpacing.md),
                AppCard(
                  padding: const EdgeInsets.all(AppSpacing.lg),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              text.signerHeading,
                              style: theme.textTheme.titleMedium?.copyWith(
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                          SegmentedButton<bool>(
                            segments: [
                              ButtonSegment(
                                value: true,
                                label: Text(text.signedBySelfLabel),
                              ),
                              ButtonSegment(
                                value: false,
                                label: Text(text.signedByOtherLabel),
                              ),
                            ],
                            selected: {_signedBySelf},
                            showSelectedIcon: false,
                            onSelectionChanged: (value) => setState(() {
                              _signedBySelf = value.first;
                              if (_signedBySelf) {
                                _signerNameController.text = widget.patientName;
                                _relationshipController.clear();
                              } else if (_signerNameController.text ==
                                  widget.patientName) {
                                _signerNameController.clear();
                              }
                            }),
                          ),
                        ],
                      ),
                      const SizedBox(height: AppSpacing.md),
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(
                            flex: 3,
                            child: AppTextField(
                              controller: _signerNameController,
                              label: text.signerNameLabel,
                              isRequired: true,
                            ),
                          ),
                          if (!_signedBySelf) ...[
                            const SizedBox(width: AppSpacing.md),
                            Expanded(
                              flex: 2,
                              child: AppTextField(
                                controller: _relationshipController,
                                label: text.relationshipLabel,
                                isRequired: true,
                              ),
                            ),
                          ],
                          const SizedBox(width: AppSpacing.md),
                          SizedBox(
                            width: 150,
                            child: InputDecorator(
                              decoration: InputDecoration(
                                labelText: text.dateLabel,
                              ),
                              child: Text(today),
                            ),
                          ),
                        ],
                      ),
                      if (!_signedBySelf) ...[
                        const SizedBox(height: AppSpacing.xs),
                        Text(
                          text.relationshipNote,
                          style: theme.textTheme.bodySmall,
                        ),
                      ],
                      const SizedBox(height: AppSpacing.md),
                      _RequiredLabel(text.signatureLabel),
                      const SizedBox(height: AppSpacing.xs),
                      SignaturePad(
                        controller: _patientSignature,
                        placeholder: text.signatureLabel,
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: AppSpacing.md),
                AppCard(
                  padding: const EdgeInsets.all(AppSpacing.lg),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text(
                        text.dentistHeading,
                        textAlign: TextAlign.center,
                        style: theme.textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.w700,
                          decoration: TextDecoration.underline,
                        ),
                      ),
                      const SizedBox(height: AppSpacing.sm),
                      _ConsentParagraph(text.dentistBody, doctor: doctor),
                      const SizedBox(height: AppSpacing.md),
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(
                            child: AppTextField(
                              controller: _dentistNameController,
                              label: text.dentistNameLabel,
                              isRequired: true,
                            ),
                          ),
                          const SizedBox(width: AppSpacing.md),
                          SizedBox(
                            width: 150,
                            child: InputDecorator(
                              decoration: InputDecoration(
                                labelText: text.dateLabel,
                              ),
                              child: Text(today),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: AppSpacing.md),
                      AppTextField(
                        controller: _dentistNotesController,
                        label: '${text.dentistNotesLabel} (optional)',
                      ),
                      const SizedBox(height: AppSpacing.md),
                      _RequiredLabel(text.signatureLabel),
                      const SizedBox(height: AppSpacing.xs),
                      SignaturePad(
                        controller: _dentistSignature,
                        placeholder: text.signatureLabel,
                      ),
                      const SizedBox(height: AppSpacing.md),
                      Text(
                        text.footer,
                        textAlign: TextAlign.center,
                        style: theme.textTheme.bodySmall?.copyWith(
                          fontStyle: FontStyle.italic,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: AppSpacing.lg),
                if (_missing.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(bottom: AppSpacing.sm),
                    child: Text(
                      '* Required. Still needed: ${_missing.join(', ')}',
                      textAlign: TextAlign.center,
                      style: theme.textTheme.bodyMedium?.copyWith(
                        color: AppColors.error,
                      ),
                    ),
                  ),
                AppButton(
                  label: 'Confirm Consent',
                  icon: Icons.verified_outlined,
                  isLoading: _saving,
                  onPressed: _missing.isEmpty && !_saving ? _confirm : null,
                ),
                const SizedBox(height: AppSpacing.xl),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// A paragraph of consent text: `{doctor}` is filled in and `**...**` is bold.
/// A section label with a red star, for required parts such as signatures.
class _RequiredLabel extends StatelessWidget {
  const _RequiredLabel(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => Text.rich(
    TextSpan(
      text: text,
      children: const [
        TextSpan(
          text: ' *',
          style: TextStyle(color: AppColors.error),
        ),
      ],
    ),
    style: Theme.of(context).textTheme.labelLarge,
  );
}

class _ConsentParagraph extends StatelessWidget {
  const _ConsentParagraph(this.source, {required this.doctor});

  final String source;
  final String doctor;

  @override
  Widget build(BuildContext context) {
    final base = Theme.of(
      context,
    ).textTheme.bodyLarge?.copyWith(height: 1.55, color: AppColors.textPrimary);
    final parts = source.replaceAll('{doctor}', doctor).split('**');
    return Text.rich(
      TextSpan(
        style: base,
        children: [
          for (var i = 0; i < parts.length; i++)
            TextSpan(
              text: parts[i],
              style: i.isOdd
                  ? const TextStyle(fontWeight: FontWeight.w800)
                  : null,
            ),
        ],
      ),
      textAlign: TextAlign.justify,
    );
  }
}
