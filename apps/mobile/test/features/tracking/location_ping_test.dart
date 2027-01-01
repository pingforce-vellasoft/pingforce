import 'package:flutter_test/flutter_test.dart';
import 'package:mobile/features/tracking/data/location_tracking_service.dart';

void main() {
  test('the capture time is sent as UTC, whatever the phone zone', () {
    final captured = DateTime(2027, 1, 1, 14, 42);
    final sent =
        LocationPing(
              clientRef: 'ping-1',
              latitude: 13.61,
              longitude: 79.41,
              capturedAt: captured,
            ).toPayload()['capturedAt']
            as String;

    expect(sent, endsWith('Z'));
    expect(DateTime.parse(sent).isAtSameMomentAs(captured), isTrue);
  });
}
