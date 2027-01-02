import 'dart:async';

import 'package:dartz/dartz.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart';

import 'package:local_auth/local_auth.dart';

import '../../../../core/auth/session_epoch.dart';
import '../../../../core/auth/auth_session.dart';
import '../../../../core/error/failures.dart';
import '../../../../core/hardware/background_location_permission.dart';
import '../../../../core/hardware/device_identity.dart';
import '../../../../core/hardware/device_signing_key.dart';
import '../../../../core/navigation/nav_destinations.dart';
import '../../../../core/network/connectivity_provider.dart';
import '../../../../core/sync/sync_provider.dart';
import '../../../../core/sync/sync_state.dart';
import '../../../../injection_container.dart';
import '../../../geofences/domain/entities/geofence.dart';
import '../../../geofences/domain/repositories/geofence_repository.dart';
import '../../../tracking/presentation/tracking_notifier.dart';
import '../../../../core/usecases/usecase.dart';
import '../../domain/usecases/get_today_query.dart';
import '../../domain/repositories/attendance_repository.dart';
import '../../domain/usecases/punch_command.dart' as punch_uc;
import 'check_in_state.dart';
import 'last_punch_provider.dart';

// ─────────────────────────────────────────────────────────────────────────────
// CHECK-IN NOTIFIER  (CHECKIN_FLOW_SPEC.md §6 state machine)
//
// Drives the attendance screen through S1..S14. GPS permission, position
// acquisition, mock-location detection (geolocator) and the punch API call
// (PunchCommand via get_it) use the tenant's live attendance policy.
// ─────────────────────────────────────────────────────────────────────────────

final checkInNotifierProvider = NotifierProvider<CheckInNotifier, CheckInState>(
  CheckInNotifier.new,
);

class CheckInNotifier extends Notifier<CheckInState> {
  @override
  CheckInState build() {
    ref.watch(sessionEpochProvider);
    // A queued punch reached the server, or was refused: show what it says now.
    ref.listen(
      syncProvider.select(
        (s) => s.queue
            .where((i) => i.module == SyncItemModule.attendance && !i.isFailed)
            .length,
      ),
      (previous, next) {
        final sent = next < (previous ?? 0);
        if (!sent || !AuthSession.instance.isAuthenticated) return;
        unawaited(refreshToday().then((_) => recheckLocation()));
      },
    );
    return const CheckInState();
  }

  /// Whether the signed-in account is a field role subject to background
  /// tracking. Office roles (manager, admin) check in but are neither prompted
  /// for background location nor tracked. Single gate for both the permission
  /// request and starting the tracking service.
  bool get _isFieldRole =>
      AppUserRoleX.fromRoleCode(AuthSession.instance.roleCode).isFieldRole;

  // ── S1: initialise policy + GPS ────────────────────────────────────────────

  Future<void> initialise() async {
    state = const CheckInState(status: CheckInScreenStatus.initializing);

    final policyResult = await sl<AttendanceRepository>().getPolicy();
    final loadedPolicy = policyResult.fold<TenantCheckInPolicy?>(
      (_) => null,
      (policy) => TenantCheckInPolicy(
        gpsRequired: policy.gpsRequired,
        geofenceEnabled: policy.geofenceEnabled,
        geofencePolicy: policy.geofencePolicy,
        biometricRequired: policy.biometricRequired,
        allowLowAccuracy: policy.allowLowAccuracy,
        accuracyThresholdMeters: policy.accuracyThresholdMeters,
        allowOfflineCheckIn: policy.allowOfflineCheckIn,
        checkInMethods: policy.checkInMethods,
        mockLocationPolicy: policy.mockLocationPolicy,
      ),
    );
    final policy = loadedPolicy ?? const TenantCheckInPolicy();

    state = state.copyWith(
      policy: policy,
      // Shift and break scheduling are intentionally not part of attendance.
      shift: null,
      isOnline: ref.read(isOnlineProvider),
    );

    var registered = true;
    if (ref.read(isOnlineProvider)) {
      final prepared = await sl<AttendanceRepository>().prepareDeviceSigning();
      registered = !_isUntrustedDeviceFailure(prepared);
    }

    // Restore any open session BEFORE acquiring GPS. Attendance state lives on
    // the server, not in this notifier — without this, re-opening the screen
    // (or restarting the app) showed a fresh check-in page to someone who was
    // already checked in, and let them open a second session.
    await ref.read(syncProvider.notifier).restored;
    await refreshToday();

    // Already on duty: the location check ends in "ready to check in" and would
    // take the Check Out button away. Check-out reads its own location.
    if (state.status == CheckInScreenStatus.alreadyCheckedIn) return;

    // Say so now, not after a day of check-ins that will all be refused.
    if (!registered) return _showUntrustedDevice();

    await _acquireGps();
  }

