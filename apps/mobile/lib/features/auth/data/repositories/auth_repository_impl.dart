import 'dart:convert';
import 'package:dartz/dartz.dart';
import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import '../../../../core/network/last_answer_interceptor.dart';
import '../../../../core/error/failures.dart';
import '../../../../core/network/token_interceptor.dart';
import '../../domain/entities/user.dart';
import '../../domain/repositories/auth_repository.dart';
import '../datasources/auth_remote_data_source.dart';
import '../models/user_model.dart';

class AuthRepositoryImpl implements AuthRepository {
  final AuthRemoteDataSource remoteDataSource;
  final FlutterSecureStorage secureStorage;

  AuthRepositoryImpl({
    required this.remoteDataSource,
    required this.secureStorage,
  });

  @override
  Future<Either<Failure, User>> login(
    String email,
    String password,
    String tenantCode,
  ) async {
    try {
      final responseData = await remoteDataSource.login(
        email,
        password,
        tenantCode,
      );
      return await _processAuthResponse(responseData);
    } catch (e) {
      return Left(_loginFailure(e));
    }
  }

  /// Keeps the reasons for a refused sign-in apart: each needs another action.
  Failure _loginFailure(Object error) {
    if (error is! DioException) {
      return const ServerFailure('Could not sign in.');
    }
    final response = error.response;
    if (response == null) return const NetworkFailure('No connection.');
    final data = response.data;
    final message = data is Map ? data['message'] : null;
    return switch (response.statusCode) {
      400 || 401 => const CredentialFailure('Invalid email or password.'),
      // At sign-in the API answers 403 only for a locked account.
      403 => AccountLockedFailure(message is String ? message : ''),
      429 => const TooManyRequestsFailure('Too many attempts.'),
      _ => const ServerFailure('Could not sign in.'),
    };
  }

  @override
  Future<Either<Failure, User>> signup(String email, String password) async {
    try {
      final responseData = await remoteDataSource.signup(email, password);
      return await _processAuthResponse(responseData);
    } catch (e) {
      return Left(ServerFailure(e.toString()));
    }
  }

  @override
  Future<Either<Failure, User>> googleAuth(String idToken) async {
    try {
      final responseData = await remoteDataSource.googleAuth(idToken);
      return await _processAuthResponse(responseData);
    } catch (e) {
      return const Left(ServerFailure('Google Authentication failed.'));
    }
  }

  Future<Either<Failure, User>> _processAuthResponse(
    Map<String, dynamic> responseData,
  ) async {
    final token = responseData['access_token'] ?? responseData['accessToken'];
    final userData = responseData['user'];

    if (token == null || userData == null) {
      return const Left(
        ServerFailure('Invalid server response: Missing token or user data'),
      );
    }

    // Securely store token (Hardness)
    await secureStorage.write(key: 'jwt_token', value: token);

    // Stamp the auth realm so TokenInterceptor refreshes against staff auth.
    // Written explicitly rather than left to the default: a device that
    // previously held a customer session would otherwise keep that realm and
    // refresh this staff session against the portal endpoint.
    await secureStorage.write(
      key: TokenInterceptor.realmKey,
      value: TokenInterceptor.realmStaff,
    );

    // Persist the refresh token so TokenInterceptor can silently renew the
    // 15-minute access token. Without it every request 401s once the access
    // token expires and the app cannot recover until re-login.
    final refresh =
        responseData['refresh_token'] ?? responseData['refreshToken'];
    if (refresh is String && refresh.isNotEmpty) {
      await secureStorage.write(key: 'refresh_token', value: refresh);
    }

    final user = UserModel.fromJson(userData);

    // Cache user info securely
    await secureStorage.write(key: 'user_cache', value: jsonEncode(userData));

    // Save tenant code separately so it persists even if user logs out (for auto-filling)
    if (user.tenantCode != 'SYSTEM') {
      await secureStorage.write(key: 'tenant_code', value: user.tenantCode);
    }

    return Right(user);
  }

  @override
  Future<Either<Failure, User?>> getCachedUser() async {
    try {
      final userCache = await secureStorage.read(key: 'user_cache');
      if (userCache != null) {
        return Right(UserModel.fromJson(jsonDecode(userCache)));
      }
      return const Right(null);
    } catch (e) {
      return const Left(CacheFailure('Failed to load user cache'));
    }
  }

