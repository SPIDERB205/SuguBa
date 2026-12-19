import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class ApiClient {
  ApiClient({
    required String baseUrl,
    FlutterSecureStorage? storage,
    String? Function()? activeShopId,
  }) : _storage = storage ?? const FlutterSecureStorage(),
       _activeShopId = activeShopId,
       dio = Dio(
         BaseOptions(
           baseUrl: baseUrl,
           connectTimeout: const Duration(seconds: 15),
           receiveTimeout: const Duration(seconds: 20),
           headers: const {'accept': 'application/json'},
         ),
       ) {
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {
          final token = await _storage.read(key: accessTokenKey);
          if (token != null && token.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer $token';
          }
          final shopId = _activeShopId?.call();
          if (shopId != null && shopId.isNotEmpty) {
            options.headers['x-shop-id'] = shopId;
          }
          handler.next(options);
        },
      ),
    );
  }

  static const accessTokenKey = 'suguba.access_token';
  final Dio dio;
  final FlutterSecureStorage _storage;
  final String? Function()? _activeShopId;

  Future<void> saveToken(String token) =>
      _storage.write(key: accessTokenKey, value: token);

  Future<String?> readToken() => _storage.read(key: accessTokenKey);

  Future<void> clearToken() => _storage.delete(key: accessTokenKey);

  Future<T> request<T>({
    required String path,
    required T Function(dynamic data) parser,
    String method = 'GET',
    dynamic data,
    Map<String, dynamic>? queryParameters,
  }) async {
    try {
      final response = await dio.request<dynamic>(
        path,
        data: data,
        queryParameters: queryParameters,
        options: Options(method: method),
      );
      return parser(response.data);
    } on DioException catch (error) {
      throw ApiException.fromDio(error);
    }
  }

  Future<List<String>> uploadImages({
    required String path,
    required List<String> filePaths,
  }) async {
    final formData = FormData();
    for (final filePath in filePaths) {
      formData.files.add(MapEntry(
        'files',
        await MultipartFile.fromFile(filePath),
      ));
    }
    try {
      final response = await dio.post<dynamic>(path, data: formData);
      final data = response.data;
      if (data is! List) {
        throw const FormatException('Réponse de téléversement invalide.');
      }
      return data
          .map((item) => Map<String, dynamic>.from(item as Map)['url'] as String)
          .toList();
    } on DioException catch (error) {
      throw ApiException.fromDio(error);
    }
  }

  Future<String> requestText({
    required String path,
    Map<String, dynamic>? queryParameters,
  }) async {
    try {
      final response = await dio.get<String>(
        path,
        queryParameters: queryParameters,
        options: Options(responseType: ResponseType.plain),
      );
      if (response.data == null) {
        throw const FormatException('Réponse vide du serveur.');
      }
      return response.data!;
    } on DioException catch (error) {
      throw ApiException.fromDio(error);
    }
  }
}

enum ApiErrorCode {
  unauthorized,
  forbidden,
  conflict,
  subscriptionInactive,
  productLimitReached,
  agentLimitReached,
  network,
  server,
  validation,
  unknown,
}

class ApiException implements Exception {
  const ApiException(this.code, this.message, {this.statusCode});

  factory ApiException.fromDio(DioException error) {
    final status = error.response?.statusCode;
    final body = error.response?.data;
    final rawMessage = body is Map
        ? body['message'] ??
              body['error'] ??
              (body['response'] is Map ? body['response']['message'] : null)
        : null;
    final message = rawMessage is List
        ? rawMessage.join(', ')
        : rawMessage?.toString();
    final errorMarker = body is Map ? body['code']?.toString() : null;
    final markerText = '${errorMarker ?? ''} ${message ?? ''}';
    final marker = markerText.contains('PRODUCT_LIMIT_REACHED')
        ? ApiErrorCode.productLimitReached
        : markerText.contains('AGENT_LIMIT_REACHED')
        ? ApiErrorCode.agentLimitReached
        : markerText.contains('SUBSCRIPTION_INACTIVE')
        ? ApiErrorCode.subscriptionInactive
        : null;

    final code =
        marker ??
        switch (status) {
          401 => ApiErrorCode.unauthorized,
          403 => ApiErrorCode.forbidden,
          409 => ApiErrorCode.conflict,
          400 || 422 => ApiErrorCode.validation,
          null => ApiErrorCode.network,
          _ when status >= 500 => ApiErrorCode.server,
          _ => ApiErrorCode.unknown,
        };

    return ApiException(code, switch (code) {
      ApiErrorCode.unauthorized =>
        message ?? 'Votre session a expiré. Reconnectez-vous.',
      ApiErrorCode.forbidden =>
        'Vous ne disposez pas de la permission requise.',
      ApiErrorCode.conflict =>
        message ?? 'Cette action entre en conflit avec les données existantes.',
      ApiErrorCode.subscriptionInactive => 'Abonnement inactif ou expiré.',
      ApiErrorCode.productLimitReached =>
        'La limite de produits de votre abonnement est atteinte.',
      ApiErrorCode.agentLimitReached =>
        'La limite d’agents de votre abonnement est atteinte.',
      ApiErrorCode.network => 'Connexion impossible. Vérifiez votre réseau.',
      ApiErrorCode.server =>
        'Le serveur SuguBa est temporairement indisponible.',
      ApiErrorCode.validation =>
        message ?? 'Les informations envoyées sont invalides.',
      ApiErrorCode.unknown => message ?? 'Une erreur inattendue est survenue.',
    }, statusCode: status);
  }

  final ApiErrorCode code;
  final String message;
  final int? statusCode;

  @override
  String toString() => message;
}
