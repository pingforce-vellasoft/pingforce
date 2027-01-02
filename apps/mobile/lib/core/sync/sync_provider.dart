import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:hive_flutter/hive_flutter.dart';

import '../../features/attendance/data/datasources/attendance_remote_data_source.dart';
import '../../features/attendance/domain/repositories/attendance_repository.dart';
import '../../features/tracking/data/datasources/tracking_remote_data_source.dart';
import '../../features/faults/data/faults_remote_data_source.dart';
import '../../features/visits/data/visits_remote_data_source.dart';
import '../../features/leads/data/leads_remote_data_source.dart';
import '../../injection_container.dart';
import 'sync_rejection.dart';
import 'sync_state.dart';
import '../network/connectivity_provider.dart';

// ─────────────────────────────────────────────────────────────────────────────
// SYNC PROVIDER  (AUDIT §13)
// ─────────────────────────────────────────────────────────────────────────────
//
// This provider manages the global sync queue:
//   - Watches connectivity and auto-triggers sync when back online
//   - Exposes enqueue/dequeue/conflict-resolve API
//   - Feeds SyncMonitorScreen and all offline banners/chips

final syncProvider = NotifierProvider<SyncNotifier, SyncState>(
  SyncNotifier.new,
);

// ── Convenience selectors ──────────────────────────────────────────────────

/// Total pending count — use this for the app-bar chip badge number
final syncPendingCountProvider = Provider<int>(
  (ref) => ref.watch(syncProvider).pendingCount,
);

/// True when there are unresolved conflicts
final syncHasConflictsProvider = Provider<bool>(
  (ref) => ref.watch(syncProvider).hasConflicts,
);

/// Human-readable "last synced" string for display
final lastSyncedLabelProvider = Provider<String>(
  (ref) => ref.watch(syncProvider).lastSyncedLabel,
);

/// Hive box backing the offline sync queue.
///
/// It outlives the session: work done offline must not be lost because a login
/// ended. Every item carries its owner instead.
const String syncQueueBoxName = 'sync_queue';

/// Runs [reload] when the last waiting item of [modules] has been handled, so
/// that a screen shows the server's answer without being pulled down first.
void reloadAfterSync(
  Ref ref,
  Set<SyncItemModule> modules,
  Future<void> Function() reload,
) {
  ref.listen(
    syncProvider.select(
      (s) => s.queue
          .where((i) => modules.contains(i.module) && !i.isFailed)
          .length,
    ),
    (previous, next) {
      if ((previous ?? 0) > 0 && next == 0) unawaited(reload());
    },
  );
}

// ── Notifier ───────────────────────────────────────────────────────────────

class SyncNotifier extends Notifier<SyncState> {
  Timer? _syncDebounce;

  static const _boxName = syncQueueBoxName;

  /// Items are sent to the idempotent /sync endpoints in chunks of this size
  /// — one HTTP round-trip per chunk instead of per item.
  static const _batchSize = 25;

  /// Items failing this many times stop auto-syncing (manual retry only) so
  /// a poison item can't burn battery and bandwidth forever.
  static const _maxAutoRetries = 5;

  final _random = Random();

  static const _ownerKey = 'owner';

  /// The user the items in [state] belong to.
  String? _owner;

  /// Saved items of other users of this phone, as stored.
  final List<Map<String, dynamic>> _ofOthers = [];

  Future<void> _saving = Future.value();

  /// Completes once the queue saved by an earlier run is back in [state].
  late Future<void> restored;

  /// Items the server answered with a refusal, unlike ones still on their way.
  final _refused = <String>{};

  /// Punches the server has not seen yet, oldest first. Each one turns
  /// checked-in into checked-out or back.
  List<SyncQueueItem> get waitingPunches => state.queue
      .where(
        (i) =>
            i.module == SyncItemModule.attendance && !_refused.contains(i.id),
      )
      .toList();

  /// Randomized delay before flushing after reconnect. When office WiFi
  /// returns, every device regains connectivity in the same instant — a
  /// fixed delay would stampede the server (SCALABILITY_AUDIT).
  Duration _reconnectJitter() =>
      Duration(milliseconds: 1000 + _random.nextInt(7000));

  @override
  SyncState build() {
    // Auto-sync when connectivity comes back online
    ref.listen(isOnlineProvider, (previous, next) {
      if (previous == false && next == true) {
        _syncDebounce?.cancel();
        _syncDebounce = Timer(_reconnectJitter(), _retryAll);
      }
    });

    ref.onDispose(() => _syncDebounce?.cancel());

    // Restore the persisted queue (OFFLINE_SYNC.md §5 — survives restarts)
    restored = _restoreQueue();
    return const SyncState();
  }

