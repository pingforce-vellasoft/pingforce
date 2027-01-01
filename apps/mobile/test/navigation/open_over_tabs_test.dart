import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mobile/core/navigation/open_over_tabs.dart';

GoRoute _page(String path, {List<RouteBase> routes = const []}) => GoRoute(
  path: path,
  builder: (_, state) => Scaffold(body: Text('at ${state.uri}')),
  routes: routes,
);

GoRouter _router() => GoRouter(
  initialLocation: '/home',
  routes: [
    StatefulShellRoute.indexedStack(
      builder: (_, _, shell) => shell,
      branches: [
        StatefulShellBranch(routes: [_page('/home')]),
        StatefulShellBranch(
          routes: [
            _page('/faults', routes: [_page(':id')]),
          ],
        ),
      ],
    ),
    GoRoute(
      path: '/notifications',
      builder: (context, _) => Scaffold(
        body: Column(
          children: [
            for (final route in ['/faults/7', '/leave'])
              TextButton(
                onPressed: () => context.openOverTabs(route),
                child: Text(route),
              ),
          ],
        ),
      ),
    ),
    _page('/leave'),
  ],
);

void main() {
  testWidgets('a fault opens from the notification list, back leads Home', (
    tester,
  ) async {
    final router = _router();
    await tester.pumpWidget(MaterialApp.router(routerConfig: router));
    router.push('/notifications');
    await tester.pumpAndSettle();

    await tester.tap(find.text('/faults/7'));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(find.text('at /faults/7'), findsOneWidget);

    router.pop();
    await tester.pumpAndSettle();
    expect(find.text('at /home'), findsOneWidget);
  });

  testWidgets('a screen outside the tabs keeps the list underneath', (
    tester,
  ) async {
    final router = _router();
    await tester.pumpWidget(MaterialApp.router(routerConfig: router));
    router.push('/notifications');
    await tester.pumpAndSettle();

    await tester.tap(find.text('/leave'));
    await tester.pumpAndSettle();
    expect(find.text('at /leave'), findsOneWidget);

    router.pop();
    await tester.pumpAndSettle();
    expect(find.text('/faults/7'), findsOneWidget);
  });
}
