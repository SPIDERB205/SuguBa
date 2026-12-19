import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:suguba_shared/suguba_shared.dart';

import 'package:suguba_driver/src/app.dart';
import 'package:suguba_driver/src/providers.dart';

class _TestDriverAuthController extends DriverAuthController {
  _TestDriverAuthController() : super(ApiClient(baseUrl: 'http://localhost'));

  @override
  Future<void> restore() async {}
}

void main() {
  testWidgets('driver app builds its MaterialApp', (tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          driverAuthProvider.overrideWith(
            (ref) => _TestDriverAuthController(),
          ),
        ],
        child: const SugubaDriverApp(),
      ),
    );

    expect(
      find.byWidgetPredicate((widget) => widget.runtimeType.toString() == 'MaterialApp'),
      findsOneWidget,
    );
    expect(find.text('SuguBa Livreur'), findsOneWidget);
  });
}
