import 'package:dio/dio.dart';

/// Why a device request failed, in words for the person holding the phone.
class DeviceError {
  const DeviceError(this.message, {this.code});

  factory DeviceError.of(Object error) {
    if (error is! DioException) {
      return const DeviceError('Something went wrong. Please try again.');
    }
    final response = error.response;
    if (response == null) {
      return const DeviceError(
        'Could not reach PingForce. Check your internet and try again.',
      );
    }
    final data = response.data;
    final code = data is Map ? data['errorCode'] : null;
    final raw = data is Map ? data['message'] : null;
    final text = raw is List && raw.isNotEmpty ? raw.first : raw;
    final status = response.statusCode ?? 500;
    return DeviceError(switch (code) {
      deviceInUse =>
        'This phone is already registered to another employee. Sign out and '
            'use your own phone, or ask your administrator to release this '
            'one.',
      accountAlreadyBound =>
        'Your account is already registered to another phone. Request a '
            'device change to move it to this one.',
      _ when text is String && text.isNotEmpty && status < 500 => text,
      _ => 'Something went wrong. Please try again.',
    }, code: code is String ? code : null);
  }

  /// The account already has another phone; an administrator can move it.
  static const accountAlreadyBound = 'DEVICE-008';

  /// This phone belongs to someone else, so a device change is refused too.
  static const deviceInUse = 'DEVICE-011';

  final String message;
  final String? code;
}
