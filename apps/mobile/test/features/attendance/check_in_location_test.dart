import 'dart:io';

import 'package:dartz/dartz.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:geolocator/geolocator.dart';
import 'package:hive_flutter/hive_flutter.dart';
import 'package:mobile/core/auth/auth_session.dart';
import 'package:mobile/core/error/failures.dart';
import 'package:mobile/core/network/connectivity_provider.dart';
import 'package:mobile/core/sync/sync_provider.dart';
import 'package:mobile/core/sync/sync_state.dart';
import 'package:mobile/features/attendance/domain/entities/attendance_policy.dart';
import 'package:mobile/features/attendance/domain/repositories/attendance_repository.dart';
import 'package:mobile/features/attendance/domain/usecases/get_today_query.dart';
import 'package:mobile/features/attendance/presentation/check_in/check_in_notifier.dart';
import 'package:mobile/features/attendance/presentation/check_in/check_in_state.dart';
import 'package:mobile/features/geofences/domain/entities/geofence.dart';
import 'package:mobile/features/geofences/domain/repositories/geofence_repository.dart';
import 'package:mobile/injection_container.dart';

class _Gps extends GeolocatorPlatform {
  double latitude = 13.61;

  @override
  Future<LocationPermission> checkPermission() async =>
      LocationPermission.whileInUse;

  @override
  Future<Position> getCurrentPosition({
    LocationSettings? locationSettings,
  }) async => Position(
    latitude: latitude,
    longitude: 79.41,
    timestamp: DateTime.now(),
    accuracy: 5,
    altitude: 0,
    altitudeAccuracy: 0,
    heading: 0,
    headingAccuracy: 0,
    speed: 0,
    speedAccuracy: 0,
  );
}

class _Attendance implements AttendanceRepository {
  ActiveSessionInfo? open;
  bool registered = true;

  @override
  Future<Either<Failure, AttendancePolicy>> getPolicy() async => const Right(
    AttendancePolicy(
      gpsRequired: true,
      geofenceEnabled: true,
      geofencePolicy: 'BLOCK',
      biometricRequired: false,
      allowLowAccuracy: false,
      accuracyThresholdMeters: 50,
      allowOfflineCheckIn: true,
      checkInMethods: ['GPS'],
      mockLocationPolicy: 'BLOCK',
    ),
  );

  @override
  Future<Either<Failure, void>> prepareDeviceSigning() async => registered
      ? const Right(null)
      : const Left(UntrustedDeviceFailure('other key'));

