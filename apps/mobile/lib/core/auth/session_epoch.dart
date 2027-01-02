import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Changes at every sign-in. Providers that hold one person's data watch it in
/// `build`, so they start empty for the next person on the same phone instead
/// of showing what the previous one had loaded.
final sessionEpochProvider = NotifierProvider<SessionEpoch, int>(
  SessionEpoch.new,
);

class SessionEpoch extends Notifier<int> {
  @override
  int build() => 0;

  void next() => state++;
}
