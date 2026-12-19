import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:suguba_shared/suguba_shared.dart';

import 'package:suguba_pro/src/app.dart';
import 'package:suguba_pro/src/providers.dart';

class _TestAuthController extends AuthController {
  _TestAuthController(Ref ref)
      : super(ApiClient(baseUrl: 'http://localhost'), ref);

  @override
  Future<void> restore() async {}
}

void main() {
  testWidgets('merchant app builds its MaterialApp', (tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authControllerProvider.overrideWith(
            (ref) => _TestAuthController(ref),
          ),
        ],
        child: const SugubaProApp(),
      ),
    );

    expect(
      find.byWidgetPredicate((widget) => widget.runtimeType.toString() == 'MaterialApp'),
      findsOneWidget,
    );
    expect(find.text('SuguBa Pro'), findsOneWidget);
  });
}
