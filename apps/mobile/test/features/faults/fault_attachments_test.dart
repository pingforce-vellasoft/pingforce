import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/features/faults/data/faults_remote_data_source.dart';

class _Server implements HttpClientAdapter {
  int filesStatus = 200;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final files = options.path == '/api/v1/files';
    final body = files
        ? [
            {'id': 'a1', 'fileUrl': '/api/v1/files/a1/download'},
          ]
        : {
            'id': 'f1',
            'faultNumber': 'PF-1',
            'title': 'No signal',
            'description': 'Down',
            'status': 'RESOLVED',
            'priority': 'MEDIUM',
            'createdAt': '2027-01-01T09:00:00.000Z',
          };
    return ResponseBody.fromString(
      jsonEncode(body),
      files ? filesStatus : 200,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  late _Server server;
  late FaultsRemoteDataSource source;
  setUp(() {
    server = _Server();
    source = FaultsRemoteDataSourceImpl(
      dio: Dio(BaseOptions(baseUrl: 'https://api.test'))
        ..httpClientAdapter = server,
    );
  });

  test('a fault lists its attachments', () async {
    final fault = await source.fetchFaultDetail('f1');
    expect(fault.attachmentUrls, ['/api/v1/files/a1/download']);
  });

  test('a fault still opens when the attachments cannot be read', () async {
    server.filesStatus = 403;
    final fault = await source.fetchFaultDetail('f1');
    expect(fault.attachmentUrls, isEmpty);
  });
}
