import 'package:dental_clinic/core/api/api_client.dart';
import 'package:dental_clinic/features/auth/presentation/pin_login_screen.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class _CountingAdapter implements HttpClientAdapter {
  int calls = 0;
  final List<String> names = ['Front Desk'];

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<List<int>>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    calls++;
    final items = names
        .asMap()
        .entries
        .map((e) => '{"id":"id-${e.key}","name":"${e.value}","role":"staff"}')
        .join(',');
    return ResponseBody.fromString(
      '{"items":[$items]}',
      200,
      headers: {
        Headers.contentTypeHeader: ['application/json'],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  test('the login user list is fetched again after the screen is left', () async {
    final adapter = _CountingAdapter();
    final dio = Dio()..httpClientAdapter = adapter;
    final container = ProviderContainer(
      overrides: [publicApiClientProvider.overrideWithValue(dio)],
    );
    addTearDown(container.dispose);

    // First visit to the login screen.
    var sub = container.listen(authUsersProvider, (_, _) {});
    expect((await container.read(authUsersProvider.future)).map((u) => u.name), ['Front Desk']);
    expect(adapter.calls, 1);

    // Leave the screen (login), a staff member is added, come back (logout).
    sub.close();
    await Future<void>.delayed(Duration.zero);
    adapter.names.add('AppTest Nurse');
    sub = container.listen(authUsersProvider, (_, _) {});
    final names = (await container.read(authUsersProvider.future)).map((u) => u.name);

    expect(names, ['Front Desk', 'AppTest Nurse']);
    expect(adapter.calls, 2);
    sub.close();
  });
}
