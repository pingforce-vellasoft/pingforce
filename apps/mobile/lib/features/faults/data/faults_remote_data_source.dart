import 'dart:typed_data';

import 'package:dio/dio.dart';

import '../../../core/sync/sync_rejection.dart';
import '../presentation/create_attempt_state.dart';
import '../presentation/fault_state.dart';

/// Remote datasource for the faults module (3.3 API.md).
/// Maps API fault rows onto the presentation [FaultSummary] model.
abstract class FaultsRemoteDataSource {
  Future<List<FaultSummary>> fetchFaults();

  Future<FaultDetail> fetchFaultDetail(String id);

  /// Applies a lifecycle transition. [clientRef] makes the write idempotent so
  /// an offline replay cannot double-apply it.
  Future<void> updateStatus(
    String id,
    FaultStatus status, {
    String? notes,
    String? clientRef,
  });

  Future<FaultSummary> createFault({
    required String faultNumber,
    required String title,
    required String description,
    required FaultPriority priority,
    String? customerId,
  });

  /// Replays queued offline actions (POST /faults/sync).
  Future<void> syncActions(List<Map<String, dynamic>> actions);

  /// Records one field attempt (POST /faults/:id/attempts). Idempotent on
  /// the request's clientRef.
  Future<void> createAttempt(String faultId, CreateAttemptRequest request);

  /// Attaches evidence to a fault. Internal by default — resolution photos are
  /// work records, and only what staff explicitly flag reaches the customer.
  Future<void> uploadAttachment(
    String faultId,
    String filePath, {
    bool isCustomerVisible = false,
  });

  /// The bytes behind one of [FaultDetail.attachmentUrls]. Downloads need the
  /// login, so an image widget cannot load the address by itself.
  Future<Uint8List> downloadAttachment(String url);
}

class FaultsRemoteDataSourceImpl implements FaultsRemoteDataSource {
  FaultsRemoteDataSourceImpl({required this.dio});

  final Dio dio;

  @override
  Future<List<FaultSummary>> fetchFaults() async {
    final response = await dio.get(
      '/api/v1/faults/assigned',
      queryParameters: {'take': 50},
    );

    // Assigned faults currently return a bare list; accepting an envelope keeps
    // the client compatible when server-side total-count paging is introduced.
    final data = response.data;
    final rows = switch (data) {
      List<dynamic> list => list,
      Map<String, dynamic> map =>
        (map['items'] ?? map['data']) as List<dynamic>? ?? const [],
      _ => const <dynamic>[],
    };

    return rows
        .whereType<Map<String, dynamic>>()
        .map(_mapFault)
        .toList(growable: false);
  }

  @override
  Future<FaultDetail> fetchFaultDetail(String id) async {
    final attachments = _fetchAttachmentUrls(id);
    final response = await dio.get<Map<String, dynamic>>('/api/v1/faults/$id');
    final json = response.data ?? const <String, dynamic>{};

    return FaultDetail(
      summary: _mapFault(json),
      attempts: _mapAttempts(json['faultAttempts']),
      timeline: _mapTimeline(json['faultTimelines']),
      customerPhone: json['customer']?['phone'] as String?,
      customerEmail: json['customer']?['email'] as String?,
      siteAddress: json['customer']?['address'] as String?,
      attachmentUrls: await attachments,
    );
  }

  /// Empty when the list cannot be read: the fault itself still opens.
  Future<List<String>> _fetchAttachmentUrls(String id) async {
    try {
      final response = await dio.get<List<dynamic>>(
        '/api/v1/files',
        queryParameters: {'entityType': 'FAULT', 'entityId': id},
      );
      return (response.data ?? const [])
          .whereType<Map<String, dynamic>>()
          .map((file) => file['fileUrl'])
          .whereType<String>()
          .toList(growable: false);
    } catch (_) {
      return const [];
    }
  }

  @override
  Future<Uint8List> downloadAttachment(String url) async {
    final response = await dio.get<List<int>>(
      url,
      options: Options(responseType: ResponseType.bytes),
    );
    return Uint8List.fromList(response.data ?? const []);
  }

  @override
  Future<void> updateStatus(
    String id,
    FaultStatus status, {
    String? notes,
    String? clientRef,
  }) async {
    final payload = <String, dynamic>{'status': status.wireValue};
    if (notes != null && notes.isNotEmpty) payload['notes'] = notes;
    if (clientRef != null) payload['clientRef'] = clientRef;
    await dio.patch<dynamic>('/api/v1/faults/$id/status', data: payload);
  }

  @override
  Future<FaultSummary> createFault({
    required String faultNumber,
    required String title,
    required String description,
    required FaultPriority priority,
    String? customerId,
  }) async {
    final payload = <String, dynamic>{
      'faultNumber': faultNumber,
      'title': title,
      'description': description,
      'priority': priority.wireValue,
      'assignToSelf': true,
    };
    if (customerId != null) payload['customerId'] = customerId;
    final response = await dio.post<Map<String, dynamic>>(
      '/api/v1/faults',
      data: payload,
    );
    return _mapFault(response.data ?? const <String, dynamic>{});
  }

