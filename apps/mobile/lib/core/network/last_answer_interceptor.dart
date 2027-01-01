import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Remembers the last answer for the screens people need in the field and gives
/// it back when the server cannot be reached, also after an app restart.
///
/// Only a missing connection counts. An answer from the server, even a refusal,
/// is never replaced by an older one.
class LastAnswerInterceptor extends Interceptor {
  LastAnswerInterceptor(this._storage);

  final FlutterSecureStorage _storage;

  static const _prefix = 'last_answer:';

  /// Remembered paths, and whether the answer is only good on the same day:
  /// yesterday's open shift must not look like today's.
  static const _paths = {
    '/api/v1/attendance/today': true,
    '/api/v1/dashboard/summary': true,
    '/api/v1/attendance/policy': false,
    '/api/v1/attendance/geofence': false,
    '/api/v1/visits/assigned': false,
    '/api/v1/faults/assigned': false,
  };

  /// Must run wherever a session ends: the next person on this phone must not
  /// see these answers.
  static Future<void> clear(FlutterSecureStorage storage) async {
    for (final path in _paths.keys) {
      await storage.delete(key: '$_prefix$path');
    }
  }

  static String _today() => DateTime.now().toIso8601String().substring(0, 10);

  bool _remembers(RequestOptions request) =>
      request.method == 'GET' && _paths.containsKey(request.path);

  @override
  Future<void> onResponse(
    Response<dynamic> response,
    ResponseInterceptorHandler handler,
  ) async {
    final request = response.requestOptions;
    if (response.statusCode == 200 && _remembers(request)) {
      try {
        await _storage.write(
          key: '$_prefix${request.path}',
          value: jsonEncode({'day': _today(), 'data': response.data}),
        );
      } catch (_) {
        // Only offline use suffers; this answer is still good.
      }
    }
    handler.next(response);
  }

  @override
  Future<void> onError(
    DioException err,
    ErrorInterceptorHandler handler,
  ) async {
    final request = err.requestOptions;
    if (err.response != null ||
        err.type == DioExceptionType.cancel ||
        !_remembers(request)) {
      return handler.next(err);
    }
    try {
      final raw = await _storage.read(key: '$_prefix${request.path}');
      if (raw != null) {
        final saved = jsonDecode(raw) as Map<String, dynamic>;
        if (!_paths[request.path]! || saved['day'] == _today()) {
          return handler.resolve(
            Response<dynamic>(
              requestOptions: request,
              statusCode: 200,
              data: saved['data'],
            ),
          );
        }
      }
    } catch (_) {
      // Unreadable: report the connection error as usual.
    }
    handler.next(err);
  }
}
