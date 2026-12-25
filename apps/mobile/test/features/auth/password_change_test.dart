import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/core/error/failures.dart';
import 'package:mobile/core/sync/sync_provider.dart';
import 'package:mobile/core/sync/sync_state.dart';
import 'package:mobile/features/auth/data/datasources/auth_remote_data_source.dart';
import 'package:mobile/features/auth/data/repositories/auth_repository_impl.dart';
import 'package:mobile/features/auth/domain/repositories/auth_repository.dart';
import 'package:mobile/features/auth/presentation/auth_notifier.dart';
import 'package:mobile/features/auth/presentation/auth_state.dart';
import 'package:mobile/features/auth/presentation/change_password_screen.dart';
import 'package:mobile/injection_container.dart';

const _strong = 'Quiet-River-4821';

/// Answers every password call with [status] and [message]; null = no network.
class _Remote implements AuthRemoteDataSource {
  int? status;
  Object? message;
  int calls = 0;

  Future<void> _answer() async {
    calls++;
    if (status == 200) return;
    final request = RequestOptions(path: '/');
    throw DioException(
      requestOptions: request,
      response: status == null
          ? null
          : Response(
              requestOptions: request,
              statusCode: status,
              data: {'message': message},
            ),
    );
  }

  @override
  Future<void> changePassword(String currentPassword, String newPassword) =>
      _answer();

  @override
  Future<void> confirmPasswordReset(
    String email,
    String tenantCode,
    String otp,
    String newPassword,
  ) => _answer();

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

/// The offline queue without its connectivity plugin and storage.
class _Queue extends SyncNotifier {
  _Queue(this.items);
  final List<SyncQueueItem> items;

  @override
  SyncState build() => SyncState(queue: items);
}

Future<void> _send(WidgetTester tester, String password) async {
  final fields = find.byType(TextFormField);
  final submit = find.widgetWithText(FilledButton, 'Change password');
  await tester.enterText(fields.at(0), 'wrong');
  await tester.enterText(fields.at(1), password);
  await tester.enterText(fields.at(2), password);
  await tester.ensureVisible(submit);
  await tester.tap(submit);
  await tester.pump();
  await tester.pump();
}

Widget _screen(List<SyncQueueItem> queue) => ProviderScope(
  overrides: [syncProvider.overrideWith(() => _Queue(queue))],
  child: const MaterialApp(home: ChangePasswordScreen()),
);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late _Remote remote;

  setUp(() async {
    await sl.reset();
    FlutterSecureStorage.setMockInitialValues({
      'tenant_code': 'TEST',
      'jwt_token': 'token',
    });
    const storage = FlutterSecureStorage();
    remote = _Remote();
    sl.registerSingleton<FlutterSecureStorage>(storage);
    sl.registerSingleton<AuthRepository>(
      AuthRepositoryImpl(remoteDataSource: remote, secureStorage: storage),
    );
  });
  tearDown(() => sl.reset());

  test('passwordRuleError names the first broken rule', () {
    expect(passwordRuleError('Ab1!short'), 'Use at least 12 characters');
    expect(passwordRuleError('quiet-river-4821'), 'Add an uppercase letter');
    expect(passwordRuleError('QUIET-RIVER-4821'), 'Add a lowercase letter');
    expect(passwordRuleError('Quiet-River-Bank'), 'Add a number');
    expect(passwordRuleError('QuietRiver4821'), 'Add a special character');
    expect(passwordRuleError(_strong), isNull);
  });

  group('changePassword failures', () {
    Future<Failure> failure(int? status, [Object? message]) async {
      remote
        ..status = status
        ..message = message;
      final result = await sl<AuthRepository>().changePassword('old', _strong);
      return result.fold((f) => f, (_) => fail('Expected a failure'));
    }

    test('say why the server refused', () async {
      expect(
        await failure(401, 'Current password is incorrect'),
        const CredentialFailure('Your current password is not correct.'),
      );
      expect(
        await failure(400, 'PWD-002: Password was used recently.'),
        const PasswordRefusedFailure(
          'Password was used recently.',
          reused: true,
        ),
      );
      expect(
        await failure(400, ['Password must contain a number', 'other']),
        const PasswordRefusedFailure('Password must contain a number'),
      );
      expect(await failure(null), isA<NetworkFailure>());
      expect((await failure(429)).message, contains('Too many attempts'));
      expect((await failure(500, 'boom')).message, isNot(contains('boom')));
    });

    test('keep the session', () async {
      await failure(401);
      expect(
        await sl<FlutterSecureStorage>().read(key: 'jwt_token'),
        'token',
      );
    });
  });

  group('forgot password', () {
    late ProviderContainer container;

    Future<ForgotPasswordState> submit(int? status, [Object? message]) async {
      remote
        ..status = status
        ..message = message;
      container = ProviderContainer();
      addTearDown(container.dispose);
      container.listen(forgotPasswordProvider, (_, _) {});
      final notifier = container.read(forgotPasswordProvider.notifier);
      notifier.state = const ForgotPasswordState(
        identifier: 'staff@example.test',
        otp: '123456',
        otpSent: true,
        otpVerified: true,
        newPassword: _strong,
        confirmPassword: _strong,
      );
      await notifier.submitNewPassword();
      return container.read(forgotPasswordProvider);
    }

    test('a wrong code goes back to the code step', () async {
      final state = await submit(401, 'OTP-001: Invalid code');
      expect(state.otpVerified, isFalse);
      expect(state.otpError, contains('Incorrect or expired code'));
    });

    test('a refused password stays on the password step', () async {
      final state = await submit(
        400,
        'PWD-001: Password must not contain your email address or user name.',
      );
      expect(state.otpVerified, isTrue);
      expect(state.otpError, isNull);
      expect(state.passwordError, startsWith('Password must not contain'));
    });

    test('a reused password asks for a new code at once', () async {
      final state = await submit(400, 'PWD-002: Password was used recently.');
      expect(state.otpVerified, isFalse);
      expect(state.otpError, contains('used that password before'));
      expect(state.canResend, isTrue);
    });

    test('no connection does not blame the code', () async {
      final state = await submit(null);
      expect(state.otpVerified, isTrue);
      expect(state.passwordError, contains('No connection'));
    });
  });

  testWidgets('Change password checks the rules, then shows the reason', (
    tester,
  ) async {
    remote
      ..status = 401
      ..message = 'Current password is incorrect';
    await tester.pumpWidget(_screen(const []));
    expect(find.textContaining('temporary'), findsNothing);

    await _send(tester, 'Quiet-River-Bank');
    expect(find.text('Add a number'), findsOneWidget);
    expect(remote.calls, 0);

    await _send(tester, _strong);
    expect(remote.calls, 1);
    expect(find.text('Your current password is not correct.'), findsOneWidget);
  });

  testWidgets('Change password waits for offline work to upload', (
    tester,
  ) async {
    remote.status = 200;
    await tester.pumpWidget(
      _screen([
        SyncQueueItem(
          id: '1',
          module: SyncItemModule.attendance,
          entityId: '1',
          operationType: 'PUNCH',
          description: 'Check in',
          queuedAt: DateTime(2026),
        ),
      ]),
    );
    await _send(tester, _strong);
    expect(remote.calls, 0);
    expect(find.textContaining('has not uploaded yet'), findsOneWidget);
  });
}
