import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/auth/session_epoch.dart';

/// A check-in, or a check-out when [checkedOutAt] is set, made on this phone.
class LastPunch {
  const LastPunch({required this.checkedInAt, this.checkedOutAt});

  final DateTime checkedInAt;
  final DateTime? checkedOutAt;
}

/// The latest punch the home summary may not know yet: without a connection
/// Home only has the server's answer from before it.
final lastPunchProvider = StateProvider<LastPunch?>((ref) {
  ref.watch(sessionEpochProvider);
  return null;
});
