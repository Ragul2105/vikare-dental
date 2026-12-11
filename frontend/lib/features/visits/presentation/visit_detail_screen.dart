import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/api/api_response.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/utils/date_formatter.dart';
import '../../../core/widgets/app_badge.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/app_error_view.dart';
import '../../../core/widgets/app_loading.dart';
import '../../../core/widgets/app_scaffold.dart';
import '../../../core/widgets/confirm_dialog.dart';
import '../../../core/widgets/snack_service.dart';
import '../data/visit_repository.dart';
import '../domain/consent_text.dart';
import '../domain/visit_models.dart';
import 'visit_form_screen.dart' show visitDetailProvider;
import 'widgets/dental_findings_table.dart';
import 'widgets/patient_visit_header.dart';
import '../../patients/presentation/patient_detail_screen.dart';

class VisitDetailScreen extends ConsumerWidget {
  const VisitDetailScreen({
    super.key,
    required this.patientId,
    required this.visitId,
  });

  final String patientId;
  final String visitId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final visitState = ref.watch(visitDetailProvider(visitId));
    final patient = ref
        .watch(patientDetailBundleProvider(patientId))
        .asData
        ?.value
        .patient;

    return AppScaffold(
      body: visitState.when(
        loading: () => const AppLoading(),
        error: (error, _) => AppErrorView(
          message: error is AppError ? error.message : 'Failed to load visit.',
          onRetry: () => ref.invalidate(visitDetailProvider(visitId)),
        ),
        data: (visit) => ListView(
          padding: const EdgeInsets.all(AppSpacing.pagePadding),
          children: [
            Row(
              children: [
                IconButton(
                  onPressed: () => context.canPop()
                      ? context.pop()
                      : context.go('/patients/$patientId'),
                  icon: const Icon(Icons.arrow_back_rounded),
                ),
                Text(
                  'Visit Detail',
                  style: Theme.of(context).textTheme.displayMedium,
                ),
                const Spacer(),
                OutlinedButton.icon(
                  onPressed: () => context.push(
                    '/patients/$patientId/visits/$visitId/prescription',
                  ),
                  icon: const Icon(Icons.picture_as_pdf_outlined),
                  label: const Text('PDF'),
                ),
                const SizedBox(width: AppSpacing.sm),
                FilledButton.icon(
                  onPressed: () =>
                      context.push('/patients/$patientId/visits/$visitId/edit'),
                  icon: const Icon(Icons.edit_outlined),
                  label: const Text('Edit Visit'),
                ),
              ],
            ),
            const SizedBox(height: 18),
            PatientVisitHeader(patient: patient),
            const SizedBox(height: 22),
            _SectionCard(
              icon: Icons.description_outlined,
              title: 'Visit Details',
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Wrap(
                    spacing: 32,
                    runSpacing: 14,
                    children: [
                      HeaderMetric(
                        label: 'VISIT DATE',
                        value: DateFormatter.shortDate(visit.visitDate),
                      ),
                      HeaderMetric(
                        label: 'FOLLOW-UP',
                        value: !visit.followUpRequired
                            ? 'Not needed'
                            : visit.followUpDate == null
                            ? 'Required'
                            : DateFormatter.shortDate(visit.followUpDate!),
                      ),
                    ],
                  ),
                  _TextBlock(label: 'Diagnosis', text: visit.diagnosis),
                  _TextBlock(label: 'Notes', text: visit.notes),
                  _TextBlock(
                    label: 'Follow-up notes',
                    text: visit.followUpNotes,
                  ),
                ],
              ),
            ),
            const SizedBox(height: 24),
            _SectionCard(
              icon: Icons.grid_view_rounded,
              title: 'Dental Findings (U / L)',
              child: DentalFindingsView(findings: visit.dentalFindings),
            ),
            const SizedBox(height: 24),
            _SectionCard(
              icon: visit.consent == null
                  ? Icons.assignment_outlined
                  : Icons.verified_outlined,
              title: 'Patient Consent',
              child: _ConsentSummary(consent: visit.consent),
            ),
            const SizedBox(height: 24),
            _SectionCard(
              icon: Icons.medical_services_outlined,
              title: 'Treatments',
              child: visit.treatments.isEmpty
                  ? const Text('No treatments recorded.')
                  : Wrap(
                      spacing: AppSpacing.sm,
                      runSpacing: AppSpacing.sm,
                      children: visit.treatments
                          .map(
                            (treatment) =>
                                AppBadge(label: treatment.treatmentName),
                          )
                          .toList(),
                    ),
            ),
            const SizedBox(height: 24),
            _SectionCard(
              icon: Icons.medication_outlined,
              title: 'Medications',
              child: visit.medications.isEmpty
                  ? const Text('No medications recorded.')
                  : Column(
                      children: [
                        for (final (index, medication)
                            in visit.medications.indexed) ...[
                          if (index > 0) const Divider(height: 24),
                          Row(
                            children: [
                              Expanded(
                                child: Text(
                                  medication.medicationName,
                                  style: Theme.of(
                                    context,
                                  ).textTheme.titleMedium,
                                ),
                              ),
                              Text(
                                '${medication.dosage} • Qty ${medication.quantity}',
                                style: Theme.of(context).textTheme.bodyMedium,
                              ),
                            ],
                          ),
                        ],
                      ],
                    ),
            ),
            const SizedBox(height: 24),
            _SectionCard(
              icon: Icons.photo_library_outlined,
              title: 'Photos',
              trailing: TextButton.icon(
                onPressed: () =>
                    context.push('/patients/$patientId/visits/$visitId/edit'),
                icon: const Icon(Icons.add_a_photo_outlined),
                label: const Text('Add'),
              ),
              child: visit.photos.isEmpty
                  ? const Text('No photos uploaded.')
                  : GridView.builder(
                      shrinkWrap: true,
                      physics: const NeverScrollableScrollPhysics(),
                      itemCount: visit.photos.length,
                      gridDelegate:
                          const SliverGridDelegateWithMaxCrossAxisExtent(
                            maxCrossAxisExtent: 240,
                            mainAxisSpacing: AppSpacing.md,
                            crossAxisSpacing: AppSpacing.md,
                          ),
                      itemBuilder: (context, index) =>
                          _photoTile(context, ref, visit.photos[index]),
                    ),
            ),
            const SizedBox(height: 24),
          ],
        ),
      ),
    );
  }

  Widget _photoTile(BuildContext context, WidgetRef ref, VisitPhoto photo) {
    return Stack(
      fit: StackFit.expand,
      children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(AppSpacing.radiusMd),
          child: InkWell(
            onTap: () => _openPhoto(context, photo),
            child: CachedNetworkImage(
              imageUrl: photo.photoUrl,
              fit: BoxFit.cover,
            ),
          ),
        ),
        Positioned(
          top: 8,
          right: 8,
          child: CircleAvatar(
            backgroundColor: Colors.black54,
            child: IconButton(
              onPressed: () => _deletePhoto(context, ref, photo.id),
              icon: const Icon(
                Icons.delete_outline_rounded,
                color: Colors.white,
              ),
            ),
          ),
        ),
        if ((photo.caption ?? '').isNotEmpty)
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            child: Container(
              padding: const EdgeInsets.all(AppSpacing.sm),
              color: Colors.black45,
              child: Text(
                photo.caption!,
                style: Theme.of(
                  context,
                ).textTheme.bodyMedium?.copyWith(color: Colors.white),
              ),
            ),
          ),
      ],
    );
  }

  Future<void> _deletePhoto(
    BuildContext context,
    WidgetRef ref,
    String photoId,
  ) async {
    final confirmed = await ConfirmDialog.show(
      context,
      title: 'Delete photo',
      message: 'Remove this visit photo?',
      confirmLabel: 'Delete',
    );
    if (!confirmed) {
      return;
    }

    final result = await ref
        .read(visitRepositoryProvider)
        .deletePhoto(visitId, photoId);
    if (!context.mounted) {
      return;
    }
    result.when(
      success: (_) {
        ref.invalidate(visitDetailProvider(visitId));
        ref.invalidate(patientDetailBundleProvider(patientId));
        SnackService.showSuccess(context, 'Photo deleted.');
      },
      error: (error) => SnackService.showError(context, error.message),
    );
  }

  Future<void> _openPhoto(BuildContext context, VisitPhoto photo) async {
    await showDialog<void>(
      context: context,
      builder: (_) => Dialog(
        insetPadding: const EdgeInsets.all(AppSpacing.md),
        child: Stack(
          children: [
            InteractiveViewer(
              child: CachedNetworkImage(
                imageUrl: photo.photoUrl,
                fit: BoxFit.contain,
              ),
            ),
            Positioned(
              top: 8,
              right: 8,
              child: IconButton(
                onPressed: () => Navigator.of(context).pop(),
                icon: const Icon(Icons.close_rounded),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// A titled card, matching the section cards on the visit form.
class _SectionCard extends StatelessWidget {
  const _SectionCard({
    required this.icon,
    required this.title,
    required this.child,
    this.trailing,
  });

  final IconData icon;
  final String title;
  final Widget child;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    return AppCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(icon, color: AppColors.info),
              const SizedBox(width: 10),
              Text(title, style: Theme.of(context).textTheme.titleLarge),
              const Spacer(),
              ?trailing,
            ],
          ),
          const SizedBox(height: 18),
          child,
        ],
      ),
    );
  }
}

/// A labelled paragraph, left out entirely when there is nothing to show.
class _TextBlock extends StatelessWidget {
  const _TextBlock({required this.label, required this.text});

  final String label;
  final String? text;

  @override
  Widget build(BuildContext context) {
    if ((text ?? '').isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: 18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: Theme.of(context).textTheme.labelMedium),
          const SizedBox(height: 4),
          Text(text!, style: Theme.of(context).textTheme.bodyLarge),
        ],
      ),
    );
  }
}

