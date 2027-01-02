import 'package:dartz/dartz.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/error/failures.dart';
import 'package:mobile/core/network/connectivity_provider.dart';
import 'package:mobile/core/sync/sync_provider.dart';
import 'package:mobile/core/sync/sync_state.dart';
import 'package:mobile/features/attendance/presentation/check_in/last_punch_provider.dart';
import 'package:mobile/features/auth/domain/repositories/auth_repository.dart';
import 'package:mobile/features/dashboard/data/models/dashboard_summary_model.dart';
import 'package:mobile/features/dashboard/domain/repositories/dashboard_repository.dart';
import 'package:mobile/features/dashboard/presentation/dashboard_notifier.dart';
import 'package:mobile/features/dashboard/presentation/dashboard_state.dart';
import 'package:mobile/injection_container.dart';

/// Always answers what the server knew before the punch.
class _Home implements DashboardRepository {
  @override
  Future<Either<Failure, DashboardSummaryModel>> getSummary() async => Right(
    DashboardSummaryModel(
      user: const DashboardUserModel(
        userId: 'u1',
        firstName: 'A',
        lastName: 'B',
        role: 'EMPLOYEE_FIELD_STAFF',
        department: null,
        avatarUrl: null,
        isManager: false,
      ),
      attendance: DashboardAttendanceModel(
        status: 'checkedOut',
        sessionId: null,
        checkInTime: DateTime(2027, 1, 2, 8),
        checkOutTime: DateTime(2027, 1, 2, 9),
        shiftName: null,
        shiftStart: null,
        shiftEnd: null,
        totalShiftMinutes: null,
        gracePeriodMinutes: null,
        workedMinutes: 60,
        breaksTaken: 0,
        breakMinutes: 0,
        breakStartTime: null,
        overtimeMinutes: 0,
        isLate: false,
        minutesLate: null,
      ),
      kpiCards: const [],
      activityFeed: const [],
      unreadNotifications: 0,
    ),
  );

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Auth implements AuthRepository {
  @override
  dynamic noSuchMethod(Invocation invocation) =>
      invocation.memberName == #getCachedUser
      ? Future.value(const Left<Failure, Never>(CacheFailure('none')))
      : super.noSuchMethod(invocation);
}

class _Queue extends SyncNotifier {
  @override
  SyncState build() => const SyncState();
}

class _Connection extends ConnectivityNotifier {
  @override
  ConnectivityState build() =>
      const ConnectivityState(status: ConnectivityStatus.online);
}

final _online = StateProvider<bool>((_) => false);

void main() {
  test('Home shows a punch the server has not answered yet', () async {
    await sl.reset();
    addTearDown(sl.reset);
    sl.registerSingleton<DashboardRepository>(_Home());
    sl.registerSingleton<AuthRepository>(_Auth());
    final container = ProviderContainer(
      overrides: [
        syncProvider.overrideWith(_Queue.new),
        connectivityProvider.overrideWith(_Connection.new),
        isOnlineProvider.overrideWith((ref) => ref.watch(_online)),
      ],
    );
    addTearDown(container.dispose);
    final home = container.read(dashboardNotifierProvider.notifier);
    AttendanceHeroStatus? shown() =>
        container.read(dashboardNotifierProvider).attendanceHero?.status;
    await home.load();
    expect(shown(), AttendanceHeroStatus.checkedOut);

    final now = DateTime(2027, 1, 2, 10);
    container.read(lastPunchProvider.notifier).state = LastPunch(
      checkedInAt: now,
    );
    await container.pump();
    expect(shown(), AttendanceHeroStatus.working);
    await home.refresh();
    expect(
      shown(),
      AttendanceHeroStatus.working,
      reason: 'the saved answer is older than the punch',
    );

    container.read(_online.notifier).state = true;
    await home.refresh();
    expect(
      shown(),
      AttendanceHeroStatus.checkedOut,
      reason: 'with a connection the server decides',
    );
    expect(container.read(lastPunchProvider), isNull);
  });
}