  /// Loads today's snapshot and rehydrates the active session.
  ///
  /// Offline this is the last answer of the day. Punches still waiting in the
  /// queue are added on top, so a restart does not offer the wrong button.
  Future<void> refreshToday() async {
    final result = await sl<GetTodayQuery>()(NoParams());

    // Snapshot unavailable (offline, server error): leave existing state
    // untouched rather than wrongly clearing an active session.
    final today = result.fold<AttendanceToday?>((_) => null, (t) => t);
    if (today == null) return;

    final remote = _afterWaitingPunches(today.activeSession);

    if (remote == null) {
      // Server says no open session: the day is done (or never started).
      state = state.copyWith(
        today: today,
        activeSession: null,
        status: CheckInScreenStatus.readyToCheckIn,
        buttonMode: CheckInButtonMode.enabledNormal,
      );
      return;
    }

    // Re-resolve the check-in geofence from the coordinates the punch was
    // recorded at. On a cold start `state.activeSession` is null, so carrying
    // the id forward from it loses the zone — and `_isInsideCheckInFence`
    // treats a null id as "any fence will do", quietly turning the
    // same-location check-out rule off for the rest of the session.
    var geofenceId = state.activeSession?.checkInGeofenceId;
    var geofenceName = state.activeSession?.checkInGeofenceName;
    if (geofenceId == null &&
        remote.checkInLatitude != null &&
        remote.checkInLongitude != null) {
      final fence = await _fenceContaining(
        remote.checkInLatitude!,
        remote.checkInLongitude!,
      );
      geofenceId = fence?.id;
      geofenceName = fence?.name;
    }

    state = state.copyWith(
      today: today,
      activeSession: ActiveSession(
        sessionId: remote.id,
        checkInTime: remote.punchIn,
        shiftName: state.shift?.shiftName ?? 'Attendance',
        checkInGeofenceId: geofenceId,
        checkInGeofenceName: geofenceName,
      ),
      status: CheckInScreenStatus.alreadyCheckedIn,
      buttonMode: CheckInButtonMode.alreadyCheckedIn,
    );

    // Resume background tracking for field roles — a restarted app must
    // not silently stop tracking an on-shift operator.
    if (_isFieldRole) {
      unawaited(ref.read(trackingProvider.notifier).start(remote.id));
    }
  }

  ActiveSessionInfo? _afterWaitingPunches(ActiveSessionInfo? open) {
    var session = open;
    for (final punch in ref.read(syncProvider.notifier).waitingPunches) {
      // Punches queued by an older app version do not say which they are.
      final action = punch.payload?['action'];
      final isCheckOut = action == null
          ? session != null
          : action == 'CHECK_OUT';
      session = isCheckOut
          ? null
          : ActiveSessionInfo(
              id: punch.id,
              punchIn: punch.queuedAt.toLocal(),
              sessionStatus: 'CHECKED_IN',
              checkInLatitude: (punch.payload?['latitude'] as num?)?.toDouble(),
              checkInLongitude: (punch.payload?['longitude'] as num?)
                  ?.toDouble(),
            );
    }
    return session;
  }

  /// The tenant geofence containing the given point, or null if none does.
  Future<Geofence?> _fenceContaining(double latitude, double longitude) async {
    final result = await sl<GeofenceRepository>().getGeofences();
    final fences = result.getOrElse(() => const <Geofence>[]);

    final point = LatLng(latitude, longitude);
    const distance = Distance();

    for (final fence in fences) {
      final center = LatLng(fence.latitude, fence.longitude);
      if (distance.as(LengthUnit.Meter, point, center) <= fence.radiusMeters) {
        return fence;
      }
    }
    return null;
  }