  @override
  Future<Either<Failure, void>> logout() async {
    try {
      await secureStorage.delete(key: 'jwt_token');
      await secureStorage.delete(key: 'refresh_token');
      await secureStorage.delete(key: 'user_cache');
      await LastAnswerInterceptor.clear(secureStorage);
      return const Right(null);
    } catch (e) {
      return const Left(CacheFailure('Failed to logout cleanly'));
    }
  }

  @override
  Future<Either<Failure, void>> onboardTenant(Map<String, dynamic> data) async {
    try {
      await remoteDataSource.onboardTenant(data);
      await _markCachedUserOnboarded();
      return const Right(null);
    } catch (e) {
      return Left(ServerFailure(e.toString()));
    }
  }

  @override
  Future<Either<Failure, void>> onboardEmployee(
    Map<String, dynamic> data,
  ) async {
    try {
      await remoteDataSource.onboardEmployee(data);
      await _markCachedUserOnboarded();
      return const Right(null);
    } catch (e) {
      return Left(ServerFailure(e.toString()));
    }
  }

  /// Flips `isOnboarded` on the cached user so a relaunch rehydrates past the
  /// setup gate without waiting for a fresh /auth/me.
  Future<void> _markCachedUserOnboarded() async {
    final userCache = await secureStorage.read(key: 'user_cache');
    if (userCache == null) return;
    final userData = jsonDecode(userCache) as Map<String, dynamic>;
    userData['isOnboarded'] = true;
    await secureStorage.write(key: 'user_cache', value: jsonEncode(userData));
  }

  @override
  Future<Either<Failure, void>> requestPasswordReset(
    String email,
    String tenantCode,
  ) async {
    try {
      await remoteDataSource.requestPasswordReset(email, tenantCode);
      return const Right(null);
    } catch (e) {
      return const Left(ServerFailure('Could not send the code. Try again.'));
    }
  }

  @override
  Future<Either<Failure, void>> confirmPasswordReset(
    String email,
    String tenantCode,
    String otp,
    String newPassword,
  ) async {
    try {
      await remoteDataSource.confirmPasswordReset(
        email,
        tenantCode,
        otp,
        newPassword,
      );
      return const Right(null);
    } catch (e) {
      return Left(
        _passwordFailure(
          e,
          unauthorized: 'Incorrect or expired code. Please try again.',
        ),
      );
    }
  }

  @override
  Future<Either<Failure, void>> changePassword(
    String currentPassword,
    String newPassword,
  ) async {
    try {
      await remoteDataSource.changePassword(currentPassword, newPassword);
      // The server revoked this session; clear the local token/cache so the
      // router sends the user back to a clean login.
      await secureStorage.delete(key: 'jwt_token');
      await secureStorage.delete(key: 'refresh_token');
      await secureStorage.delete(key: 'user_cache');
      await LastAnswerInterceptor.clear(secureStorage);
      return const Right(null);
    } catch (e) {
      return Left(
        _passwordFailure(
          e,
          unauthorized: 'Your current password is not correct.',
        ),
      );
    }
  }

  /// Says why a password change or reset failed, so the user can fix it.
  Failure _passwordFailure(Object error, {required String unauthorized}) {
    if (error is DioException) {
      final response = error.response;
      if (response == null) {
        return const NetworkFailure(
          'No connection. Check your internet and try again.',
        );
      }
      if (response.statusCode == 401) return CredentialFailure(unauthorized);
      if (response.statusCode == 429) {
        return const ServerFailure(
          'Too many attempts. Wait a minute and try again.',
        );
      }
      final data = response.data;
      final raw = data is Map ? data['message'] : null;
      final message = raw is List && raw.isNotEmpty ? raw.first : raw;
      if (response.statusCode == 400 && message is String) {
        return PasswordRefusedFailure(
          message.replaceFirst(RegExp(r'^PWD-\d+:\s*'), ''),
          reused: message.startsWith('PWD-002'),
        );
      }
    }
    return const ServerFailure('Something went wrong. Please try again.');
  }
}