  Future<void> _restoreQueue() async {
    try {
      final box = await Hive.openBox<Map>(_boxName);
      final saved = box.values.map(Map<String, dynamic>.from).toList();
      final user = await _currentUserId();
      _owner ??= user;
      final items = <SyncQueueItem>[];
      for (final raw in saved) {
        // Older app versions emptied the queue at every sign-out, so an item
        // without an owner belongs to whoever is still signed in.
        final owner = raw[_ownerKey] ?? user;
        if (owner == null) continue;
        owner == user
            ? items.add(_itemFromMap(raw))
            : _ofOthers.add({...raw, _ownerKey: owner});
      }
      if (items.isNotEmpty) {
        state = state.copyWith(
          queue: [...state.queue, ...items],
          status: SyncQueueStatus.pending,
        );
        if (ref.read(isOnlineProvider)) {
          _syncDebounce?.cancel();
          _syncDebounce = Timer(_reconnectJitter(), _flushQueue);
        }
      }
    } catch (_) {
      // Corrupt box — start clean rather than blocking the app
    }
  }

  /// Shows and sends the offline work of the user who just signed in.
  ///
  /// The server books an item on whoever uploads it, so the work of somebody
  /// else who used this phone stays saved until they sign in again.
  Future<void> onSignedIn() async {
    await restored;
    final user = await _currentUserId();
    if (user == null) return;
    if (user != _owner) {
      final previous = _owner;
      if (previous != null) {
        _ofOthers.addAll(
          state.queue.map((i) => {..._itemToMap(i), _ownerKey: previous}),
        );
      }
      final mine = _ofOthers.where((raw) => raw[_ownerKey] == user).toList();
      _ofOthers.removeWhere((raw) => raw[_ownerKey] == user);
      _owner = user;
      state = SyncState(
        queue: mine.map(_itemFromMap).toList(),
        status: mine.isEmpty ? SyncQueueStatus.idle : SyncQueueStatus.pending,
      );
      await _persistQueue();
    }
    if (state.queue.isNotEmpty && ref.read(isOnlineProvider)) {
      _syncDebounce?.cancel();
      _syncDebounce = Timer(const Duration(milliseconds: 500), _retryAll);
    }
  }

  /// The signed-in user, or null. Session teardown removes this entry.
  Future<String?> _currentUserId() async {
    try {
      final cache = await sl<FlutterSecureStorage>().read(key: 'user_cache');
      if (cache == null) return null;
      return (jsonDecode(cache) as Map<String, dynamic>)['id'] as String?;
    } catch (_) {
      return null;
    }
  }

  /// One save at a time: two at once could bring a sent item back.
  Future<void> _persistQueue() => _saving = _saving.then((_) => _save());

  Future<void> _save() async {
    try {
      final box = await Hive.openBox<Map>(_boxName);
      final owner = _owner ??= await _currentUserId();
      final entries = <String, Map<String, dynamic>>{
        for (final raw in _ofOthers) raw['id'] as String: raw,
        for (final item in state.queue)
          item.id: {..._itemToMap(item), _ownerKey: owner},
      };
      await box.clear();
      await box.putAll(entries);
    } catch (_) {
      // Persistence is best-effort; the in-memory queue still drives sync
    }
  }

  Map<String, dynamic> _itemToMap(SyncQueueItem item) => {
    'id': item.id,
    'module': item.module.name,
    'entityId': item.entityId,
    'operationType': item.operationType,
    'description': item.description,
    'queuedAt': item.queuedAt.toIso8601String(),
    'retryCount': item.retryCount,
    'payload': item.payload,
  };

  SyncQueueItem _itemFromMap(Map<String, dynamic> map) => SyncQueueItem(
    id: map['id'] as String,
    module: SyncItemModule.values.firstWhere(
      (m) => m.name == map['module'],
      orElse: () => SyncItemModule.attendance,
    ),
    entityId: map['entityId'] as String,
    operationType: map['operationType'] as String,
    description: map['description'] as String,
    queuedAt: DateTime.parse(map['queuedAt'] as String),
    retryCount: (map['retryCount'] as int?) ?? 0,
    payload: map['payload'] != null
        ? Map<String, dynamic>.from(map['payload'] as Map)
        : null,
  );

  // ── Public API ─────────────────────────────────────────────────────────

  /// Add a new item to the sync queue (called by feature repositories)
  void enqueue(SyncQueueItem item) {
    final existing = state.queue.where((i) => i.id == item.id).isEmpty;
    if (!existing) return; // already queued

    state = state.copyWith(
      queue: [...state.queue, item],
      status: SyncQueueStatus.pending,
    );
    unawaited(_persistQueue());

    // If online, sync immediately
    if (ref.read(isOnlineProvider)) {
      _syncDebounce?.cancel();
      _syncDebounce = Timer(const Duration(milliseconds: 500), _flushQueue);
    }
  }

