import 'package:flutter/widgets.dart';
import 'package:go_router/go_router.dart';

/// Opens [route] from a screen that lies on top of the tabs, such as the
/// notification list or the profile.
///
/// A route inside the tabs cannot be pushed from there: the tabs would be on
/// the stack twice, which stops the whole app. The screen on top is closed
/// first, so the back button then leads to the tab underneath.
extension OpenOverTabs on BuildContext {
  void openOverTabs(String route) {
    final router = GoRouter.of(this);
    final matches = router.configuration.findMatch(Uri.parse(route)).matches;
    final insideTabs = matches.isNotEmpty && matches.first is ShellRouteMatch;

    if (!insideTabs) {
      router.push(route);
    } else if (router.canPop()) {
      router.pop();
      router.push(route);
    } else {
      router.go(route);
    }
  }
}
