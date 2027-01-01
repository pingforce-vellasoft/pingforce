import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/features/visits/presentation/visit_notifier.dart';
import 'package:mobile/features/visits/presentation/visit_state.dart';
import 'package:mobile/features/visits/presentation/widgets/visit_widgets.dart';

class _Visits extends VisitNotifier {
  String? outcome;

  @override
  VisitState build() => const VisitState();

  @override
  Future<void> performAction(
    String visitId,
    VisitAction action, {
    String? outcome,
  }) async => this.outcome = outcome;
}

void main() {
  testWidgets('completing a visit closes the dialog without an error', (
    tester,
  ) async {
    final visits = _Visits();
    await tester.pumpWidget(
      ProviderScope(
        overrides: [visitNotifierProvider.overrideWith(() => visits)],
        child: MaterialApp(
          home: Scaffold(
            body: VisitActionButton(
              visit: VisitSummary(
                id: 'v1',
                visitNumber: 'V-1',
                purpose: 'Check',
                visitType: 'SERVICE',
                priority: 'MEDIUM',
                status: VisitStatus.started,
                plannedStartAt: DateTime(2027),
              ),
              action: VisitAction.complete,
              enabled: true,
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('Complete'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'Router replaced');
    await tester.tap(find.text('Complete').last);
    await tester.pumpAndSettle();

    expect(tester.takeException(), isNull);
    expect(find.byType(AlertDialog), findsNothing);
    expect(visits.outcome, 'Router replaced');
  });
}
