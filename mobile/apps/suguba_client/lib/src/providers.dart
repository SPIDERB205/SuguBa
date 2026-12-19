import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:suguba_shared/suguba_shared.dart';

const _configuredApiBaseUrl = String.fromEnvironment(
  'API_BASE_URL',
  defaultValue: '',
);

String get apiBaseUrl {
  if (_configuredApiBaseUrl.isNotEmpty) return _configuredApiBaseUrl;
  if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
    return 'http://10.0.2.2:3000/api/v1';
  }
  return 'http://localhost:3000/api/v1';
}

final apiClientProvider = Provider<ApiClient>(
  (ref) => ApiClient(baseUrl: apiBaseUrl),
);

typedef CatalogQuery = ({
  String q,
  String categoryId,
  String neighborhood,
  String region,
  double? minPrice,
  double? maxPrice,
  String sort,
});

final catalogProvider = FutureProvider.autoDispose
    .family<List<Product>, CatalogQuery>((ref, query) {
      final client = ref.watch(apiClientProvider);
      return client.request(
        path: '/catalog/products',
        queryParameters: {
          if (query.q.isNotEmpty) 'q': query.q,
          if (query.categoryId.isNotEmpty) 'categoryId': query.categoryId,
          if (query.neighborhood.isNotEmpty) 'neighborhood': query.neighborhood,
          if (query.region.isNotEmpty) 'region': query.region,
          if (query.minPrice != null) 'minPrice': query.minPrice,
          if (query.maxPrice != null) 'maxPrice': query.maxPrice,
          if (query.sort != 'newest') 'sort': query.sort,
          'inStockOnly': true,
        },
        parser: (data) {
          final items = (data as Map<String, dynamic>)['items'] as List;
          return items
              .map(
                (item) =>
                    Product.fromJson(Map<String, dynamic>.from(item as Map)),
              )
              .toList();
        },
      );
    });

final productProvider = FutureProvider.autoDispose.family<Product, String>((
  ref,
  id,
) {
  return ref
      .watch(apiClientProvider)
      .request(
        path: '/catalog/products/$id',
        parser: (data) =>
            Product.fromJson(Map<String, dynamic>.from(data as Map)),
      );
});

final publicShopProvider = FutureProvider.autoDispose.family<Shop, String>((
  ref,
  id,
) {
  return ref
      .watch(apiClientProvider)
      .request(
        path: '/catalog/shops/$id',
        parser: (data) => Shop.fromJson(Map<String, dynamic>.from(data as Map)),
      );
});

final publicShopsProvider = FutureProvider.autoDispose
    .family<({List<Shop> items, int total}), int>((ref, page) {
      return ref
          .watch(apiClientProvider)
          .request(
            path: '/catalog/shops',
            queryParameters: {'page': page, 'pageSize': 20},
            parser: (data) {
              final result = Map<String, dynamic>.from(data as Map);
              return (
                items: (result['items'] as List)
                    .map(
                      (item) =>
                          Shop.fromJson(Map<String, dynamic>.from(item as Map)),
                    )
                    .toList(),
                total: (result['total'] as num).toInt(),
              );
            },
          );
    });

final shopProductsProvider = FutureProvider.autoDispose
    .family<({List<Product> items, int total}), ({String shopId, int page})>((
      ref,
      query,
    ) {
      return ref
          .watch(apiClientProvider)
          .request(
            path: '/catalog/products',
            queryParameters: {
              'shopId': query.shopId,
              'page': query.page,
              'pageSize': 20,
            },
            parser: (data) {
              final page = Map<String, dynamic>.from(data as Map);
              return (
                items: (page['items'] as List)
                    .map(
                      (item) => Product.fromJson(
                        Map<String, dynamic>.from(item as Map),
                      ),
                    )
                    .toList(),
                total: (page['total'] as num).toInt(),
              );
            },
          );
    });

final clientOrdersProvider = FutureProvider.autoDispose<List<Order>>((ref) {
  return ref
      .watch(apiClientProvider)
      .request(
        path: '/orders',
        queryParameters: {'customerOnly': true},
        parser: (data) => ((data as Map<String, dynamic>)['items'] as List)
            .map(
              (item) => Order.fromJson(Map<String, dynamic>.from(item as Map)),
            )
            .toList(),
      );
});
