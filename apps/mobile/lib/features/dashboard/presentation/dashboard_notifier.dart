import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/auth/session_epoch.dart';
import '../../../core/navigation/nav_destinations.dart';
import '../../../core/network/connectivity_provider.dart';
import '../../../core/sync/sync_provider.dart';
import '../../../core/sync/sync_state.dart';
import '../../../injection_container.dart';
import '../../attendance/domain/repositories/attendance_repository.dart';
import '../../attendance/presentation/check_in/last_punch_provider.dart';
import '../../auth/domain/repositories/auth_repository.dart';
import '../../geofences/domain/repositories/geofence_repository.dart';
import '../data/models/dashboard_summary_model.dart';
import '../domain/repositories/dashboard_repository.dart';
import 'dashboard_state.dart';

// ─────────────────────────────────────────────────────────────────────────────
// DASHBOARD NOTIFIER  (DASHBOARD_SPEC.md §4)
// ─────────────────────────────────────────────────────────────────────────────
//
// Composes the Home-screen state from three live sources:
//   1. GET /api/v1/dashboard/summary  (user, attendance hero, KPIs, feed)
//   2. connectivityProvider           (online/offline banner)
//   3. syncProvider                   (pending-sync bar)
// Quick actions are role-gated on the client — they map to fixed routes and
// carry no server data.

final dashboardNotifierProvider =
    NotifierProvider<DashboardNotifier, DashboardState>(DashboardNotifier.new);

class DashboardNotifier extends Notifier<DashboardState> {
  DashboardRepository get _repo => sl<DashboardRepository>();

  @override
  DashboardState build() {
    ref.watch(sessionEpochProvider);
    // React to connectivity + sync changes without a full reload.
    ref.listen(connectivityProvider, (_, next) {
      state = state.copyWith(isOnline: next.isOnline);
    });
    ref.listen(syncProvider, (_, next) {
      state = state.copyWith(syncInfo: _mapSync(next));
    });
    reloadAfterSync(ref, {
      SyncItemModule.attendance,
      SyncItemModule.faults,
      SyncItemModule.visits,
    }, load);
    ref.listen(lastPunchProvider, (_, punch) {
      final hero = state.attendanceHero;
      if (punch == null || hero == null) return;
      state = state.copyWith(attendanceHero: _withPunch(hero, punch));
    });
    return const DashboardState(isLoading: true);
  }

  /// Whose check-in rules and zones were already fetched.
  String? _preparedFor;

  /// Fetches what a check-in without a connection needs, so that it also works
  /// for somebody who has not opened Attendance yet. The answers are kept by
  /// the network layer.
  Future<void> _prepareOfflineCheckIn(String userId) async {
    // Each time: it says whether a shift is open, so which button to offer.
    await sl<AttendanceRepository>().getToday();
    if (_preparedFor == userId) return;
    final policy = await sl<AttendanceRepository>().getPolicy();
    final zones = await sl<GeofenceRepository>().getGeofences();
    if (policy.isRight() && zones.isRight()) _preparedFor = userId;
  }

  // ── Load ───────────────────────────────────────────────────────────────────

  Future<void> load() async {
    // Placeholders only for the first load: a reload keeps what is shown.
    state = state.copyWith(isLoading: state.user == null, errorMessage: null);

    // Cached user carries role + attendance-enabled flags the dashboard summary
    // does not, used to gate admin-only quick actions (e.g. Geofences).
    final cached = await sl<AuthRepository>().getCachedUser();
    final user = cached.fold((_) => null, (u) => u);
    final isAdmin =
        user != null &&
        AppUserRoleX.fromRoleCode(user.role) == AppUserRole.admin;
    final attendanceEnabled = user?.isAttendanceEnabled ?? false;

    final result = await _repo.getSummary();

    result.fold(
      (failure) {
        // Keep any previously loaded content on a network failure — the offline
        // banner (driven by connectivityProvider) already explains the state.
        state = state.copyWith(isLoading: false, errorMessage: failure.message);
      },
      (summary) {
        var hero = _mapAttendance(summary.attendance);
        final punch = ref.read(lastPunchProvider);
        if (punch != null) {
          // Saved answers and waiting punches: the server does not know yet.
          final behind =
              !ref.read(isOnlineProvider) ||
              ref
                  .read(syncProvider)
                  .queue
                  .any(
                    (i) =>
                        i.module == SyncItemModule.attendance && !i.isFailed,
                  );
          if (behind) {
            hero = _withPunch(hero, punch);
          } else {
            ref.read(lastPunchProvider.notifier).state = null;
          }
        }
        state = state.copyWith(
          isLoading: false,
          user: _mapUser(summary.user),
          attendanceHero: hero,
          kpiCards: _mapKpis(summary.kpiCards),
          quickActions: _buildQuickActions(
            summary,
            isAdmin: isAdmin,
            attendanceEnabled: attendanceEnabled,
          ),
          activityFeed: _mapActivity(summary.activityFeed),
          unreadNotifications: summary.unreadNotifications,
          errorMessage: null,
        );
        if (attendanceEnabled) {
          unawaited(_prepareOfflineCheckIn(summary.user.userId));
        }
      },
    );

    // Fold in the current connectivity + sync snapshots.
    state = state.copyWith(
      isOnline: ref.read(connectivityProvider).isOnline,
      syncInfo: _mapSync(ref.read(syncProvider)),
    );
  }