  /// Remove a successfully synced item from the queue
  void dequeue(String itemId) {
    final updated = state.queue.where((i) => i.id != itemId).toList();
    state = state.copyWith(
      queue: updated,
      status: updated.isEmpty ? SyncQueueStatus.idle : state.status,
      completedInBatch: state.completedInBatch + 1,
    );
    unawaited(_persistQueue());
  }

  /// Mark an item as failed (will show in Sync Monitor with error)
  ///
  /// Attempts are limited. One that says nothing about the item itself does not
  /// count, or work would get stuck for a missing connection or login.
  void markFailed(
    String itemId,
    String errorMessage, {
    bool countAttempt = true,
  }) {
    state = state.copyWith(
      queue: state.queue.map((item) {
        if (item.id != itemId) return item;
        return item.copyWith(
          retryCount: item.retryCount + (countAttempt ? 1 : 0),
          errorMessage: errorMessage,
        );
      }).toList(),
      status: SyncQueueStatus.failed,
      lastErrorMessage: errorMessage,
    );
    // Persist so retry counts survive restarts (max-retry cap stays honest)
    unawaited(_persistQueue());
  }

  /// Mark an item as having a server conflict
  void markConflict(
    String itemId, {
    required String localValue,
    required String serverValue,
    required String conflictField,
    required DateTime serverTimestamp,
  }) {
    // Move item to conflicts list
    final item = state.queue.firstWhere((i) => i.id == itemId);
    final conflict = SyncConflict(
      itemId: itemId,
      entityId: item.entityId,
      fieldName: conflictField,
      localValue: localValue,
      serverValue: serverValue,
      localTimestamp: item.queuedAt,
      serverTimestamp: serverTimestamp,
      module: item.module,
      entityDescription: item.description,
    );

    state = state.copyWith(
      queue: state.queue.where((i) => i.id != itemId).toList(),
      conflicts: [...state.conflicts, conflict],
      status: SyncQueueStatus.conflict,
    );
  }

  /// Resolve a conflict — keepLocal=true uses local value, false uses server
  Future<void> resolveConflict(String itemId, {required bool keepLocal}) async {
    final updated = state.conflicts.where((c) => c.itemId != itemId).toList();
    state = state.copyWith(
      conflicts: updated,
      status: updated.isEmpty && state.queue.isEmpty
          ? SyncQueueStatus.idle
          : state.status,
    );
    // TODO: call repository to apply the chosen value to backend/local DB
  }

  /// Manually trigger sync (for "Sync Now" button in UI)
  Future<void> syncNow() async {
    if (!ref.read(isOnlineProvider)) return;
    await _retryAll();
  }

  /// Retry a specific failed item
  Future<void> retryItem(String itemId) async {
    state = state.copyWith(
      queue: state.queue.map((item) {
        if (item.id != itemId) return item;
        return item.copyWith(errorMessage: null);
      }).toList(),
    );
    await _flushQueue();
  }

  /// Clear all failed items
  void clearFailed() {
    state = state.copyWith(
      queue: state.queue.where((i) => !i.isFailed).toList(),
    );
    unawaited(_persistQueue());
  }

  // ── Internal sync engine ───────────────────────────────────────────────
  //
  // Items are grouped by module and shipped to the idempotent /sync
  // endpoints in chunks (_batchSize per HTTP call); modules run in parallel.
  // Items past _maxAutoRetries are skipped — visible in the Sync Monitor
  // for a manual retry, never auto-hammered again.

  /// Gives items that failed earlier another try. Without it, one dropped
  /// connection during an upload left a punch waiting for a manual retry.
  Future<void> _retryAll() {
    state = state.copyWith(
      queue: state.queue
          .map((i) => i.canRetry ? i.copyWith(errorMessage: null) : i)
          .toList(),
    );
    return _flushQueue();
  }

