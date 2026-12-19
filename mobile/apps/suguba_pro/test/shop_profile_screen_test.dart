import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:suguba_pro/src/providers.dart';
import 'package:suguba_pro/src/screens/shop_profile_screen.dart';
import 'package:suguba_shared/suguba_shared.dart';

class FakeShopProfileApi extends ApiClient {
  FakeShopProfileApi() : super(baseUrl: 'http://localhost');

  Map<String, dynamic>? profileUpdate;

  @override
  Future<T> request<T>({
    required String path,
    required T Function(dynamic data) parser,
    String method = 'GET',
    dynamic data,
    Map<String, dynamic>? queryParameters,
  }) async {
    if (path == '/shops/shop-1/profile') {
      return parser({
        'name': 'Boutique',
        'description': 'Description',
        'region': 'Région',
        'neighborhood': 'Quartier',
        'shopPhone': '+22360000000',
        'whatsappPhone': '',
        'openingHours': '',
        'returnPolicy': '',
        'lowStockThreshold': 5,
      });
    }
    if (path == '/shops/shop-1' && method == 'PATCH') {
      profileUpdate = Map<String, dynamic>.from(data as Map);
      return parser(null);
    }
    if (path == '/auth/me') {
      throw const ApiException(ApiErrorCode.server, 'Actualisation différée.');
    }
    throw StateError('Unexpected request: $method $path');
  }
}

void main() {
  testWidgets('profile updates do not send publication or verification state', (
    tester,
  ) async {
    final client = FakeShopProfileApi();
    await tester.pumpWidget(
      ProviderScope(
        overrides: [apiClientProvider.overrideWithValue(client)],
        child: const MaterialApp(
          home: ShopProfileScreen(shopId: 'shop-1'),
        ),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.widgetWithText(FilledButton, 'Enregistrer'));
    await tester.pumpAndSettle();

    expect(client.profileUpdate, isNotNull);
    expect(client.profileUpdate, isNot(contains('isVerified')));
    expect(client.profileUpdate, isNot(contains('isPublished')));
    expect(client.profileUpdate, containsPair('lowStockThreshold', 5));
  });
}