  @override
  Future<void> syncActions(List<Map<String, dynamic>> actions) async {
    final response = await dio.post<dynamic>(
      '/api/v1/faults/sync',
      data: {'actions': actions},
    );
    SyncRejection.check(response.data);
  }

  @override
  Future<void> uploadAttachment(
    String faultId,
    String filePath, {
    bool isCustomerVisible = false,
  }) async {
    final form = FormData.fromMap({
      'file': await MultipartFile.fromFile(filePath),
      'entityType': 'FAULT',
      'entityId': faultId,
      'isCustomerVisible': isCustomerVisible.toString(),
    });
    await dio.post<dynamic>('/api/v1/files/upload', data: form);
  }

  @override
  Future<void> createAttempt(
    String faultId,
    CreateAttemptRequest request,
  ) async {
    await dio.post<dynamic>(
      '/api/v1/faults/$faultId/attempts',
      data: request.toJson(),
    );
  }

  /// Attempt rows, oldest first (attemptNumber ascending from the API).
  List<FaultAttempt> _mapAttempts(dynamic raw) {
    if (raw is! List) return const [];
    return raw
        .whereType<Map<String, dynamic>>()
        .map((a) {
          final profile = a['technician']?['profile'];
          final name = [
            profile?['firstName'],
            profile?['lastName'],
          ].whereType<String>().where((s) => s.isNotEmpty).join(' ');
          final lat = (a['latitude'] as num?)?.toDouble();
          final lng = (a['longitude'] as num?)?.toDouble();
          return FaultAttempt(
            id: (a['id'] ?? '') as String,
            attemptNumber: '${a['attemptNumber'] ?? ''}',
            startTime:
                DateTime.tryParse(
                  (a['startedAt'] ?? '') as String,
                )?.toLocal() ??
                DateTime.now(),
            endTime: DateTime.tryParse(
              (a['endedAt'] ?? '') as String,
            )?.toLocal(),
            technicianName: name.isEmpty ? 'Technician' : name,
            workNotes: a['workNotes'] as String?,
            outcome: (a['outcome'] ?? '') as String,
            gpsLocation: lat != null && lng != null
                ? '${lat.toStringAsFixed(5)}, ${lng.toStringAsFixed(5)}'
                : null,
          );
        })
        .toList(growable: false);
  }

  /// Fault timeline rows, newest first, rendered as lifecycle events.
  List<FaultTimelineEvent> _mapTimeline(dynamic raw) {
    if (raw is! List) return const [];
    return raw
        .whereType<Map<String, dynamic>>()
        .map(
          (e) => FaultTimelineEvent(
            id: (e['id'] ?? '') as String,
            timestamp:
                DateTime.tryParse((e['createdAt'] ?? '') as String) ??
                DateTime.now(),
            eventType: 'status_change',
            description: (e['notes'] ?? '') as String,
            toValue: e['status'] as String?,
          ),
        )
        .toList(growable: false);
  }

  FaultSummary _mapFault(Map<String, dynamic> json) {
    return FaultSummary(
      id: json['id'] as String,
      faultNumber: (json['faultNumber'] ?? '') as String,
      title: (json['title'] ?? '') as String,
      description: (json['description'] ?? '') as String,
      status: _mapStatus(json['status'] as String?),
      priority: _mapPriority(json['priority'] as String?),
      customerName: (json['customer']?['name'] ?? '') as String,
      siteName: (json['customer']?['address'] ?? '') as String? ?? '',
      createdAt: DateTime.parse(json['createdAt'] as String),
      dueAt: json['slaDeadline'] != null
          ? DateTime.parse(json['slaDeadline'] as String)
          : null,
      assigneeName: _assigneeName(json['assignedToUser']),
    );
  }

  String? _assigneeName(dynamic user) {
    if (user is! Map<String, dynamic>) return null;
    final profile = user['profile'];
    if (profile is Map<String, dynamic>) {
      final first = profile['firstName'] ?? '';
      final last = profile['lastName'] ?? '';
      final name = '$first $last'.trim();
      if (name.isNotEmpty) return name;
    }
    return user['email'] as String?;
  }

  FaultStatus _mapStatus(String? raw) => switch (raw) {
    'ASSIGNED' => FaultStatus.assigned,
    'IN_PROGRESS' => FaultStatus.inProgress,
    'ON_HOLD' => FaultStatus.onHold,
    'RESOLVED' => FaultStatus.resolved,
    'REOPENED' => FaultStatus.reopened,
    'CLOSED' => FaultStatus.closed,
    _ => FaultStatus.open,
  };

  FaultPriority _mapPriority(String? raw) => switch (raw) {
    'CRITICAL' => FaultPriority.critical,
    'HIGH' => FaultPriority.high,
    'LOW' => FaultPriority.low,
    _ => FaultPriority.medium,
  };
}
