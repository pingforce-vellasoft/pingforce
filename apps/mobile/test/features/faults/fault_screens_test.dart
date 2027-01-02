import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/sync/sync_provider.dart';
import 'package:mobile/core/sync/sync_state.dart';
import 'package:mobile/features/faults/data/faults_remote_data_source.dart';
import 'package:mobile/features/faults/presentation/fault_detail_screen.dart';
import 'package:mobile/features/faults/presentation/fault_list_screen.dart';
import 'package:mobile/features/faults/presentation/fault_notifier.dart';
import 'package:mobile/features/faults/presentation/fault_state.dart';
import 'package:mobile/injection_container.dart';

FaultSummary _fault(String id, String title) => FaultSummary(
  id: id,
  faultNumber: 'PF-$id',
  title: title,
  description: '',
  status: FaultStatus.open,
  priority: FaultPriority.medium,
  customerName: '',
  siteName: '',
  createdAt: DateTime(2027),
);

/// Opens fault 1, but not fault 2.
class _Faults implements FaultsRemoteDataSource {
  bool listFails = false;

  @override
  Future<List<FaultSummary>> fetchFaults() async => listFails
      ? throw Exception('offline')
      : [_fault('1', 'First fault'), _fault('2', 'Second fault')];

  @override
  Future<FaultDetail> fetchFaultDetail(String id) async => id == '1'
      ? FaultDetail(summary: _fault('1', 'First fault'))
      : throw Exception('offline');

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

/// An empty queue, without the phone's storage and network checks.
class _Queue extends SyncNotifier {
  @override
  SyncState build() => const SyncState();
}

void main() {
  late _Faults faults;
  late ProviderContainer container;

  setUp(() async {
    await sl.reset();
    faults = _Faults();
    sl.registerSingleton<FaultsRemoteDataSource>(faults);
    container = ProviderContainer(
      overrides: [syncProvider.overrideWith(_Queue.new)],
    );
  });
  tearDown(() async {
    container.dispose();
    await sl.reset();
  });

  Future<void> open(WidgetTester tester, Widget screen) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 2.5;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(home: screen),
      ),
    );
    await tester.pumpAndSettle();
  }

  testWidgets('a fault that cannot be opened never shows the one before', (
    tester,
  ) async {
    await container.read(faultNotifierProvider.notifier).loadDetail('1');
    await open(tester, const FaultDetailScreen(faultId: '2'));
    expect(find.text('First fault'), findsNothing);
    expect(find.text('Could not open this fault.'), findsOneWidget);
  });

  testWidgets('the list stays when one fault could not be opened', (
    tester,
  ) async {
    await open(tester, const FaultListScreen());
    await container.read(faultNotifierProvider.notifier).loadDetail('2');
    await tester.pumpAndSettle();
    expect(find.text('Second fault'), findsOneWidget);
    expect(find.text('Connection Lost'), findsNothing);
  });

  testWidgets('a failed load does not look like an empty list', (
    tester,
  ) async {
    faults.listFails = true;
    await open(tester, const FaultListScreen());
    expect(find.text('Connection Lost'), findsOneWidget);
    expect(find.text('No Faults Assigned'), findsNothing);
  });
}
