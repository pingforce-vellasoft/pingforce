import 'package:dartz/dartz.dart' hide State;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mobile/core/error/failures.dart';
import 'package:mobile/core/notifications/push_notifications_service.dart';
import 'package:mobile/core/sync/sync_provider.dart';
import 'package:mobile/core/sync/sync_state.dart';
import 'package:mobile/features/auth/data/models/user_model.dart';
import 'package:mobile/features/auth/domain/entities/user.dart';
import 'package:mobile/features/auth/domain/repositories/auth_repository.dart';
import 'package:mobile/features/auth/domain/usecases/login_command.dart';
import 'package:mobile/features/auth/presentation/auth_notifier.dart';
import 'package:mobile/features/auth/presentation/login_screen.dart';
import 'package:mobile/features/visits/presentation/visit_notifier.dart';
import 'package:mobile/injection_container.dart';

class _Repository implements AuthRepository {
  int logins = 0;

  @override
  Future<Either<Failure, User>> login(
    String email,
    String password,
    String tenantCode,
  ) async {
    logins++;
    return Right(
      UserModel.fromJson(const {
        'id': 'u1',
        'email': 'staff@example.test',
        'role': 'EMPLOYEE_FIELD_STAFF',
        'tenantId': 't1',
        'tenantCode': 'TEST',
        'isOnboarded': true,
      }),
    );
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Push implements PushNotificationsService {
  @override
  Future<void> registerToken() async {}

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Queue extends SyncNotifier {
  int signIns = 0;

  @override
  SyncState build() => const SyncState();

  @override
  Future<void> onSignedIn() async => signIns++;
}

/// P2-AUTH-05: `loginProvider` is keep-alive, so the details typed for one
/// sign-in outlived it. After a logout the fields looked empty, but Sign In
/// submitted the previous user's password.
void main() {
  late _Repository repository;
  late GoRouter router;

  setUp(() async {
    await sl.reset();
    FlutterSecureStorage.setMockInitialValues({});
    repository = _Repository();
    sl.registerSingleton<FlutterSecureStorage>(const FlutterSecureStorage());
    sl.registerSingleton<AuthRepository>(repository);
    sl.registerSingleton<LoginCommand>(LoginCommand(repository));
    sl.registerSingleton<PushNotificationsService>(_Push());
    router = GoRouter(
      initialLocation: '/auth/login',
      routes: [
        GoRoute(path: '/auth/login', builder: (_, _) => const LoginScreen()),
        GoRoute(
          path: '/home',
          builder: (_, _) => const Scaffold(body: Text('HOME')),
        ),
      ],
    );
  });
  tearDown(() => sl.reset());

  Future<void> signIn(WidgetTester tester) async {
    final fields = find.byType(TextField);
    await tester.enterText(fields.at(0), 'TEST');
    await tester.enterText(fields.at(1), 'staff@example.test');
    await tester.enterText(fields.at(2), 'Quiet-River-4821');
    await tester.pump();
    await tapSignIn(tester);
  }

  testWidgets('after a logout, Sign In needs the details again', (
    tester,
  ) async {
    final queue = _Queue();
    final container = ProviderContainer(
      overrides: [syncProvider.overrideWith(() => queue)],
    );
    addTearDown(container.dispose);
    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp.router(routerConfig: router),
      ),
    );
    await tester.pumpAndSettle();

    await signIn(tester);
    expect(find.text('HOME'), findsOneWidget);
    expect(repository.logins, 1);

    // Something this person had on screen.
    await container.read(visitNotifierProvider.notifier).load();
    expect(container.read(visitNotifierProvider).errorMessage, isNotNull);
    expect(container.read(loginProvider).password, isEmpty);

    // Logout returns to the login screen.
    router.go('/auth/login');
    await tester.pumpAndSettle();
    final state = container.read(loginProvider);
    expect(state.tenantCode, isEmpty);
    expect(state.username, isEmpty);
    expect(state.isAuthenticated, isFalse);
    await tapSignIn(tester);
    expect(find.text('HOME'), findsNothing);
    expect(repository.logins, 1);

    // Typing them again works: a stale signed-in flag once blocked this.
    await signIn(tester);
    expect(find.text('HOME'), findsOneWidget);
    expect(repository.logins, 2);
    expect(queue.signIns, 2);
    expect(
      container.read(visitNotifierProvider).errorMessage,
      isNull,
      reason: 'the next person starts with empty screens',
    );
  });

  testWidgets('the workspace of the last sign-in is filled in', (tester) async {
    FlutterSecureStorage.setMockInitialValues({'tenant_code': 'GATE100'});
    await tester.pumpWidget(
      ProviderScope(child: MaterialApp.router(routerConfig: router)),
    );
    await tester.pumpAndSettle();
    expect(find.text('GATE100'), findsOneWidget);
    final container = ProviderScope.containerOf(
      tester.element(find.byType(LoginScreen)),
    );
    expect(container.read(loginProvider).tenantCode, 'GATE100');
    expect(container.read(loginProvider).username, isEmpty);
  });

  testWidgets('an invite link still fills in the workspace', (tester) async {
    router.go('/auth/login?workspace=acme');
    await tester.pumpWidget(
      ProviderScope(child: MaterialApp.router(routerConfig: router)),
    );
    await tester.pumpAndSettle();
    expect(find.text('ACME'), findsOneWidget);
    final container = ProviderScope.containerOf(
      tester.element(find.byType(LoginScreen)),
    );
    expect(container.read(loginProvider).tenantCode, 'ACME');
  });
}

/// The button, not the screen title of the same name.
Future<void> tapSignIn(WidgetTester tester) async {
  final button = find.text('Sign In').last;
  await tester.ensureVisible(button);
  await tester.tap(button, warnIfMissed: false);
  await tester.pumpAndSettle();
}
