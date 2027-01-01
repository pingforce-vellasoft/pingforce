import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../../../core/auth/auth_session.dart';
import '../../../injection_container.dart';
import '../../profile/data/profile_remote_data_source.dart';

/// Ends this login on the server, then forgets it on the phone.
Future<void> signOutHere(WidgetRef ref) async {
  try {
    await sl<ProfileRemoteDataSource>().logout();
  } catch (_) {
    // Best-effort; clear the local session regardless of network result.
  }
  await forgetSession(ref);
}

Future<void> forgetSession(WidgetRef ref) async {
  // Offline work stays queued under its owner until they sign in again.
  await AuthSession.instance.signOut(sl<FlutterSecureStorage>());
}
