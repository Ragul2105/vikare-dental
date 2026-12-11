import 'package:flutter/material.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../../core/widgets/app_text_field.dart';
import '../../domain/visit_models.dart';

/// Rows of the upper (U) and lower (L) tooth table, as on the clinic's
/// case sheet: a tooth number and a finding per row.
class DentalFindingsController {
  DentalFindingsController({List<DentalFinding> initial = const []}) {
    for (final finding in initial) {
      (finding.arch == 'L' ? lower : upper).add(
        FindingRow(tooth: finding.tooth ?? '', finding: finding.finding),
      );
    }
    _padTo(upper, defaultRows);
    _padTo(lower, defaultRows);
  }

  static const defaultRows = 6;

  final List<FindingRow> upper = <FindingRow>[];
  final List<FindingRow> lower = <FindingRow>[];

  void addRow(String arch) => (arch == 'L' ? lower : upper).add(FindingRow());

  /// Rows that have a finding written in them; blank rows are skipped.
  List<DentalFinding> toFindings() => [
    for (final row in upper)
      if (row.finding.text.trim().isNotEmpty) row.toFinding('U'),
    for (final row in lower)
      if (row.finding.text.trim().isNotEmpty) row.toFinding('L'),
  ];

  /// A message for the first row with a tooth number but no finding, if any.
  String? validate() {
    for (final (arch, rows) in [('Upper', upper), ('Lower', lower)]) {
      for (final row in rows) {
        if (row.tooth.text.trim().isNotEmpty &&
            row.finding.text.trim().isEmpty) {
          return '$arch tooth ${row.tooth.text.trim()} has no finding. '
              'Add the finding or clear the tooth number.';
        }
      }
    }
    return null;
  }

  void dispose() {
    for (final row in [...upper, ...lower]) {
      row.dispose();
    }
  }

  static void _padTo(List<FindingRow> rows, int count) {
    while (rows.length < count) {
      rows.add(FindingRow());
    }
  }
}

class FindingRow {
  FindingRow({String tooth = '', String finding = ''})
    : tooth = TextEditingController(text: tooth),
      finding = TextEditingController(text: finding);

  final TextEditingController tooth;
  final TextEditingController finding;

  DentalFinding toFinding(String arch) => DentalFinding(
    arch: arch,
    tooth: tooth.text.trim(),
    finding: finding.text.trim(),
  );

  void dispose() {
    tooth.dispose();
    finding.dispose();
  }
}

/// Editable U / L table for the visit form.
class DentalFindingsTable extends StatefulWidget {
  const DentalFindingsTable({super.key, required this.controller});

  final DentalFindingsController controller;

  @override
  State<DentalFindingsTable> createState() => _DentalFindingsTableState();
}

class _DentalFindingsTableState extends State<DentalFindingsTable> {
  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        final upper = _ArchColumn(
          label: 'U',
          caption: 'Upper',
          rows: widget.controller.upper,
          onAddRow: () => setState(() => widget.controller.addRow('U')),
        );
        final lower = _ArchColumn(
          label: 'L',
          caption: 'Lower',
          rows: widget.controller.lower,
          onAddRow: () => setState(() => widget.controller.addRow('L')),
        );
        if (constraints.maxWidth < 520) {
          return Column(
            children: [
              upper,
              const SizedBox(height: AppSpacing.lg),
              lower,
            ],
          );
        }
        return Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(child: upper),
            const SizedBox(width: AppSpacing.md),
            Expanded(child: lower),
          ],
        );
      },
    );
  }
}

class _ArchColumn extends StatelessWidget {
  const _ArchColumn({
    required this.label,
    required this.caption,
    required this.rows,
    required this.onAddRow,
  });

