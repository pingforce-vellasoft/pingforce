import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/features/geofences/data/datasources/geofence_remote_data_source.dart';
import 'package:mobile/features/geofences/data/models/geofence_model.dart';
import 'package:mobile/features/geofences/data/repositories/geofence_repository_impl.dart';

class _Remote implements GeofenceRemoteDataSource {
  DioException? error;

  @override
  Future<List<GeofenceModel>> getGeofences() async {
    if (error != null) throw error!;
    return const [
      GeofenceModel(
        id: 'g1',
        name: 'Site',
        latitude: 13.61,
        longitude: 79.41,
        radiusMeters: 150,
      ),
    ];
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final request = RequestOptions(path: '/geofences');
  late _Remote remote;
  late GeofenceRepositoryImpl repository;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    remote = _Remote();
    repository = GeofenceRepositoryImpl(
      remoteDataSource: remote,
      storage: const FlutterSecureStorage(),
    );
  });

  test('the last zones are used when there is no connection', () async {
    await repository.getGeofences();
    remote.error = DioException.connectionError(
      requestOptions: request,
      reason: 'offline',
    );
    final zones = (await repository.getGeofences()).getOrElse(() => const []);
    expect(zones.single.id, 'g1');
    expect(zones.single.radiusMeters, 150);
  });

  test('a refusal from the server is not hidden by saved zones', () async {
    await repository.getGeofences();
    remote.error = DioException.badResponse(
      statusCode: 403,
      requestOptions: request,
      response: Response(requestOptions: request, statusCode: 403),
    );
    expect((await repository.getGeofences()).isLeft(), isTrue);
  });

  test('without saved zones the failure is reported', () async {
    remote.error = DioException.connectionError(
      requestOptions: request,
      reason: 'offline',
    );
    expect((await repository.getGeofences()).isLeft(), isTrue);
  });
}