  @override
  Future<Either<Failure, AttendanceToday>> getToday() async =>
      Right(AttendanceToday(date: DateTime(2027), activeSession: open));

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Fences implements GeofenceRepository {
  bool reachable = true;
  List<Geofence> assigned = _zones;

  @override
  Future<Either<Failure, List<Geofence>>> getGeofences() async =>
      reachable ? Right(assigned) : const Left(ServerFailure('offline'));

  static const _zones = [
    Geofence(
      id: 'g1',
      name: 'Site',
      latitude: 13.61,
      longitude: 79.41,
      radiusMeters: 150,
    ),
  ];

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Context extends Fake implements BuildContext {}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  Hive.init(Directory.systemTemp.createTempSync('pingforce_test').path);
  late _Gps gps;
  late _Attendance attendance;
  late _Fences fences;
  late ProviderContainer container;

  setUp(() async {
    await sl.reset();
    gps = _Gps();
    GeolocatorPlatform.instance = gps;
    attendance = _Attendance();
    sl.registerSingleton<AttendanceRepository>(attendance);
    sl.registerSingleton<GetTodayQuery>(GetTodayQuery(attendance));
    fences = _Fences();
    sl.registerSingleton<GeofenceRepository>(fences);
    // An office role, so that no background tracking starts.
    AuthSession.instance.roleCode = 'ADMIN_MANAGER';
    container = ProviderContainer(
      overrides: [isOnlineProvider.overrideWithValue(true)],
    );
  });
  tearDown(() async {
    container.dispose();
    await sl.reset();
  });

  test('walking into the zone is noticed on the next check', () async {
    final notifier = container.read(checkInNotifierProvider.notifier);
    gps.latitude = 17.38;
    await notifier.initialise();
    expect(
      container.read(checkInNotifierProvider).status,
      CheckInScreenStatus.outsideGeofence,
    );

    gps.latitude = 13.61;
    await notifier.recheckLocation();
    expect(
      container.read(checkInNotifierProvider).status,
      CheckInScreenStatus.readyToCheckIn,
    );
  });

  test('a zone that cannot be loaded is not "not set up"', () async {
    final notifier = container.read(checkInNotifierProvider.notifier);
    fences.reachable = false;
    await notifier.initialise();
    expect(
      container.read(checkInNotifierProvider).errorCode,
      'ZONE_NOT_LOADED',
    );

    // The button looks again; it must not send a check-in without a zone.
    fences.reachable = true;
    await notifier.onCheckInTap(_Context());
    expect(
      container.read(checkInNotifierProvider).status,
      CheckInScreenStatus.readyToCheckIn,
    );
  });

  test('an unregistered phone is told before the first check-in', () async {
    final notifier = container.read(checkInNotifierProvider.notifier);
    attendance.registered = false;
    await notifier.initialise();
    await notifier.recheckLocation();
    final state = container.read(checkInNotifierProvider);
    expect(state.errorCode, 'UNTRUSTED_DEVICE');
    expect(state.errorMessage, contains('not registered'));

    attendance.registered = true;
    await notifier.onCheckInTap(_Context());
    expect(
      container.read(checkInNotifierProvider).status,
      CheckInScreenStatus.readyToCheckIn,
    );
  });

  test('an open session still offers check-out after a restart', () async {
    attendance.open = ActiveSessionInfo(
      id: 's1',
      punchIn: DateTime(2027),
      sessionStatus: 'CHECKED_IN',
      checkInLatitude: 13.61,
      checkInLongitude: 79.41,
    );
    final notifier = container.read(checkInNotifierProvider.notifier);
    await notifier.initialise();
    await notifier.recheckLocation();
    final state = container.read(checkInNotifierProvider);
    expect(state.status, CheckInScreenStatus.alreadyCheckedIn);
    expect(state.activeSession?.checkInGeofenceId, 'g1');
  });

  test('a site taken away during the shift is named as the reason', () async {
    attendance.open = ActiveSessionInfo(
      id: 's1',
      punchIn: DateTime(2027),
      sessionStatus: 'CHECKED_IN',
      checkInLatitude: 13.61,
      checkInLongitude: 79.41,
    );
    final notifier = container.read(checkInNotifierProvider.notifier);
    await notifier.initialise();
    fences.assigned = const [];
    await notifier.initiateCheckOut();
    expect(
      container.read(checkInNotifierProvider).checkOutError,
      startsWith('"Site" is no longer one of your work locations.'),
    );
  });

  test('a check-out still in the queue counts as checked out', () async {
    attendance.open = ActiveSessionInfo(
      id: 's1',
      punchIn: DateTime(2027),
      sessionStatus: 'CHECKED_IN',
      checkInLatitude: 13.61,
      checkInLongitude: 79.41,
    );
    container.dispose();
    container = ProviderContainer(
      overrides: [isOnlineProvider.overrideWithValue(false)],
    );
    SyncQueueItem punch(String id) => SyncQueueItem(
      id: id,
      module: SyncItemModule.attendance,
      entityId: id,
      operationType: 'create',
      description: 'Offline attendance punch',
      queuedAt: DateTime.utc(2027),
      payload: const {'latitude': 13.61, 'longitude': 79.41},
    );
    final sync = container.read(syncProvider.notifier)..enqueue(punch('out'));
    final notifier = container.read(checkInNotifierProvider.notifier);
    await notifier.initialise();
    expect(
      container.read(checkInNotifierProvider).status,
      CheckInScreenStatus.readyToCheckIn,
    );

    // A second check-out does not open a session again.
    sync.enqueue(
      punch('out2').copyWith(payload: const {'action': 'CHECK_OUT'}),
    );
    await notifier.initialise();
    expect(
      container.read(checkInNotifierProvider).status,
      CheckInScreenStatus.readyToCheckIn,
    );

    sync.enqueue(punch('in'));
    await notifier.initialise();
    final state = container.read(checkInNotifierProvider);
    expect(state.status, CheckInScreenStatus.alreadyCheckedIn);
    expect(state.activeSession?.checkInGeofenceId, 'g1');
  });
}
