
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:suguba_shared/suguba_shared.dart';

const _configuredApiBaseUrl = String.fromEnvironment('API_BASE_URL', defaultValue: '');
String get driverApiBaseUrl {
  if (_configuredApiBaseUrl.isNotEmpty) return _configuredApiBaseUrl;
  if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) return 'http://10.0.2.2:3000/api/v1';
  return 'http://localhost:3000/api/v1';
}
final driverApiClientProvider = Provider<ApiClient>((ref) => ApiClient(baseUrl: driverApiBaseUrl));

class DriverSession {
  const DriverSession({required this.id, required this.name, required this.phone, required this.status, required this.available});
  factory DriverSession.fromResponse(Map<String, dynamic> json) {
    final user = Map<String, dynamic>.from(json['user'] as Map);
    if (user['role'] != 'DRIVER') throw StateError('Cette application est réservée aux comptes livreurs.');
    return DriverSession(id: user['id'] as String, name: user['name'] as String? ?? 'Livreur',
      phone: user['phone'] as String? ?? '', status: user['status'] as String? ?? 'PENDING',
      available: user['driverAvailable'] as bool? ?? false);
  }
  final String id, name, phone, status;
  final bool available;
}
class DriverAuthController extends StateNotifier<AsyncValue<DriverSession?>> {
  DriverAuthController(this._client) : super(const AsyncData(null));
  final ApiClient _client;
  Future<DriverSession> _loadMe() => _client.request<DriverSession>(
    path: '/auth/me', parser: (data) => DriverSession.fromResponse(Map<String, dynamic>.from(data as Map)));
  Future<void> restore() async {
    if (await _client.readToken() == null) return;
    state = const AsyncLoading();
    state = await AsyncValue.guard(() async {
      try {
        return await _loadMe();
      } on ApiException catch (error) {
        // Only an invalid/expired token should sign the driver out.
        // Network and server errors must never erase a valid saved session.
        if (error.code == ApiErrorCode.unauthorized) await _client.clearToken();
        rethrow;
      } catch (_) {
        // Keep the token for transient connectivity or parsing failures.
        rethrow;
      }
    });
  }
  Future<void> login({required String phone, required String password}) async {
    state = const AsyncLoading();
    state = await AsyncValue.guard(() async {
      final token = await _client.request<String>(method: 'POST', path: '/auth/login',
        data: {'phone': phone.trim(), 'password': password},
        parser: (data) => (data as Map<String, dynamic>)['access_token'] as String);
      await _client.saveToken(token);
      try {
        final me = await _loadMe();
        if (me.status != 'ACTIVE') throw StateError('Votre compte livreur n’est pas encore actif.');
        return me;
      } catch (_) { await _client.clearToken(); rethrow; }
    });
  }
  Future<void> logout() async { await _client.clearToken(); state = const AsyncData(null); }
}
final driverAuthProvider = StateNotifierProvider<DriverAuthController, AsyncValue<DriverSession?>>(
  (ref) => DriverAuthController(ref.watch(driverApiClientProvider)));

class DriverDocument {
  const DriverDocument({required this.id, required this.type, required this.status,
    required this.originalName, required this.size, required this.createdAt, this.reviewNote});
  factory DriverDocument.fromJson(Map<String, dynamic> json) => DriverDocument(
    id: json['id'] as String, type: json['type'] as String? ?? 'OTHER',
    status: json['status'] as String? ?? 'PENDING',
    originalName: json['originalName'] as String? ?? 'Document',
    size: (json['size'] as num?)?.toInt() ?? 0,
    createdAt: DateTime.tryParse(json['createdAt'] as String? ?? '') ?? DateTime.now(),
    reviewNote: json['reviewNote'] as String?);
  final String id, type, status, originalName;
  final int size;
  final DateTime createdAt;
  final String? reviewNote;
}
final driverDocumentsProvider = FutureProvider.autoDispose<List<DriverDocument>>((ref) =>
  ref.watch(driverApiClientProvider).request<List<DriverDocument>>(
    path: '/drivers/me/documents',
    parser: (data) => (data as List).map((item) =>
      DriverDocument.fromJson(Map<String, dynamic>.from(item as Map))).toList()));
