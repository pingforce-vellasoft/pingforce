import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/auth/auth_session.dart';
import 'package:mobile/features/network_map/data/network_map_remote_data_source.dart';
import 'package:mobile/features/network_map/presentation/network_map_notifier.dart';
import 'package:mobile/features/network_map/presentation/network_map_screen.dart';
import 'package:mobile/features/network_map/presentation/network_map_state.dart';
import 'package:mobile/injection_container.dart';

class _FakeSource implements NetworkMapRemoteDataSource {
  Object? error;
  bool canViewAll = false;

  T _answer<T>(T value) => error == null ? value : throw error!;

  @override
  Future<NetworkFilters> fetchFilters() async =>
      _answer(NetworkFilters(canViewAll: canViewAll));

  @override
  Future<MapProviderConfig> fetchMapConfig() async =>
      _answer(const MapProviderConfig());

  @override
  Future<NetworkMapData> fetchAssignedMap() async => _answer(
    const NetworkMapData(
      nodes: [
        MapNode(
          id: 'c1',
          isOlte: false,
          code: 'C-1',
          name: '',
          status: 'ACTIVE',
          nodeType: 'CUSTOMER',
          latitude: 13.6,
          longitude: 79.4,
        ),
      ],
    ),
  );

  @override
  Future<NetworkMapData> fetchMap({
    String? olteId,
    String? area,
    String? district,
    String? status,
  }) async => canViewAll ? _answer(const NetworkMapData()) : throw _forbidden();

  @override
  Future<ConnectionDetail> fetchConnection(String id) async => _answer(
    ConnectionDetail(
      id: id,
      connectionCode: 'C-1',
      nodeType: 'CUSTOMER',
      status: 'ACTIVE',
    ),
  );
}

DioException _offline() => DioException.connectionError(
  requestOptions: RequestOptions(path: '/x'),
  reason: 'no network',
);

DioException _forbidden() {
  final options = RequestOptions(path: '/x');
  return DioException.badResponse(
    statusCode: 403,
    requestOptions: options,
    response: Response(requestOptions: options, statusCode: 403),
  );
}

void main() {
  late _FakeSource source;

  setUp(() {
    source = _FakeSource();
    sl.registerSingleton<NetworkMapRemoteDataSource>(source);
    AuthSession.instance.roleCode = 'EMPLOYEE_FIELD_STAFF';
  });

  tearDown(() async {
    AuthSession.instance.roleCode = null;
    await sl.reset();
  });

  ProviderContainer container() {
    final c = ProviderContainer();
    addTearDown(c.dispose);
    return c;
  }

  test('opening again never shows the map of the previous user', () async {
    final c = container();
    final notifier = c.read(networkMapNotifierProvider.notifier);
    await notifier.init();
    expect(c.read(networkMapNotifierProvider).mapData.nodes, hasLength(1));

    // Signed out (saved copy deleted), someone else opens it without signal.
    source.error = _offline();
    await notifier.init();
    final state = c.read(networkMapNotifierProvider);
    expect(state.mapData.nodes, isEmpty);
    expect(state.errorMessage, isNotNull);
  });

  test('a refusal is forgotten once access is given back', () async {
    final c = container();
    final notifier = c.read(networkMapNotifierProvider.notifier);
    source.error = _forbidden();
    await notifier.init();
    expect(c.read(networkMapNotifierProvider).featureDisabled, isTrue);

    source.error = null;
    await notifier.init();
    final state = c.read(networkMapNotifierProvider);
    expect(state.featureDisabled, isFalse);
    expect(state.mapData.nodes, hasLength(1));
  });

  test('refresh after opening without signal loads the own routes', () async {
    final c = container();
    final notifier = c.read(networkMapNotifierProvider.notifier);
    source.error = _offline();
    await notifier.init();
    expect(c.read(networkMapNotifierProvider).errorMessage, isNotNull);

    source.error = null;
    await notifier.refresh();
    final state = c.read(networkMapNotifierProvider);
    expect(state.featureDisabled, isFalse);
    expect(state.assignedOnly, isTrue);
    expect(state.mapData.nodes, hasLength(1));
  });

  test('a connection that cannot be opened says why', () async {
    final c = container();
    final notifier = c.read(networkMapNotifierProvider.notifier);
    expect((await notifier.loadConnection('c1')).message, isNull);

    source.error = _offline();
    expect((await notifier.loadConnection('c1')).message, contains('offline'));

    source.error = _forbidden();
    expect(
      (await notifier.loadConnection('c1')).message,
      contains('Could not open'),
    );
  });

  for (final (canViewAll, matcher) in [
    (false, findsNothing),
    (true, findsOneWidget),
  ]) {
    testWidgets('My routes switch with canViewAll=$canViewAll', (tester) async {
      source.canViewAll = canViewAll;
      await tester.pumpWidget(
        const ProviderScope(child: MaterialApp(home: NetworkMapScreen())),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 10));
      expect(find.text('My routes'), matcher);
      await tester.pumpWidget(const SizedBox());
      await tester.pump(const Duration(seconds: 1));
    });
  }
}