  final String label;
  final String caption;
  final List<FindingRow> rows;
  final VoidCallback onAddRow;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _ArchHeader(label: label, caption: caption),
        const SizedBox(height: AppSpacing.sm),
        Row(
          children: [
            SizedBox(
              width: 72,
              child: Text('Tooth no.', style: theme.textTheme.labelMedium),
            ),
            const SizedBox(width: AppSpacing.sm),
            Expanded(
              child: Text('Finding', style: theme.textTheme.labelMedium),
            ),
          ],
        ),
        const SizedBox(height: AppSpacing.xs),
        for (final row in rows)
          Padding(
            padding: const EdgeInsets.only(bottom: AppSpacing.sm),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                SizedBox(
                  width: 72,
                  child: TextField(
                    controller: row.tooth,
                    textAlign: TextAlign.center,
                    decoration: const InputDecoration(
                      hintText: '—',
                      isDense: true,
                    ),
                  ),
                ),
                const SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: AppTextField(
                    controller: row.finding,
                    hint: 'e.g. Caries',
                  ),
                ),
              ],
            ),
          ),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            onPressed: onAddRow,
            icon: const Icon(Icons.add_rounded),
            label: Text('Add $caption row'),
          ),
        ),
      ],
    );
  }
}

class _ArchHeader extends StatelessWidget {
  const _ArchHeader({required this.label, required this.caption});

  final String label;
  final String caption;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(vertical: AppSpacing.sm),
    decoration: BoxDecoration(
      color: AppColors.surfaceAccent,
      borderRadius: BorderRadius.circular(AppSpacing.radiusSm),
    ),
    child: Text(
      '$label  ·  $caption',
      textAlign: TextAlign.center,
      style: Theme.of(
        context,
      ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
    ),
  );
}

/// Read-only U / L table for the visit detail screen.
class DentalFindingsView extends StatelessWidget {
  const DentalFindingsView({super.key, required this.findings});

  final List<DentalFinding> findings;

  @override
  Widget build(BuildContext context) {
    final upper = findings.where((item) => item.arch != 'L').toList();
    final lower = findings.where((item) => item.arch == 'L').toList();
    return LayoutBuilder(
      builder: (context, constraints) {
        final upperTable = _ReadOnlyArch(
          label: 'U',
          caption: 'Upper',
          findings: upper,
        );
        final lowerTable = _ReadOnlyArch(
          label: 'L',
          caption: 'Lower',
          findings: lower,
        );
        if (constraints.maxWidth < 520) {
          return Column(
            children: [
              upperTable,
              const SizedBox(height: AppSpacing.md),
              lowerTable,
            ],
          );
        }
        return Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(child: upperTable),
            const SizedBox(width: AppSpacing.md),
            Expanded(child: lowerTable),
          ],
        );
      },
    );
  }
}

class _ReadOnlyArch extends StatelessWidget {
  const _ReadOnlyArch({
    required this.label,
    required this.caption,
    required this.findings,
  });

  final String label;
  final String caption;
  final List<DentalFinding> findings;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    TableRow row(String tooth, String finding, {bool header = false}) {
      final style = header
          ? theme.textTheme.labelMedium
          : theme.textTheme.bodyLarge;
      return TableRow(
        decoration: header
            ? const BoxDecoration(color: AppColors.surfaceMuted)
            : null,
        children: [
          Padding(
            padding: const EdgeInsets.all(AppSpacing.sm),
            child: Text(tooth, textAlign: TextAlign.center, style: style),
          ),
          Padding(
            padding: const EdgeInsets.all(AppSpacing.sm),
            child: Text(finding, style: style),
          ),
        ],
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _ArchHeader(label: label, caption: caption),
        const SizedBox(height: AppSpacing.sm),
        if (findings.isEmpty)
          Padding(
            padding: const EdgeInsets.all(AppSpacing.sm),
            child: Text('No findings.', style: theme.textTheme.bodyMedium),
          )
        else
          Table(
            border: TableBorder.all(
              color: AppColors.border,
              borderRadius: BorderRadius.circular(AppSpacing.radiusSm),
            ),
            columnWidths: const {0: FixedColumnWidth(72), 1: FlexColumnWidth()},
            children: [
              row('Tooth no.', 'Finding', header: true),
              for (final item in findings)
                row(
                  (item.tooth ?? '').isEmpty ? '—' : item.tooth!,
                  item.finding,
                ),
            ],
          ),
      ],
    );
  }
}