class _ConsentSummary extends StatelessWidget {
  const _ConsentSummary({required this.consent});

  final VisitConsent? consent;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final consent = this.consent;
    if (consent == null) {
      return const Row(
        children: [
          Icon(Icons.info_outline_rounded, color: AppColors.warning),
          SizedBox(width: AppSpacing.sm),
          Expanded(child: Text('No consent form recorded for this visit.')),
        ],
      );
    }

    final text = ConsentText.of(consent.language);
    final signer = consent.signerRelationship == null
        ? '${consent.signerName} (patient)'
        : '${consent.signerName} (${consent.signerRelationship})';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            const Icon(Icons.verified_rounded, color: AppColors.success),
            const SizedBox(width: AppSpacing.sm),
            Expanded(
              child: Text(
                '${text.title} • signed in ${text.languageLabel} on '
                '${DateFormatter.shortDate(consent.signedAt)}',
                style: theme.textTheme.titleMedium,
              ),
            ),
          ],
        ),
        const SizedBox(height: AppSpacing.md),
        Text(
          'Doctor: Dr. ${consent.doctorName.replaceFirst(RegExp(r'^Dr\.?\s*'), '')}',
          style: theme.textTheme.bodyLarge,
        ),
        const SizedBox(height: AppSpacing.xs),
        Text(
          'Procedure(s): ${consent.procedures}',
          style: theme.textTheme.bodyLarge,
        ),
        if ((consent.dentistNotes ?? '').isNotEmpty) ...[
          const SizedBox(height: AppSpacing.xs),
          Text(
            'Notes: ${consent.dentistNotes}',
            style: theme.textTheme.bodyLarge,
          ),
        ],
        const SizedBox(height: AppSpacing.md),
        Wrap(
          spacing: AppSpacing.md,
          runSpacing: AppSpacing.md,
          children: [
            _SignatureTile(
              label: 'Patient / relative / guardian',
              name: signer,
              url: consent.patientSignatureUrl,
            ),
            _SignatureTile(
              label: 'Dentist',
              name: consent.dentistName,
              url: consent.dentistSignatureUrl,
            ),
          ],
        ),
      ],
    );
  }
}

class _SignatureTile extends StatelessWidget {
  const _SignatureTile({
    required this.label,
    required this.name,
    required this.url,
  });

  final String label;
  final String name;
  final String? url;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return SizedBox(
      width: 280,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: theme.textTheme.labelMedium),
          const SizedBox(height: AppSpacing.xs),
          Container(
            height: 90,
            width: double.infinity,
            decoration: BoxDecoration(
              color: Colors.white,
              border: Border.all(color: AppColors.border),
              borderRadius: BorderRadius.circular(AppSpacing.radiusMd),
            ),
            child: url == null
                ? const Center(child: Text('Signature unavailable'))
                : CachedNetworkImage(imageUrl: url!, fit: BoxFit.contain),
          ),
          const SizedBox(height: AppSpacing.xs),
          Text(name, style: theme.textTheme.bodyLarge),
        ],
      ),
    );
  }
}
