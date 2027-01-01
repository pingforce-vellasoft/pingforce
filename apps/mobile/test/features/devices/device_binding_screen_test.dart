import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mobile/core/auth/auth_session.dart';
import 'package:mobile/core/hardware/device_identity.dart';
import 'package:mobile/core/hardware/device_signing_key.dart';
import 'package:mobile/core/sync/sync_provider.dart';
import 'package:mobile/core/sync/sync_state.dart';
import 'package:mobile/features/devices/data/devices_remote_data_source.dart';
import 'package:mobile/features/devices/presentation/device_binding_screen.dart';
import 'package:mobile/features/profile/data/profile_remote_data_source.dart';
import 'package:mobile/injection_container.dart';

class _Identity implements DeviceIdentity {
  @override
  Future<DeviceFingerprint> fingerprint() async =>
      const DeviceFingerprint(deviceId: 'dev-1', deviceName: 'Test phone');

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Key implements DeviceSigningKey {
  @override
  Future<String> publicKey() async => 'ed25519:key';

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

/// Refuses every registration with [code], or as signed out when it is null,
/// unless it [accepts].
class _Devices implements DevicesRemoteDataSource {
  String? code;
  bool accepts = false;

  @override
  Future<Map<String, dynamic>> bind(DeviceFingerprint f, String key) async {
    if (accepts) return {};
    if (code == null) AuthSession.instance.isAuthenticated = false;
    final request = RequestOptions(path: '/');
    throw DioException(
      requestOptions: request,
      response: Response(
        requestOptions: request,
        statusCode: code == null ? 401 : 409,
        data: {'errorCode': code, 'message': 'This is already bound'},
      ),
    );
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Profile implements ProfileRemoteDataSource {
  int logouts = 0;

  @override
  Future<void> logout() async => logouts++;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Queue extends SyncNotifier {
  int sent = 0;

  @override
  SyncState build() => const SyncState();

  @override
  Future<void> syncNow() async => sent++;
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late _Devices devices;
  late _Profile profile;
  late _Queue queue;

  setUp(() async {
    await sl.reset();
    FlutterSecureStorage.setMockInitialValues({'jwt_token': 'token'});
    devices = _Devices();
    profile = _Profile();
    queue = _Queue();
    sl.registerSingleton<FlutterSecureStorage>(const FlutterSecureStorage());
    sl.registerSingleton<DeviceIdentity>(_Identity());
    sl.registerSingleton<DeviceSigningKey>(_Key());
    sl.registerSingleton<DevicesRemoteDataSource>(devices);
    sl.registerSingleton<ProfileRemoteDataSource>(profile);
    AuthSession.instance.signIn(deviceBound: false, isOnboarded: true);
  });
  tearDown(() => sl.reset());

  Future<void> open(WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [syncProvider.overrideWith(() => queue)],
        child: MaterialApp.router(
          routerConfig: GoRouter(
            routes: [
              GoRoute(path: '/', builder: (_, _) => const DeviceBindingScreen()),
              GoRoute(path: '/home', builder: (_, _) => const Text('Home page')),
              GoRoute(
                path: '/auth/login',
                builder: (_, _) => const Text('Login page'),
              ),
            ],
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  Future<void> tap(WidgetTester tester, String label) async {
    await tester.ensureVisible(find.text(label));
    await tester.tap(find.text(label));
    await tester.pumpAndSettle();
  }

  testWidgets('a registered phone stays registered after a restart', (
    tester,
  ) async {
    const storage = FlutterSecureStorage();
    await storage.write(
      key: 'user_cache',
      value: '{"deviceBound":false,"isOnboarded":true}',
    );
    devices.accepts = true;
    await open(tester);
    await tap(tester, 'Register this device');
    expect(find.text('Home page'), findsOneWidget);
    expect(queue.sent, 1, reason: 'waiting punches are accepted now');

    await AuthSession.instance.hydrate(storage);
    expect(AuthSession.instance.deviceBound, isTrue);
    expect(AuthSession.instance.isOnboarded, isTrue);
  });

  testWidgets("someone else's phone: says so, offers no device change", (
    tester,
  ) async {
    devices.code = 'DEVICE-011';
    await open(tester);
    await tap(tester, 'Register this device');
    expect(
      find.textContaining('This phone is already registered to another'),
      findsOneWidget,
    );
    expect(find.text('Request device change'), findsNothing);
  });

  testWidgets('account on another phone: offers a device change', (
    tester,
  ) async {
    devices.code = 'DEVICE-008';
    await open(tester);
    await tap(tester, 'Register this device');
    expect(find.text('Request device change'), findsOneWidget);
  });

  testWidgets('Sign out ends the login and opens the login page', (
    tester,
  ) async {
    await open(tester);
    await tap(tester, 'Sign out');
    expect(profile.logouts, 1);
    expect(AuthSession.instance.isAuthenticated, isFalse);
    expect(find.text('Login page'), findsOneWidget);
  });

  testWidgets('signed out by an administrator: opens the login page', (
    tester,
  ) async {
    await open(tester);
    await tap(tester, 'Register this device');
    expect(find.text('Login page'), findsOneWidget);
  });
}
