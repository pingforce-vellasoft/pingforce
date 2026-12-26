import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mobile/features/auth/data/datasources/auth_remote_data_source.dart';
import 'package:mobile/features/auth/data/repositories/auth_repository_impl.dart';
import 'package:mobile/features/auth/domain/usecases/login_command.dart';
import 'package:mobile/features/auth/presentation/login_screen.dart';
import 'package:mobile/injection_container.dart';

class _RefusingRemote implements AuthRemoteDataSource {
  _RefusingRemote(this.status, this.message);

  /// Null: the server was not reached.
  final int? status;
  final String message;

  @override
  Future<Map<String, dynamic>> login(
    String email,
    String password,
    String tenantCode,
  ) async {
    final request = RequestOptions(path: '/api/v1/auth/login');
    throw DioException(
      requestOptions: request,
      response: status == null
          ? null
          : Response(
              requestOptions: request,
              statusCode: status,
              data: {'statusCode': status, 'message': message},
            ),
    );
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

/// P2-AUTH-10/11: every refused sign-in used to read "Server Error".
void main() {
  const locked = 'Your account is locked because of too many wrong passwords. '
      'Try again in 28 minutes.';

  tearDown(() => sl.reset());

  for (final (status, message, title, text) in <(int?, String, String, String)>[
    (
      403,
      locked,
      'Account Locked',
      '$locked To get in sooner, use Forgot password.',
    ),
    (
      401,
      'Invalid credentials',
      'Incorrect Credentials',
      'Your email or password is incorrect. Please try again.',
    ),
    (
      429,
      'ThrottlerException: Too Many Requests',
      'Too Many Attempts',
      'Wait a minute, then try again.',
    ),
    (
      null,
      '',
      'Connection Problem',
      'Unable to connect. Please check your internet connection.',
    ),
    (
      500,
      'Internal server error',
      'Server Error',
      'A server error occurred. Please try again in a moment.',
    ),
  ]) {
    testWidgets('sign-in refused with $status shows "$title"', (tester) async {
      await sl.reset();
      FlutterSecureStorage.setMockInitialValues({});
      const storage = FlutterSecureStorage();
      sl.registerSingleton<FlutterSecureStorage>(storage);
      sl.registerSingleton<LoginCommand>(
        LoginCommand(
          AuthRepositoryImpl(
            remoteDataSource: _RefusingRemote(status, message),
            secureStorage: storage,
          ),
        ),
      );
      await tester.pumpWidget(
        ProviderScope(
          child: MaterialApp.router(
            routerConfig: GoRouter(
              routes: [
                GoRoute(path: '/', builder: (_, _) => const LoginScreen()),
              ],
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      final fields = find.byType(TextField);
      await tester.enterText(fields.at(0), 'TEST');
      await tester.enterText(fields.at(1), 'staff@example.test');
      await tester.enterText(fields.at(2), 'Quiet-River-4821');
      await tester.pump();
      final button = find.text('Sign In').last;
      await tester.ensureVisible(button);
      await tester.tap(button);
      await tester.pumpAndSettle();
      expect(find.text(title), findsOneWidget);
      expect(find.text(text), findsOneWidget);
    });
  }
}