  /// Looks at the location again, e.g. after the employee walked into the zone.
  /// Leaves a punch in progress and an open session alone.
  Future<void> recheckLocation() async {
    const waiting = {
      CheckInScreenStatus.readyToCheckIn,
      CheckInScreenStatus.outsideGeofence,
      CheckInScreenStatus.geofenceNotConfigured,
      CheckInScreenStatus.gpsPoor,
      CheckInScreenStatus.gpsPermissionRequired,
      CheckInScreenStatus.mockLocationDetected,
      CheckInScreenStatus.error,
    };
    if (!waiting.contains(state.status)) return;
    // Another place does not help an unregistered phone.
    if (state.errorCode == 'UNTRUSTED_DEVICE') return;
    state = state.copyWith(
      isMockLocationDetected: false,
      errorMessage: null,
      errorCode: null,
    );
    await _acquireGps();
  }

  Future<void> _acquireGps() async {
    // Permission flow (S8)
    var permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) {
      permission = await Geolocator.requestPermission();
    }
    if (permission == LocationPermission.denied ||
        permission == LocationPermission.deniedForever) {
      state = state.copyWith(
        status: CheckInScreenStatus.gpsPermissionRequired,
        buttonMode: CheckInButtonMode.disabled,
      );
      return;
    }

    // S2: acquiring
    state = state.copyWith(
      status: CheckInScreenStatus.gpsAcquiring,
      buttonMode: CheckInButtonMode.loading,
    );