  // ── Refresh ────────────────────────────────────────────────────────────────

  Future<void> refresh() async {
    if (state.isRefreshing) return;
    state = state.copyWith(isRefreshing: true, errorMessage: null);
    await load();
    state = state.copyWith(isRefreshing: false);
  }

  /// Manually flush the offline sync queue ("Sync Now" button).
  Future<void> syncNow() async {
    await ref.read(syncProvider.notifier).syncNow();
  }

  // ── Mappers ──────────────────────────────────────────────────────────────

  DashboardUserInfo _mapUser(DashboardUserModel u) {
    final initials = _initials(u.firstName, u.lastName);
    return DashboardUserInfo(
      userId: u.userId,
      firstName: u.firstName,
      lastName: u.lastName,
      role: u.role,
      department: u.department ?? '',
      avatarUrl: u.avatarUrl,
      initials: initials,
      isManager: u.isManager,
    );
  }

  /// The worked time of the day is left out: only the server knows it.
  AttendanceHeroData _withPunch(AttendanceHeroData hero, LastPunch punch) =>
      hero.copyWith(
        status: punch.checkedOutAt == null
            ? AttendanceHeroStatus.working
            : AttendanceHeroStatus.checkedOut,
        checkInTime: punch.checkedInAt,
        checkOutTime: punch.checkedOutAt,
        workingDuration: null,
      );

  AttendanceHeroData _mapAttendance(DashboardAttendanceModel a) {
    final status = switch (a.status) {
      'working' => AttendanceHeroStatus.working,
      'checkedOut' => AttendanceHeroStatus.checkedOut,
      'notCheckedIn' => AttendanceHeroStatus.notCheckedIn,
      'absent' => AttendanceHeroStatus.absent,
      _ => AttendanceHeroStatus.noShift,
    };

    final worked = a.workedMinutes != null
        ? Duration(minutes: a.workedMinutes!)
        : null;

    // Progress across the shift = elapsed worked / total shift minutes.
    double? progress;
    if (a.workedMinutes != null &&
        a.totalShiftMinutes != null &&
        a.totalShiftMinutes! > 0) {
      progress = (a.workedMinutes! / a.totalShiftMinutes!).clamp(0.0, 1.0);
    }

    return AttendanceHeroData(
      status: status,
      checkInTime: a.checkInTime,
      checkOutTime: a.checkOutTime,
      shiftName: a.shiftName,
      shiftStart: a.shiftStart,
      shiftEnd: a.shiftEnd,
      totalShiftMinutes: a.totalShiftMinutes,
      gracePeriodMinutes: a.gracePeriodMinutes,
      progressFraction: progress,
      workingDuration: worked,
      totalOvertime: a.overtimeMinutes > 0
          ? _fmtMinutes(a.overtimeMinutes)
          : null,
      isLate: a.isLate,
      minutesLate: a.minutesLate,
      isOnTime: !a.isLate,
    );
  }

  static String _fmtMinutes(int minutes) {
    final h = minutes ~/ 60;
    final m = minutes % 60;
    return h > 0 ? '${h}h ${m}m' : '${m}m';
  }

  List<KpiCard> _mapKpis(List<DashboardKpiModel> cards) {
    return cards
        .map(
          (c) => KpiCard(
            id: c.id,
            title: c.title,
            primaryValue: c.primaryValue,
            label: c.label,
            iconName: c.iconName,
            secondaryLabel: c.secondaryLabel,
            severity: switch (c.severity) {
              'critical' => KpiCardSeverity.critical,
              'warning' => KpiCardSeverity.warning,
              _ => KpiCardSeverity.normal,
            },
            route: c.route,
          ),
        )
        .toList();
  }

  List<ActivityFeedItem> _mapActivity(List<DashboardActivityModel> items) {
    return items
        .map(
          (i) => ActivityFeedItem(
            id: i.id,
            type: _activityType(i.type),
            title: i.title,
            subtitle: i.subtitle,
            timestamp: i.timestamp,
            route: i.route,
          ),
        )
        .toList();
  }

