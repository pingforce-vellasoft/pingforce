import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hive_flutter/hive_flutter.dart';
import 'package:mobile/core/network/connectivity_provider.dart';
import 'package:mobile/core/sync/sync_provider.dart';
import 'package:mobile/core/sync/sync_rejection.dart';
import 'package:mobile/core/sync/sync_state.dart';
import 'package:mobile/features/visits/data/visits_remote_data_source.dart';
import 'package:mobile/injection_container.dart';

class _Visits implements VisitsRemoteDataSource {
  Object? error;
  int calls = 0;

  @override
  Future<void> syncActions(List<Map<String, dynamic>> actions) async {
    calls++;
    if (error != null) throw error!;
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

final _online = StateProvider<bool>((_) => false);

SyncQueueItem _item(String ref) => SyncQueueItem(
  id: ref,
  module: SyncItemModule.visits,
  entityId: ref,
  operationType: 'update',
  description: ref,
  queuedAt: DateTime(2027),
  payload: {'clientRef': ref},
);

void signIn(String? user) => FlutterSecureStorage.setMockInitialValues({
  if (user != null) 'user_cache': '{"id":"$user"}',
});

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  Hive.init(Directory.systemTemp.createTempSync('pingforce_test').path);
  late _Visits visits;
  late ProviderContainer container;

  setUp(() async {
    await sl.reset();
    signIn('u1');
    sl.registerSingleton<FlutterSecureStorage>(const FlutterSecureStorage());
    visits = _Visits();
    sl.registerSingleton<VisitsRemoteDataSource>(visits);
    container = ProviderContainer(
      overrides: [isOnlineProvider.overrideWith((ref) => ref.watch(_online))],
    );
    container.read(syncProvider.notifier)
      ..enqueue(_item('a'))
      ..enqueue(_item('b'));
    container.read(_online.notifier).state = true;
  });
  tearDown(() async {
    container.dispose();
    await sl.reset();
  });

  test('a refused item stays in the queue with its reason', () async {
    visits.error = const SyncRejection({'b': 'Outside the zone'});
    await container.read(syncProvider.notifier).syncNow();
    final queue = container.read(syncProvider).queue;
    expect(queue.map((i) => i.id), ['b']);
    expect(queue.single.errorMessage, 'Outside the zone');

    container.read(syncProvider.notifier).clearFailed();
    expect(container.read(syncProvider).queue, isEmpty);
  });

  test('items that failed once are sent again on the next sync', () async {
    visits.error = Exception('connection lost');
    await container.read(syncProvider.notifier).syncNow();
    expect(container.read(syncProvider).queue, hasLength(2));
    expect(
      container.read(syncProvider).queue.first.errorMessage,
      'Could not be sent. Try again.',
    );

    visits.error = null;
    await container.read(syncProvider.notifier).syncNow();
    expect(visits.calls, 2);
    expect(container.read(syncProvider).queue, isEmpty);
  });

  test('a screen reloads once when its waiting work has been sent', () async {
    var visitReloads = 0;
    var faultReloads = 0;
    final screen = Provider<void>((ref) {
      reloadAfterSync(ref, {SyncItemModule.visits}, () async => visitReloads++);
      reloadAfterSync(ref, {SyncItemModule.faults}, () async => faultReloads++);
    });
    container.listen(screen, (_, _) {});

    await container.read(syncProvider.notifier).syncNow();
    await container.pump();
    expect(visitReloads, 1);
    expect(faultReloads, 0, reason: 'no fault was waiting');
  });

  test('work of a user whose login ended waits for that user', () async {
    final sync = container.read(syncProvider.notifier);
    List<String> queued(ProviderContainer c) =>
        c.read(syncProvider).queue.map((i) => i.id).toList();
    visits.error = Exception('login ended');
    await sync.syncNow();

    final request = RequestOptions();
    visits.error = DioException(
      requestOptions: request,
      response: Response<void>(requestOptions: request, statusCode: 401),
    );
    await sync.syncNow();
    expect(
      container.read(syncProvider).queue.first.errorMessage,
      'Sign in again to send this.',
    );
    expect(
      container.read(syncProvider).queue.every((i) => i.retryCount == 0),
      isTrue,
      reason: 'a missing login must not use up the attempts',
    );
    visits.calls = 1;

    signIn(null);
    visits.error = null;
    await sync.syncNow();
    expect(visits.calls, 1, reason: 'nobody is signed in');

    signIn('u2');
    await sync.onSignedIn();
    await sync.syncNow();
    expect(queued(container), isEmpty);
    expect(visits.calls, 1, reason: 'not the work of this user');

    // Also after the app was closed in between.
    signIn('u1');
    final restarted = ProviderContainer(
      overrides: [isOnlineProvider.overrideWithValue(true)],
    );
    addTearDown(restarted.dispose);
    final again = restarted.read(syncProvider.notifier);
    await again.onSignedIn();
    expect(queued(restarted), ['a', 'b']);
    await again.syncNow();
    expect(visits.calls, 2);
    expect(queued(restarted), isEmpty);
  });

  test('a sync answer with failed items is a rejection', () {
    expect(
      () => SyncRejection.check({
        'results': [
          {'clientRef': 'a', 'status': 'APPLIED'},
          {'clientRef': 'b', 'status': 'FAILED', 'error': 'No'},
        ],
      }),
      throwsA(
        isA<SyncRejection>().having((e) => e.reasons, 'reasons', {'b': 'No'}),
      ),
    );
  });
}
