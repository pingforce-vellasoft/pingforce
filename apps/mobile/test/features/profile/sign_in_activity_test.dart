import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/features/profile/data/profile_remote_data_source.dart';
import 'package:mobile/features/profile/presentation/active_sessions_screen.dart';
import 'package:mobile/features/profile/presentation/login_history_screen.dart';
import 'package:mobile/features/profile/presentation/profile_models.dart';
import 'package:mobile/injection_container.dart';

const _app = 'Dart/3.13 (dart:io)';
const _chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) '
    'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const _ip = '203.0.113.7';

String _token(String sid) {
  String part(Object o) => base64Url.encode(utf8.encode(jsonEncode(o)));
  return '${part({'alg': 'none'})}.${part({'sid': sid})}.x'.replaceAll('=', '');
}

/// P2-AUTH-07 and P2-AUTH-08 on the phone.
void main() {
  // A sign-in from today, sent by the API in UTC.
  final now = DateTime.now();
  final signedInAt = DateTime(now.year, now.month, now.day, 9, 3);
  final revoked = <String>[];

  setUp(() async {
    await sl.reset();
    revoked.clear();
    FlutterSecureStorage.setMockInitialValues({'jwt_token': _token('phone')});
    sl.registerSingleton<FlutterSecureStorage>(const FlutterSecureStorage());
    final at = signedInAt.toUtc().toIso8601String();
    final dio = Dio()
      ..interceptors.add(
        InterceptorsWrapper(
          onRequest: (o, h) {
            Object? data;
            if (o.path.endsWith('/auth/login-history')) {
              data = {
                'total': 2,
                'items': [
                  {
                    'id': '1',
                    'outcome': 'SUCCESS',
                    'authMethod': 'PASSWORD',
                    'ipAddress': _ip,
                    'userAgent': _app,
                    'createdAt': at,
                  },
                  {
                    'id': '2',
                    'outcome': 'PORTAL_RESTRICTED',
                    'authMethod': 'PASSWORD',
                    'ipAddress': _ip,
                    'userAgent': _chrome,
                    'createdAt': at,
                  },
                ],
              };
            } else if (o.path.endsWith('/auth/sessions')) {
              data = [
                for (final (id, ua) in [('phone', _app), ('web', _chrome)])
                  {
                    'id': id,
                    'ip': _ip,
                    'userAgent': ua,
                    'lastActivityAt': at,
                  },
              ];
            } else {
              revoked.add(o.path);
            }
            h.resolve(
              Response(requestOptions: o, statusCode: 200, data: data),
            );
          },
        ),
      );
    sl.registerSingleton<ProfileRemoteDataSource>(
      ProfileRemoteDataSourceImpl(dio: dio),
    );
  });
  tearDown(() => sl.reset());

  Future<void> show(WidgetTester tester, Widget screen) async {
    await tester.pumpWidget(ProviderScope(child: MaterialApp(home: screen)));
    await tester.pumpAndSettle();
  }

  testWidgets('login history shows device and local time, not the IP', (
    tester,
  ) async {
    await show(tester, const LoginHistoryScreen());
    expect(find.text('Successful sign-in'), findsOneWidget);
    expect(find.text('Failed attempt'), findsOneWidget);
    expect(find.text('PASSWORD · PingForce mobile app'), findsOneWidget);
    expect(find.text('PASSWORD · Chrome on Windows'), findsOneWidget);
    expect(find.text('09:03'), findsNWidgets(2));
    expect(find.textContaining(_ip), findsNothing);
  });

  testWidgets('active sessions mark this phone; only others can be revoked', (
    tester,
  ) async {
    await show(tester, const ActiveSessionsScreen());
    expect(find.text('PingForce mobile app'), findsOneWidget);
    expect(find.text('Chrome on Windows'), findsOneWidget);
    expect(find.text('This device'), findsOneWidget);
    expect(find.textContaining(_ip), findsNothing);

    await tester.tap(find.text('Revoke'));
    await tester.pumpAndSettle();
    expect(revoked, ['/api/v1/auth/sessions/web/revoke']);
    expect(find.text('Chrome on Windows'), findsNothing);
    expect(find.text('PingForce mobile app'), findsOneWidget);
  });

  test('times from the API become local', () async {
    final page = await sl<ProfileRemoteDataSource>().fetchLoginHistory();
    expect(page.items.first.createdAt!.isUtc, isFalse);
    expect(page.items.first.createdAt, signedInAt);
  });

  test('device names', () {
    expect(
      deviceLabelFrom(_chrome.replaceFirst('Safari', 'Safari/1 Edg')),
      'Edge on Windows',
    );
    expect(
      deviceLabelFrom(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) '
        'AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1',
      ),
      'Safari on iPhone',
    );
    expect(deviceLabelFrom(null), 'Unknown device');
  });

  test('an unreadable token marks no device', () {
    expect(sessionIdFromToken(null), isNull);
    expect(sessionIdFromToken('not-a-token'), isNull);
  });
}