  Future<void> _flushQueue() async {
    // Nobody signed in, or somebody else: keep the work for its owner.
    final user = await _currentUserId();
    if (user == null || user != (_owner ??= user)) return;

    final pendingItems = state.queue
        .where(
          (i) =>
              !i.hasConflict &&
              i.errorMessage == null &&
              i.retryCount < _maxAutoRetries,
        )
        .toList();

    if (pendingItems.isEmpty) {
      state = state.copyWith(
        status: SyncQueueStatus.idle,
        lastSyncedAt: DateTime.now(),
      );
      return;
    }

    state = state.copyWith(
      status: SyncQueueStatus.syncing,
      totalInBatch: pendingItems.length,
      completedInBatch: 0,
      currentProgress: 0,
    );

    final byModule = <SyncItemModule, List<SyncQueueItem>>{};
    for (final item in pendingItems) {
      byModule.putIfAbsent(item.module, () => []).add(item);
    }

    await Future.wait(
      byModule.entries.map((e) => _syncModuleBatches(e.key, e.value)),
    );

    final hasRemaining = state.queue.any(
      (i) => !i.hasConflict && i.errorMessage != null,
    );
    state = state.copyWith(
      status: hasRemaining ? SyncQueueStatus.failed : SyncQueueStatus.completed,
      lastSyncedAt: DateTime.now(),
      currentProgress: 100,
    );
  }

  Future<void> _syncModuleBatches(
    SyncItemModule module,
    List<SyncQueueItem> items,
  ) async {
    for (var offset = 0; offset < items.length; offset += _batchSize) {
      // Connectivity can drop mid-flush — stop, leave the rest queued
      if (!ref.read(isOnlineProvider)) {
        state = state.copyWith(status: SyncQueueStatus.pending);
        return;
      }

      final chunk = items.sublist(
        offset,
        min(offset + _batchSize, items.length),
      );
      final withPayload = chunk
          .where((i) => i.payload != null)
          .toList(growable: false);

      try {
        await _syncBatch(
          module,
          withPayload.map((i) => i.payload!).toList(growable: false),
        );
        // Server endpoints are idempotent (signature/clientRef dedupe), so a
        // whole-chunk success dequeues everything in it. Payload-less items
        // have nothing to send — drop them too.
        for (final item in chunk) {
          dequeue(item.id);
        }
      } on SyncRejection catch (rejection) {
        // Keep only what the server refused, with its reason, so it shows in
        // the Sync Monitor instead of disappearing.
        for (final item in chunk) {
          final reason = rejection.reasons[item.payload?['clientRef']];
          if (reason == null) {
            dequeue(item.id);
          } else {
            _refused.add(item.id);
            markFailed(item.id, reason);
          }
        }
      } catch (e) {
        for (final item in chunk) {
          markFailed(item.id, _reasonOf(e), countAttempt: _isRefusal(e));
        }
      }

      state = state.copyWith(
        currentProgress: state.totalInBatch == 0
            ? 100
            : ((state.completedInBatch / state.totalInBatch) * 100).round(),
      );
    }
  }

  /// Whether the server looked at the work and said no.
  static bool _isRefusal(Object error) {
    if (error is! DioException) return false;
    final status = error.response?.statusCode ?? 0;
    return status >= 400 && status < 500 && !const {401, 429}.contains(status);
  }

  /// What the Sync Monitor shows; never the technical text of an exception.
  static String _reasonOf(Object error) {
    if (error is StateError) return error.message;
    if (error is DioException) {
      final status = error.response?.statusCode;
      if (status == null) return 'No connection to the server.';
      if (status == 401) return 'Sign in again to send this.';
      final data = error.response?.data;
      final message = data is Map ? data['message'] : null;
      if (status < 500 && message is String) return message;
    }
    return 'Could not be sent. Try again.';
  }

  Future<void> _syncBatch(
    SyncItemModule module,
    List<Map<String, dynamic>> payloads,
  ) async {
    if (payloads.isEmpty) return;
    switch (module) {
      case SyncItemModule.attendance:
        // An app updated from the legacy timestamp-only "signature" must
        // migrate its already-bound handset key before queued signed punches
        // are replayed. This also covers a user whose first post-update punch
        // was captured while offline.
        final prepared = await sl<AttendanceRepository>()
            .prepareDeviceSigning();
        prepared.fold<void>(
          (failure) => throw StateError(failure.message),
          (_) {},
        );
        await sl<AttendanceRemoteDataSource>().syncPunches(payloads);
      case SyncItemModule.visits:
        // Idempotent replay via clientRef (POST /visits/sync)
        await sl<VisitsRemoteDataSource>().syncActions(payloads);
      case SyncItemModule.tracking:
        // Background location pings — idempotent on clientRef.
        await sl<TrackingRemoteDataSource>().sendPingBatch(payloads);
      case SyncItemModule.faults:
        // Idempotent replay via clientRef (POST /faults/sync)
        await sl<FaultsRemoteDataSource>().syncActions(payloads);
      case SyncItemModule.leads:
        // Offline lead captures (POST /leads/sync); leadNumber dedupes.
        await sl<LeadsRemoteDataSource>().syncLeads(payloads);
      // Remaining modules gain client sync flows in a later phase
      case SyncItemModule.documents:
      case SyncItemModule.profile:
        return;
    }
  }
}