  ActivityType _activityType(String type) {
    return switch (type) {
      'checkIn' => ActivityType.checkIn,
      'checkOut' => ActivityType.checkOut,
      'faultCreated' => ActivityType.faultCreated,
      'faultAssigned' => ActivityType.faultAssigned,
      'faultResolved' => ActivityType.faultResolved,
      'faultOverdue' => ActivityType.faultOverdue,
      'leadCreated' => ActivityType.leadCreated,
      'leadUpdated' => ActivityType.leadUpdated,
      'leadWon' => ActivityType.leadWon,
      'visitLogged' => ActivityType.visitLogged,
      'syncCompleted' => ActivityType.syncCompleted,
      _ => ActivityType.notification,
    };
  }

  /// Role-gated quick actions. The server does not send these; they are fixed
  /// routes shown based on the user's role and current attendance state.
  List<QuickAction> _buildQuickActions(
    DashboardSummaryModel summary, {
    bool isAdmin = false,
    bool attendanceEnabled = false,
  }) {
    final actions = <QuickAction>[];

    // Admins with the attendance module enabled get a fast path to geofence
    // setup — they configure zones, they don't clock in.
    if (isAdmin && attendanceEnabled) {
      actions.add(
        const QuickAction(
          id: 'geofence',
          label: 'Geofences',
          iconName: 'add_location_alt',
          route: '/geofences',
          isHighlighted: true,
        ),
      );
    }

    // Workforce management shortcuts. These are the screens an admin opens
    // most, and the drawer is two taps away; the tiles make them one.
    if (isAdmin) {
      actions.addAll(const [
        QuickAction(
          id: 'employees',
          label: 'Employees',
          iconName: 'badge',
          route: '/employees',
        ),
        QuickAction(
          id: 'attendance-admin',
          label: 'Attendance',
          iconName: 'fact_check',
          route: '/attendance-admin',
        ),
        QuickAction(
          id: 'devices-admin',
          label: 'Devices',
          iconName: 'smartphone',
          route: '/devices',
        ),
        QuickAction(
          id: 'customers',
          label: 'Customers',
          iconName: 'groups',
          route: '/customers',
        ),
      ]);
    }

    // No Check In / Check Out tile here: the Attendance Hero Card sits directly
    // above this grid on the same screen and already exposes check-in,
    // check-out, break and resume. A tile duplicating it just competed with the
    // hero's primary button.

    actions.add(
      const QuickAction(
        id: 'fault',
        label: 'Report Fault',
        iconName: 'report_problem',
        route: '/faults/new',
      ),
    );

    // No visit tile: field staff cannot create visits, and the ones planned for
    // them are on the Visits tab right below.

    actions.add(
      const QuickAction(
        id: 'network-map',
        label: 'Network Map',
        iconName: 'share_location',
        route: '/network-map',
      ),
    );

    return actions;
  }

  SyncInfo _mapSync(SyncState s) {
    final status = switch (s.status) {
      SyncQueueStatus.syncing => SyncStatus.syncing,
      SyncQueueStatus.pending => SyncStatus.pendingItems,
      SyncQueueStatus.completed => SyncStatus.allSynced,
      SyncQueueStatus.failed => SyncStatus.failed,
      SyncQueueStatus.conflict => SyncStatus.pendingItems,
      SyncQueueStatus.idle => SyncStatus.idle,
    };
    return SyncInfo(
      status: status,
      pendingCount: s.pendingCount,
      lastSyncTime: s.lastSyncedAt,
      errorMessage: s.lastErrorMessage,
    );
  }

  String _initials(String first, String last) {
    final f = first.isNotEmpty ? first[0] : '';
    final l = last.isNotEmpty ? last[0] : '';
    final combined = '$f$l'.trim();
    return combined.isEmpty ? '?' : combined.toUpperCase();
  }

  // ── Navigation helpers ─────────────────────────────────────────────────────

  void goToProfile(BuildContext context) {
    context.push('/profile');
  }

  void goToAttendance(BuildContext context) {
    context.go('/attendance');
  }

  void goToAttendanceHistory(BuildContext context) {
    context.push('/attendance/history');
  }

  void goToCorrection(BuildContext context) {
    context.push('/attendance/correction');
  }

  void goToTeam(BuildContext context) {
    context.push('/team');
  }

  Future<void> onKpiCardTap(BuildContext context, KpiCard card) async {
    final route = card.route;
    if (route != null && route.isNotEmpty) {
      await context.push(route);
      await refresh();
    }
  }

  /// The counters reload on the way back: a fault reported there counts here.
  Future<void> onQuickActionTap(
    BuildContext context,
    QuickAction action,
  ) async {
    await context.push(action.route);
    await refresh();
  }

  void onActivityItemTap(BuildContext context, ActivityFeedItem item) {
    final route = item.route;
    if (route != null && route.isNotEmpty) {
      context.push(route);
    }
  }

  /// The bell counts again on the way back, when some have been read.
  Future<void> openNotifications(BuildContext context) async {
    await context.push('/notifications');
    await refresh();
  }

  Future<void> goToActivityFeed(BuildContext context) =>
      openNotifications(context);
}
