/// The server took the batch but refused some of its items.
///
/// The sync endpoints answer 200/201 with one result per item, so a refused
/// punch or visit looks like a success unless the results are read.
class SyncRejection implements Exception {
  const SyncRejection(this.reasons);

  /// Reason for each refused item, by its clientRef.
  final Map<String, String> reasons;

  /// Throws when [response], the body of a sync endpoint, has refused items.
  static void check(dynamic response) {
    final results = response is Map ? response['results'] : null;
    if (results is! List) return;
    final reasons = {
      for (final result in results.whereType<Map<dynamic, dynamic>>())
        if (result['status'] == 'FAILED')
          '${result['clientRef']}': '${result['error'] ?? 'Sync failed'}',
    };
    if (reasons.isNotEmpty) throw SyncRejection(reasons);
  }

  @override
  String toString() => reasons.values.join('; ');
}
