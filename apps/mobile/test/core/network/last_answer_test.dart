import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hive_flutter/hive_flutter.dart';
import 'package:mobile/core/auth/auth_session.dart';
import 'package:mobile/core/network/last_answer_interceptor.dart';
import 'package:mobile/core/network/token_interceptor.dart';

class _Server implements HttpClientAdapter {
  bool reachable = true;
  int status = 200;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    if (!reachable) {
      throw DioException.connectionError(
        requestOptions: options,
        reason: 'offline',
      );
    }
    return ResponseBody.fromString(
      jsonEncode({'name': 'Site'}),
      status,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

const _visits = '/api/v1/visits/assigned';
const _today = '/api/v1/attendance/today';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  Hive.init(Directory.systemTemp.createTempSync('pingforce_test').path);
  // The test binding answers every real request with 400; let them fail.
  HttpOverrides.global = null;
  const storage = FlutterSecureStorage();
  late _Server server;

  Dio client() => Dio(BaseOptions(baseUrl: 'https://api.test'))
    ..httpClientAdapter = server
    ..interceptors.add(LastAnswerInterceptor(storage));

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    server = _Server();
  });

  test('the last answer is used without a connection, after a restart', () async {
    await client().get<dynamic>(_visits);
    server.reachable = false;
    final answer = await client().get<dynamic>(_visits);
    expect(answer.data, {'name': 'Site'});
  });

  test('a refusal from the server is not replaced', () async {
    await client().get<dynamic>(_visits);
    server.status = 403;
    expect(client().get<dynamic>(_visits), throwsA(isA<DioException>()));
  });

  test('attendance of another day is not used', () async {
    await storage.write(
      key: 'last_answer:$_today',
      value: jsonEncode({'day': '2020-01-01', 'data': <String, dynamic>{}}),
    );
    server.reachable = false;
    expect(client().get<dynamic>(_today), throwsA(isA<DioException>()));
  });

  test('nothing is left after the session ends', () async {
    await client().get<dynamic>(_visits);
    await LastAnswerInterceptor.clear(storage);
    expect(await storage.readAll(), isEmpty);
  });

  test('an answer that needed a renewed login is remembered too', () async {
    FlutterSecureStorage.setMockInitialValues({
      'jwt_token': 'old',
      'refresh_token': 'r1',
    });
    final backend = await HttpServer.bind('127.0.0.1', 0);
    backend.listen((request) {
      final renewing = request.uri.path == '/api/v1/auth/refresh';
      final known =
          request.headers.value('authorization') == 'Bearer new' || renewing;
      request.response
        ..statusCode = known ? 200 : 401
        ..headers.contentType = ContentType.json
        ..write(
          jsonEncode(
            renewing
                ? {'access_token': 'new', 'refresh_token': 'r2'}
                : {'name': 'Site'},
          ),
        )
        ..close();
    });
    final url = 'http://127.0.0.1:${backend.port}';
    await (Dio(BaseOptions(baseUrl: url))
          ..interceptors.add(
            TokenInterceptor(secureStorage: storage, baseUrl: url),
          )
          ..interceptors.add(LastAnswerInterceptor(storage)))
        .get<dynamic>(_visits);
    await backend.close(force: true);

    server.reachable = false;
    final answer = await client().get<dynamic>(_visits);
    expect(answer.data, {'name': 'Site'});
  });

  test('losing the connection while renewing keeps the session', () async {
    FlutterSecureStorage.setMockInitialValues({
      'jwt_token': 'old',
      'refresh_token': 'still good',
    });
    AuthSession.instance.isAuthenticated = true;
    server.status = 401;
    final dio = Dio(BaseOptions(baseUrl: 'https://api.test'))
      ..httpClientAdapter = server
      // Nothing listens there, so the renewal cannot reach a server.
      ..interceptors.add(
        TokenInterceptor(secureStorage: storage, baseUrl: 'http://127.0.0.1:1'),
      );
    await expectLater(
      dio.get<dynamic>(_visits),
      throwsA(isA<DioException>()),
    );
    expect(await storage.read(key: 'refresh_token'), 'still good');
    expect(AuthSession.instance.isAuthenticated, isTrue);
    AuthSession.instance.isAuthenticated = false;
  });
}