    try {
      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 20),
        ),
      );

      final location = GpsLocation(
        latitude: position.latitude,
        longitude: position.longitude,
        accuracyMeters: position.accuracy,
        timestamp: position.timestamp,
        isMockLocation: position.isMocked,
        altitude: position.altitude,
        speed: position.speed,
      );

      // S14: mock location hard block
      if (location.isMockLocation &&
          (state.policy?.mockLocationPolicy ?? 'BLOCK') == 'BLOCK') {
        state = state.copyWith(
          location: location,
          isMockLocationDetected: true,
          status: CheckInScreenStatus.mockLocationDetected,
          buttonMode: CheckInButtonMode.disabled,
        );
        return;
      }

      final accuracyLevel = _classifyAccuracy(position.accuracy);
      final threshold = state.policy?.accuracyThresholdMeters ?? 50.0;

      // S3: poor accuracy
      if (position.accuracy > threshold &&
          !(state.policy?.allowLowAccuracy ?? false)) {
        state = state.copyWith(
          location: location,
          gpsAccuracy: accuracyLevel,
          status: CheckInScreenStatus.gpsPoor,
          buttonMode: CheckInButtonMode.disabled,
        );
        return;
      }

      if (state.policy?.geofenceEnabled ?? true) {
        // Fetch tenant geofences (admin-configured) and evaluate containment.
        await _evaluateGeofence(location, accuracyLevel);
      } else {
        state = state.copyWith(
          location: location,
          gpsAccuracy: accuracyLevel,
          geofence: null,
          geofenceStatus: GeofenceStatus.inside,
          status: CheckInScreenStatus.readyToCheckIn,
          buttonMode: (state.policy?.biometricRequired ?? false)
              ? CheckInButtonMode.enabledBiometric
              : CheckInButtonMode.enabledNormal,
        );
      }
    } catch (_) {
      state = state.copyWith(
        status: CheckInScreenStatus.error,
        buttonMode: CheckInButtonMode.error,
        errorMessage: 'Could not determine your location. Try again.',
        errorCode: 'GPS_TIMEOUT',
      );
    }
  }

  GpsAccuracyLevel _classifyAccuracy(double meters) {
    if (meters < 10) return GpsAccuracyLevel.excellent;
    if (meters < 25) return GpsAccuracyLevel.good;
    if (meters < 50) return GpsAccuracyLevel.fair;
    return GpsAccuracyLevel.poor;
  }

  // ── Geofence evaluation (Feature: 3-part geofenced check-in) ────────────────
  //
  // 1. No geofence configured by tenant  → notConfigured (ask admin to set up).
  // 2. Configured but user is outside     → outsideGeofence (name the zone).
  // 3. Configured and user is inside       → readyToCheckIn (biometric unlock
  //    is then required in onCheckInTap before the punch is submitted).
  Future<void> _evaluateGeofence(
    GpsLocation location,
    GpsAccuracyLevel accuracyLevel,
  ) async {
    final userPoint = LatLng(location.latitude, location.longitude);

    final result = await sl<GeofenceRepository>().getGeofences();

    // Not loaded is not the same as not set up: an admin cannot help here.
    if (result.isLeft()) {
      state = state.copyWith(
        location: location,
        gpsAccuracy: accuracyLevel,
        status: CheckInScreenStatus.error,
        buttonMode: CheckInButtonMode.error,
        errorMessage: ref.read(isOnlineProvider)
            ? 'Could not load your check-in zone. Try again.'
            : 'Your check-in zone is not on this phone yet. Connect to the '
                  'internet once, then try again.',
        errorCode: 'ZONE_NOT_LOADED',
      );
      return;
    }

    final fences = result.getOrElse(() => const <Geofence>[]);

    // State 1 — tenant has not configured any geofence / go-location yet.
    if (fences.isEmpty) {
      state = state.copyWith(
        location: location,
        gpsAccuracy: accuracyLevel,
        geofence: null,
        geofenceStatus: GeofenceStatus.notConfigured,
        nearestGeofenceName: null,
        status: CheckInScreenStatus.geofenceNotConfigured,
        buttonMode: CheckInButtonMode.disabled,
      );
      return;
    }

    // Find the containing fence, else the nearest one (for the message).
    const distance = Distance();
    Geofence? containing;
    Geofence? nearest;
    double nearestGap = double.infinity; // metres outside the nearest boundary

    for (final fence in fences) {
      final center = LatLng(fence.latitude, fence.longitude);
      final metres = distance.as(LengthUnit.Meter, userPoint, center);
      final gap = metres - fence.radiusMeters;
      if (gap <= 0) {
        containing = fence;
        break;
      }
      if (gap < nearestGap) {
        nearestGap = gap;
        nearest = fence;
      }
    }

    // State 2 — configured, but the employee is outside every zone.
    if (containing == null &&
        (state.policy?.geofencePolicy ?? 'BLOCK') == 'BLOCK') {
      final fence = nearest!;
      state = state.copyWith(
        location: location,
        gpsAccuracy: accuracyLevel,
        geofence: GeofenceInfo(
          id: fence.id,
          name: fence.name,
          center: LatLng(fence.latitude, fence.longitude),
          radiusMeters: fence.radiusMeters.toDouble(),
          status: GeofenceStatus.outside,
          distanceToFence: nearestGap,
        ),
        geofenceStatus: GeofenceStatus.outside,
        nearestGeofenceName: fence.name,
        status: CheckInScreenStatus.outsideGeofence,
        buttonMode: CheckInButtonMode.disabled,
      );
      return;
    }

    // State 3 — inside the zone, or outside under a WARN/ALLOW policy.
    final selectedFence = containing ?? nearest;
    state = state.copyWith(
      location: location,
      gpsAccuracy: accuracyLevel,
      geofence: selectedFence == null
          ? null
          : GeofenceInfo(
              id: selectedFence.id,
              name: selectedFence.name,
              center: LatLng(selectedFence.latitude, selectedFence.longitude),
              radiusMeters: selectedFence.radiusMeters.toDouble(),
              status: containing == null
                  ? GeofenceStatus.outside
                  : GeofenceStatus.inside,
            ),
      geofenceStatus: containing == null
          ? GeofenceStatus.outside
          : GeofenceStatus.inside,
      nearestGeofenceName: selectedFence?.name,
      status: CheckInScreenStatus.readyToCheckIn,
      buttonMode: (state.policy?.biometricRequired ?? false)
          ? CheckInButtonMode.enabledBiometric
          : CheckInButtonMode.enabledNormal,
    );
  }

  // ── S11/S12: submit check-in ───────────────────────────────────────────────

  Future<void> onCheckInTap(BuildContext context) async {
    if (state.isCheckInBlocked ||
        state.status == CheckInScreenStatus.submitting) {
      return;
    }

    // Nothing to send yet: the button tries the failed step again.
    if (state.status == CheckInScreenStatus.error &&
        const {'ZONE_NOT_LOADED', 'GPS_TIMEOUT'}.contains(state.errorCode)) {
      return recheckLocation();
    }

    if (state.errorCode == 'UNTRUSTED_DEVICE') return initialise();

    final location = state.location;
    if (location == null) {
      state = state.copyWith(
        status: CheckInScreenStatus.error,
        buttonMode: CheckInButtonMode.error,
        errorMessage: 'Location unavailable. Try again.',
      );
      return;
    }

    final biometricVerified = state.policy?.biometricRequired ?? false;
    if (biometricVerified && !await _verifyBiometric()) return;

    // Background-tracking consent gate — field roles only. Field staff move
    // between sites and are tracked while on shift; office roles (manager,
    // admin) may still punch attendance but must never be prompted for
    // background location or tracked. Check-in starts the location foreground
    // service, so for field roles this is the in-context moment Play wants the
    // "Allow all the time" request made — behind our prominent disclosure.
    // Declining does not block check-in; only durable background route tracking
    // is unavailable. Also ensures the Android 13+ notification grant the
    // service needs.
    if (_isFieldRole) {
      await BackgroundLocationPermission.ensureNotifications();
      if (!context.mounted) return;
      await BackgroundLocationPermission.ensure(context);
    }

    state = state.copyWith(
      status: CheckInScreenStatus.submitting,
      buttonMode: CheckInButtonMode.submitting,
    );

    // Offline path (OFFLINE_SYNC.md §6): no connectivity → save locally,
    // queue for sync, and show optimistic success flagged as offline.
    if (!ref.read(isOnlineProvider)) {
      if (!(state.policy?.allowOfflineCheckIn ?? true)) {
        state = state.copyWith(
          status: CheckInScreenStatus.error,
          buttonMode: CheckInButtonMode.error,
          errorMessage: 'Offline attendance is disabled by your organization.',
        );
        return;
      }
      await _enqueueOfflinePunch(location, biometricVerified, 'CHECK_IN');
      _notePunch(DateTime.now());
      // Track the on-shift operator even for an offline check-in — pings buffer
      // in the sync queue and upload on reconnect.
      final offlineSessionId = state.activeSession?.sessionId;
      if (offlineSessionId != null && _isFieldRole) {
        unawaited(ref.read(trackingProvider.notifier).start(offlineSessionId));
      }
      return;
    }

    // Real punch via the clean-architecture data layer. The repository signs
    // the exact timestamp/location/policy evidence with this device's key.
    final params = punch_uc.PunchParams(
      latitude: location.latitude,
      longitude: location.longitude,
      accuracy: location.accuracyMeters,
      isMockLocation: location.isMockLocation,
      biometricVerified: biometricVerified,
    );

    final result = await sl<punch_uc.PunchCommand>()(params);

    // A device-trust failure used to trigger a silent re-register + retry. That
    // was the client half of self-service rebinding: any handset could claim
    // the employee's binding on a failed punch and immediately punch from it.
    // Binding now happens once at onboarding, and moving it needs an
    // admin-approved change request — so an untrusted device is surfaced to the
    // employee, never resolved behind their back.
    if (result.isLeft() && _isUntrustedDeviceFailure(result)) {
      _showUntrustedDevice();
      return;
    }

    // No work location assigned. Unlike standing outside a geofence, this is
    // not something the employee can walk off — retrying or moving will fail
    // identically until an admin assigns them a geofence, so the message says
    // that rather than implying a location problem.
    if (result.isLeft() && _isNoGeofenceAssignedFailure(result)) {
      state = state.copyWith(
        status: CheckInScreenStatus.error,
        buttonMode: CheckInButtonMode.error,
        errorMessage:
            'No work location is assigned to your account, so attendance '
            'cannot be recorded. Ask your administrator to assign you to a '
            'geofence.',
        errorCode: 'GEOFENCE-001',
      );
      return;
    }

    result.fold(
      (failure) {
        state = state.copyWith(
          status: CheckInScreenStatus.error,
          buttonMode: CheckInButtonMode.error,
          errorMessage: failure.message,
        );
      },
      (session) {
        // The punch endpoint toggles: a returned session carrying a punchOut
        // is a check-OUT, not a check-in. Treat it as a completed session so
        // the UI clears the active session and stops tracking instead of
        // faking a fresh check-in.
        if (session.punchOut != null) {
          _notePunch(session.punchIn, out: session.punchOut);
          state = state.copyWith(
            status: CheckInScreenStatus.readyToCheckIn,
            buttonMode: CheckInButtonMode.enabledNormal,
            activeSession: null,
          );
          unawaited(ref.read(trackingProvider.notifier).stop());
          // Pull the closed session into today's history and totals.
          unawaited(refreshToday());
          return;
        }

        _notePunch(session.punchIn);
        state = state.copyWith(
          status: CheckInScreenStatus.success,
          buttonMode: CheckInButtonMode.success,
          showSuccessOverlay: true,
          checkInResult: CheckInResult(
            attendanceId: session.id,
            checkInTime: session.punchIn,
            shiftName: state.shift?.shiftName ?? 'Attendance',
            branchName: 'Main Branch',
            isOffline: !state.isOnline,
          ),
          activeSession: ActiveSession(
            sessionId: session.id,
            checkInTime: session.punchIn,
            shiftName: state.shift?.shiftName ?? 'Attendance',
            checkInGeofenceId: state.geofence?.id,
            checkInGeofenceName: state.geofence?.name,
          ),
        );
        // Begin background location tracking for the on-shift operator —
        // field roles only. Office roles punch in without being tracked.
        if (_isFieldRole) {
          unawaited(ref.read(trackingProvider.notifier).start(session.id));
        }
        unawaited(refreshToday());
      },
    );
  }

  void _showUntrustedDevice() {
    state = state.copyWith(
      status: CheckInScreenStatus.error,
      buttonMode: CheckInButtonMode.error,
      errorMessage:
          'This phone is not registered for your attendance. This also happens '
          'after the app was installed again. Ask your administrator for a '
          'device change.',
      // The screen keys the "Request device change" action off this code —
      // matching the message text would break on any wording change.
      errorCode: 'UNTRUSTED_DEVICE',
    );
  }

  /// True when the punch was refused because this handset is not the one bound
  /// to the account — the API returns errorCode `UNTRUSTED_DEVICE` (or
  /// `DEVICE-007` when nothing is bound at all), which the repository maps to
  /// [UntrustedDeviceFailure]. The message check is a fallback for failures
  /// raised outside that mapping. Resolving it needs an admin-approved device
  /// change; the client must never re-bind on its own.
  bool _isUntrustedDeviceFailure(Either<Failure, dynamic> result) {
    return result.fold(
      (failure) =>
          failure is UntrustedDeviceFailure ||
          failure.message.toLowerCase().contains('untrusted device'),
      (_) => false,
    );
  }

  /// True when the punch was refused because the employee holds no geofence
  /// assignment at all — API errorCode `GEOFENCE-001`, mapped by the
  /// repository to [NoGeofenceAssignedFailure]. Only an admin can resolve it,
  /// so the screen must not suggest moving closer to a zone.
  bool _isNoGeofenceAssignedFailure(Either<Failure, dynamic> result) {
    return result.fold(
      (failure) => failure is NoGeofenceAssignedFailure,
      (_) => false,
    );
  }

  /// Prompts fingerprint / face authentication. Returns true only on success.
  /// On failure or unavailable hardware the screen returns to its ready state
  /// with an error message so the user can retry.
  Future<bool> _verifyBiometric() async {
    state = state.copyWith(isProcessingBiometric: true, errorMessage: null);
    try {
      final localAuth = sl<LocalAuthentication>();
      final canCheck =
          await localAuth.canCheckBiometrics ||
          await localAuth.isDeviceSupported();
      if (!canCheck) {
        state = state.copyWith(
          isProcessingBiometric: false,
          status: CheckInScreenStatus.error,
          buttonMode: CheckInButtonMode.error,
          errorMessage: 'Biometrics unavailable on this device.',
        );
        return false;
      }

      final didAuth = await localAuth.authenticate(
        localizedReason: 'Verify your identity to check in',
        options: const AuthenticationOptions(stickyAuth: true),
      );

      if (didAuth) {
        state = state.copyWith(isProcessingBiometric: false);
        return true;
      }

      state = state.copyWith(
        isProcessingBiometric: false,
        status: CheckInScreenStatus.readyToCheckIn,
        buttonMode: CheckInButtonMode.enabledBiometric,
        errorMessage: 'Identity not verified. Try again.',
      );
      return false;
    } catch (_) {
      state = state.copyWith(
        isProcessingBiometric: false,
        status: CheckInScreenStatus.readyToCheckIn,
        buttonMode: CheckInButtonMode.enabledBiometric,
        errorMessage: 'Biometric verification failed. Try again.',
      );
      return false;
    }
  }

  /// LOCAL_SAVE → QUEUE CREATED (OFFLINE_SYNC.md §6): stores the punch in the
  /// Hive-backed sync queue; SyncNotifier drains it when connectivity returns.
  Future<void> _enqueueOfflinePunch(
    GpsLocation location,
    bool biometricVerified,
    String action,
  ) async {
    final now = DateTime.now().toUtc();
    final clientRef = 'punch-${now.microsecondsSinceEpoch}';
    final deviceId = await sl<DeviceIdentity>().getOrCreate();
    final signature = await sl<DeviceSigningKey>().signPunch(
      deviceId: deviceId,
      timestamp: now,
      latitude: location.latitude,
      longitude: location.longitude,
      accuracy: location.accuracyMeters,
      isMockLocation: location.isMockLocation,
      biometricVerified: biometricVerified,
      clientRef: clientRef,
    );

    ref
        .read(syncProvider.notifier)
        .enqueue(
          SyncQueueItem(
            id: clientRef,
            module: SyncItemModule.attendance,
            entityId: clientRef,
            operationType: 'create',
            description: 'Offline attendance punch',
            queuedAt: now,
            payload: {
              'clientRef': clientRef,
              'deviceId': deviceId,
              'latitude': location.latitude,
              'longitude': location.longitude,
              'accuracy': location.accuracyMeters,
              'isMockLocation': location.isMockLocation,
              'biometricVerified': biometricVerified,
              'signature': signature,
              'timestamp': now.toIso8601String(),
              // Without it the server can only guess from the open session.
              'action': action,
            },
          ),
        );

    state = state.copyWith(
      status: CheckInScreenStatus.success,
      buttonMode: CheckInButtonMode.success,
      showSuccessOverlay: true,
      checkInResult: CheckInResult(
        attendanceId: clientRef,
        checkInTime: now.toLocal(),
        shiftName: state.shift?.shiftName ?? 'Attendance',
        branchName: 'Main Branch',
        isOffline: true,
      ),
      activeSession: ActiveSession(
        sessionId: clientRef,
        checkInTime: now.toLocal(),
        shiftName: state.shift?.shiftName ?? 'Attendance',
        checkInGeofenceId: state.geofence?.id,
        checkInGeofenceName: state.geofence?.name,
      ),
    );
  }

  /// Lets Home show the punch even when it cannot ask the server.
  void _notePunch(DateTime checkedInAt, {DateTime? out}) {
    ref.read(lastPunchProvider.notifier).state = LastPunch(
      checkedInAt: checkedInAt,
      checkedOutAt: out,
    );
  }

  void dismissSuccess() {
    state = state.copyWith(
      showSuccessOverlay: false,
      status: CheckInScreenStatus.alreadyCheckedIn,
      buttonMode: CheckInButtonMode.alreadyCheckedIn,
    );
  }

  // ── S6: active session actions ─────────────────────────────────────────────

  /// Check-out must happen inside the SAME geofence the employee checked in
  /// from. If they have drifted out of that zone the punch is refused with a
  /// message naming the zone — the only override is admin force-checkout from
  /// the tenant portal (POST /attendance/manual-checkout).
  Future<void> initiateCheckOut() async {
    final session = state.activeSession;
    if (session == null || state.isCheckingOut) return;

    state = state.copyWith(isCheckingOut: true, checkOutError: null);

    // Re-acquire the current position for the check-out punch.
    final location = await _readCurrentLocation();
    if (location == null) {
      state = state.copyWith(
        isCheckingOut: false,
        checkOutError: 'Could not determine your location. Try again.',
      );
      return;
    }

    // Mock-location hard block on check-out too.
    if (location.isMockLocation &&
        (state.policy?.mockLocationPolicy ?? 'BLOCK') == 'BLOCK') {
      state = state.copyWith(
        isCheckingOut: false,
        checkOutError: 'Simulated location detected. Check-out blocked.',
      );
      return;
    }

    // Same-location rule: verify still inside the check-in geofence.
    final inside =
        !(state.policy?.geofenceEnabled ?? true) ||
        await _isInsideCheckInFence(session, location);
    if (!inside) {
      final zone = session.checkInGeofenceName;
      final removed = await _isCheckInFenceRemoved(session);
      state = state.copyWith(
        isCheckingOut: false,
        checkOutError: removed
            ? '"${zone ?? 'Your check-in location'}" is no longer one of your '
                  'work locations. Ask your admin to check you out from the '
                  'tenant portal.'
            : zone != null
            ? 'You must be inside "$zone" (where you checked in) to check '
                  'out. If you are working off-site, ask your admin to check '
                  'you out from the tenant portal.'
            : 'You must be at your check-in location to check out. Otherwise '
                  'ask your admin to check you out from the tenant portal.',
      );
      return;
    }

    final biometricVerified = state.policy?.biometricRequired ?? false;
    if (biometricVerified && !await _verifyBiometric()) {
      state = state.copyWith(isCheckingOut: false);
      return;
    }

    // Offline check-out → queue the punch.
    if (!ref.read(isOnlineProvider)) {
      if (!(state.policy?.allowOfflineCheckIn ?? true)) {
        state = state.copyWith(
          isCheckingOut: false,
          checkOutError: 'Offline attendance is disabled by your organization.',
        );
        return;
      }
      await _enqueueOfflinePunch(location, biometricVerified, 'CHECK_OUT');
      _notePunch(session.checkInTime, out: DateTime.now());
      // The queue helper announces a check-in; this was a check-out.
      state = state.copyWith(
        isCheckingOut: false,
        activeSession: null,
        showSuccessOverlay: false,
        status: CheckInScreenStatus.readyToCheckIn,
        buttonMode: CheckInButtonMode.enabledNormal,
      );
      unawaited(ref.read(trackingProvider.notifier).stop());
      return;
    }

    final params = punch_uc.PunchParams(
      latitude: location.latitude,
      longitude: location.longitude,
      accuracy: location.accuracyMeters,
      isMockLocation: location.isMockLocation,
      biometricVerified: biometricVerified,
    );
    final result = await sl<punch_uc.PunchCommand>()(params);

    result.fold(
      (failure) => state = state.copyWith(
        isCheckingOut: false,
        checkOutError: failure.message,
      ),
      (_) {
        _notePunch(session.checkInTime, out: DateTime.now());
        state = state.copyWith(
          isCheckingOut: false,
          activeSession: null,
          status: CheckInScreenStatus.readyToCheckIn,
          buttonMode: CheckInButtonMode.enabledNormal,
        );
        unawaited(ref.read(trackingProvider.notifier).stop());
      },
    );

    // Show the finished session, and where the employee is now: the next
    // check-in starts from this page.
    if (result.isRight()) {
      await refreshToday();
      await recheckLocation();
    }
  }

  /// Whether an admin took the check-in location away during the shift: moving
  /// closer cannot help then.
  Future<bool> _isCheckInFenceRemoved(ActiveSession session) async {
    final fenceId = session.checkInGeofenceId;
    if (fenceId == null || fenceId.isEmpty) return false;
    final result = await sl<GeofenceRepository>().getGeofences();
    return result.fold(
      (_) => false,
      (fences) => fences.every((f) => f.id != fenceId),
    );
  }

  /// Re-evaluates the tenant geofences and returns whether [location] is inside
  /// the specific zone the session was checked in from (falls back to any zone
  /// when the check-in fence id is unknown, e.g. an offline check-in).
  Future<bool> _isInsideCheckInFence(
    ActiveSession session,
    GpsLocation location,
  ) async {
    final result = await sl<GeofenceRepository>().getGeofences();
    final fences = result.getOrElse(() => const <Geofence>[]);
    if (fences.isEmpty) return false;

    final userPoint = LatLng(location.latitude, location.longitude);
    const distance = Distance();
    final fenceId = session.checkInGeofenceId;

    for (final fence in fences) {
      if (fenceId != null && fenceId.isNotEmpty && fence.id != fenceId) {
        continue;
      }
      final center = LatLng(fence.latitude, fence.longitude);
      final metres = distance.as(LengthUnit.Meter, userPoint, center);
      if (metres - fence.radiusMeters <= 0) return true;
    }
    return false;
  }

  /// Reads the current GPS position, mapped to [GpsLocation]. Returns null on
  /// permission denial or timeout.
  Future<GpsLocation?> _readCurrentLocation() async {
    var permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) {
      permission = await Geolocator.requestPermission();
    }
    if (permission == LocationPermission.denied ||
        permission == LocationPermission.deniedForever) {
      return null;
    }
    try {
      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 20),
        ),
      );
      return GpsLocation(
        latitude: position.latitude,
        longitude: position.longitude,
        accuracyMeters: position.accuracy,
        timestamp: position.timestamp,
        isMockLocation: position.isMocked,
        altitude: position.altitude,
        speed: position.speed,
      );
    } catch (_) {
      return null;
    }
  }
}
