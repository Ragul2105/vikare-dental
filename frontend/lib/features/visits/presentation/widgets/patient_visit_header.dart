import 'package:flutter/material.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../../core/utils/date_formatter.dart';
import '../../../../core/widgets/app_card.dart';
import '../../../patients/domain/patient_models.dart';

/// Who the visit is for: identity plus the clinical context a doctor needs at a glance.
class PatientVisitHeader extends StatelessWidget {
  const PatientVisitHeader({super.key, required this.patient});

  final Patient? patient;

  @override
  Widget build(BuildContext context) {
    final lastVisit = patient?.lastVisitDate == null
        ? 'No previous visit'
        : DateFormatter.shortDate(patient!.lastVisitDate!);
    return AppCard(
      child: LayoutBuilder(
        builder: (context, constraints) {
          final stack = constraints.maxWidth < 760;
          final identity = Row(
            children: [
              Container(
                width: 62,
                height: 62,
                decoration: BoxDecoration(
                  color: const Color(0xFFDCEBFF),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Icon(
                  Icons.person_rounded,
                  color: AppColors.accent,
                  size: 30,
                ),
              ),
              const SizedBox(width: 22),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      patient?.name ?? 'Patient',
                      style: Theme.of(context).textTheme.displayMedium,
                    ),
                    Text(
                      '${patient?.patientUid ?? ''}  •  ${patient?.age ?? '—'}y / ${patient?.gender ?? '—'}',
                      style: Theme.of(context).textTheme.bodyLarge,
                    ),
                  ],
                ),
              ),
            ],
          );
          final details = Wrap(
            spacing: 24,
            runSpacing: 14,
            children: [
              HeaderMetric(label: 'LAST VISIT', value: lastVisit),
              HeaderMetric(
                label: 'LAST DOCTOR',
                value: patient?.doctorName ?? '—',
              ),
              HeaderMetric(label: 'PHONE', value: patient?.mobile ?? '—'),
              HeaderMetric(
                label: 'MEDICAL HISTORY',
                value: patient?.medicalHistory?.isNotEmpty == true
                    ? patient!.medicalHistory!
                    : '—',
              ),
              HeaderMetric(
                label: 'CURRENT MEDICINES',
                value: patient?.currentMedications?.isNotEmpty == true
                    ? patient!.currentMedications!
                    : '—',
              ),
              if ((patient?.allergies ?? '').isNotEmpty)
                HeaderMetric(
                  label: 'ALLERGIES',
                  value: patient!.allergies!,
                  alert: true,
                ),
            ],
          );
          if (stack) {
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                identity,
                const SizedBox(height: AppSpacing.md),
                details,
              ],
            );
          }
          return Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(child: identity),
              const SizedBox(width: 24),
              Expanded(flex: 2, child: details),
            ],
          );
        },
      ),
    );
  }
}

class HeaderMetric extends StatelessWidget {
  const HeaderMetric({
    super.key,
    required this.label,
    required this.value,
    this.alert = false,
  });

  final String label;
  final String value;
  final bool alert;

  @override
  Widget build(BuildContext context) => ConstrainedBox(
    constraints: const BoxConstraints(minWidth: 130, maxWidth: 240),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: Theme.of(context).textTheme.labelMedium),
        const SizedBox(height: 4),
        Text(
          value,
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
          style: Theme.of(context).textTheme.bodyLarge?.copyWith(
            color: alert ? AppColors.error : AppColors.textPrimary,
            fontWeight: alert ? FontWeight.w700 : FontWeight.w500,
          ),
        ),
      ],
    ),
  );
}
