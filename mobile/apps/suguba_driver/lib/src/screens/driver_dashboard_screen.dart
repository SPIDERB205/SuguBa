
import 'dart:async';
import 'package:dio/dio.dart';
import 'package:geolocator/geolocator.dart';
import 'package:file_picker/file_picker.dart';
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../providers.dart';
import 'cash_collections_screen.dart';

const _types = <String, String>{
  'IDENTITY_CARD': 'Pièce d’identité', 'DRIVING_LICENSE': 'Permis de conduire',
  'PROFILE_PHOTO': 'Photo du livreur', 'PROOF_OF_ADDRESS': 'Justificatif de domicile',
  'VEHICLE_DOCUMENT': 'Document du véhicule', 'OTHER': 'Autre document',
};
class DriverDashboardScreen extends ConsumerStatefulWidget {
  const DriverDashboardScreen({super.key});
  @override
  ConsumerState<DriverDashboardScreen> createState() => _DriverDashboardScreenState();
}
class _DriverDashboardScreenState extends ConsumerState<DriverDashboardScreen> with WidgetsBindingObserver {
  String _selectedType = 'IDENTITY_CARD';
  bool _uploading = false;
  bool? _available;
  bool _availabilityUpdating = false;
  String? _uploadError;
  bool _sharingLocation = false;
  bool _startingLocation = false;
  String? _locationError;
  DateTime? _lastLocationSentAt;
  StreamSubscription<Position>? _locationSubscription;

  @override
  void initState() {
    super.initState();
    _available = ref.read(driverAuthProvider).valueOrNull?.available ?? false;
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _locationSubscription?.cancel();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (!_sharingLocation) return;
    if (state == AppLifecycleState.paused || state == AppLifecycleState.inactive ||
        state == AppLifecycleState.detached) {
      _locationSubscription?.cancel();
      _locationSubscription = null;
    } else if (state == AppLifecycleState.resumed) {
      unawaited(_resumeLocationStream());
    }
  }

  Future<void> _sendLocation(Position position) async {
    try {
      await ref.read(driverApiClientProvider).request<Map<String, dynamic>>(
        method: 'PATCH',
        path: '/drivers/me/location',
        data: {'latitude': position.latitude, 'longitude': position.longitude},
        parser: (data) => Map<String, dynamic>.from(data as Map),
      );
      if (mounted) {
        setState(() {
          _lastLocationSentAt = DateTime.now();
          _locationError = null;
        });
      }
    } catch (error) {
      if (mounted) setState(() => _locationError = 'Envoi GPS impossible : $error');
    }
  }

  Future<void> _resumeLocationStream() async {
    if (!_sharingLocation || _locationSubscription != null) return;
    try {
      if (!await Geolocator.isLocationServiceEnabled()) {
        if (mounted) setState(() => _locationError = 'Activez le service de localisation du téléphone.');
        return;
      }
      final permission = await Geolocator.checkPermission();
      if (permission != LocationPermission.whileInUse && permission != LocationPermission.always) {
        if (mounted) setState(() => _locationError = 'Autorisation GPS indisponible. Réactivez le partage de position.');
        return;
      }
      _locationSubscription = Geolocator.getPositionStream(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          distanceFilter: 25,
        ),
      ).listen(
        (position) => unawaited(_sendLocation(position)),
        onError: (Object error) {
          if (mounted) setState(() => _locationError = 'Lecture GPS interrompue : $error');
        },
      );
    } catch (error) {
      if (mounted) setState(() => _locationError = 'Suivi GPS indisponible : $error');
    }
  }

  Future<void> _startLocationSharing() async {
    if (_startingLocation || _sharingLocation) return;
    setState(() { _startingLocation = true; _locationError = null; });
    try {
      if (!await Geolocator.isLocationServiceEnabled()) {
        await Geolocator.openLocationSettings();
        throw StateError('Activez la localisation puis réessayez.');
      }
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }
      if (permission == LocationPermission.deniedForever) {
        await Geolocator.openAppSettings();
        throw StateError('Autorisation refusée. Modifiez-la dans les paramètres de l’application.');
      }
      if (permission == LocationPermission.denied) {
        throw StateError('Autorisation GPS refusée.');
      }
      if (mounted) setState(() => _sharingLocation = true);
      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 20),
        ),
      );
      await _sendLocation(position);
      await _resumeLocationStream();
    } catch (error) {
      if (mounted) {
        setState(() {
          _sharingLocation = false;
          _locationError = error.toString().replaceFirst('Bad state: ', '');
        });
      }
      await _locationSubscription?.cancel();
      _locationSubscription = null;
    } finally {
      if (mounted) setState(() => _startingLocation = false);
    }
  }

  Future<void> _stopLocationSharing() async {
    setState(() { _sharingLocation = false; _locationError = null; });
    await _locationSubscription?.cancel();
    _locationSubscription = null;
  }
  Future<void> _setAvailability(bool available) async {
    if (_availabilityUpdating) return;
    final previous = _available ?? false;
    setState(() { _availabilityUpdating = true; _available = available; });
    try {
      await ref.read(driverApiClientProvider).request<Map<String, dynamic>>(
        method: 'PATCH',
        path: '/drivers/me/availability',
        data: {'available': available},
        parser: (data) => Map<String, dynamic>.from(data as Map),
      );
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(
          content: Text(available ? 'Vous êtes disponible pour les livraisons.' : 'Vous êtes maintenant indisponible.'),
        ));
      }
    } catch (error) {
      if (mounted) {
        setState(() => _available = previous);
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(error.toString())));
      }
    } finally {
      if (mounted) setState(() => _availabilityUpdating = false);
    }
  }

  Future<void> _upload() async {
    final selection = await FilePicker.platform.pickFiles(type: FileType.custom,
      allowedExtensions: const ['pdf', 'jpg', 'jpeg', 'png']);
    if (selection == null || selection.files.isEmpty) return;
    final file = selection.files.single, path = selection.files.single.path;
    if (path == null) { setState(() => _uploadError = 'Impossible de lire ce fichier local.'); return; }
    if (file.size > 10 * 1024 * 1024) { setState(() => _uploadError = 'Le fichier dépasse la limite de 10 Mo.'); return; }
    setState(() { _uploading = true; _uploadError = null; });
    try {
      final api = ref.read(driverApiClientProvider);
      await api.request<Map<String, dynamic>>(method: 'POST', path: '/drivers/me/documents',
        data: FormData.fromMap({'type': _selectedType, 'file': await MultipartFile.fromFile(path, filename: file.name)}),
        parser: (data) => Map<String, dynamic>.from(data as Map));
      ref.invalidate(driverDocumentsProvider);
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Document transmis pour vérification.')));
    } catch (error) { if (mounted) setState(() => _uploadError = error.toString()); }
    finally { if (mounted) setState(() => _uploading = false); }
  }
  @override
  Widget build(BuildContext context) {
    final session = ref.watch(driverAuthProvider).valueOrNull;
    final documents = ref.watch(driverDocumentsProvider);
    return Scaffold(appBar: AppBar(title: const Text('Mes justificatifs'),
      actions: [
        IconButton(
          tooltip: 'Mes livraisons',
          onPressed: () => Navigator.of(context).push(
            MaterialPageRoute<void>(builder: (_) => const DriverDeliveriesScreen()),
          ),
          icon: const Icon(Icons.local_shipping_outlined),
        ),
        IconButton(
          tooltip: 'Mes collectes COD',
          onPressed: () => Navigator.of(context).push(
            MaterialPageRoute<void>(builder: (_) => const CashCollectionsScreen()),
          ),
          icon: const Icon(Icons.payments_outlined),
        ),
        IconButton(tooltip: 'Déconnexion', onPressed: () => ref.read(driverAuthProvider.notifier).logout(), icon: const Icon(Icons.logout)),
      ]),
      body: RefreshIndicator(onRefresh: () async => ref.invalidate(driverDocumentsProvider),
        child: ListView(padding: const EdgeInsets.all(16), children: [
          Card(child: ListTile(leading: const CircleAvatar(child: Icon(Icons.person_outline)),
            title: Text(session?.name ?? 'Livreur'), subtitle: Text(session?.phone ?? ''),
            trailing: Chip(label: Text(session?.status ?? '')))),
          const SizedBox(height: 12),
          Card(child: SwitchListTile(
            secondary: Icon(_available == true ? Icons.check_circle_outline : Icons.pause_circle_outline),
            title: const Text('Disponible pour les livraisons'),
            subtitle: Text(_available == true
              ? 'Vous pouvez recevoir de nouvelles affectations.'
              : 'Vous ne recevrez pas de nouvelles affectations.'),
            value: _available ?? (session?.available ?? false),
            onChanged: _availabilityUpdating ? null : _setAvailability,
          )),
          const SizedBox(height: 16),
          Card(child: SwitchListTile(
            secondary: const Icon(Icons.my_location),
            title: const Text('Partager ma position'),
            subtitle: Text(_locationError ??
              (_sharingLocation
                ? (_lastLocationSentAt == null
                    ? 'Partage actif pendant l’utilisation de l’application.'
                    : 'Partage actif · Envoyée à ${TimeOfDay.fromDateTime(_lastLocationSentAt!).format(context)}')
                : 'Désactivé. Activez-le pendant vos livraisons.')),
            value: _sharingLocation,
            onChanged: _startingLocation ? null : (enabled) {
              if (enabled) {
                unawaited(_startLocationSharing());
              } else {
                unawaited(_stopLocationSharing());
              }
            },
          )),
          const SizedBox(height: 16), Text('Déposer un document', style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 8), const Text('PDF, JPG ou PNG · 10 Mo maximum. Après un refus, vous pouvez transmettre une nouvelle version ; l’historique précédent est conservé.'),
          const SizedBox(height: 12),
          DropdownButtonFormField<String>(initialValue: _selectedType,
            decoration: const InputDecoration(labelText: 'Type de justificatif', border: OutlineInputBorder()),
            items: _types.entries.map((e) => DropdownMenuItem(value: e.key, child: Text(e.value))).toList(),
            onChanged: _uploading ? null : (v) { if (v != null) setState(() => _selectedType = v); }),
          const SizedBox(height: 12),
          FilledButton.icon(onPressed: _uploading ? null : _upload,
            icon: _uploading ? const SizedBox(height: 18, width: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.upload_file),
            label: Text(_uploading ? 'Envoi en cours…' : 'Choisir et envoyer')),
          if (_uploadError != null) ...[const SizedBox(height: 8), Text(_uploadError!, style: TextStyle(color: Theme.of(context).colorScheme.error))],
          const SizedBox(height: 24),
          Row(children: [Expanded(child: Text('Historique des documents', style: Theme.of(context).textTheme.titleLarge)),
            IconButton(tooltip: 'Actualiser', onPressed: () => ref.invalidate(driverDocumentsProvider), icon: const Icon(Icons.refresh))]),
          documents.when(loading: () => const Padding(padding: EdgeInsets.all(24), child: Center(child: CircularProgressIndicator())),
            error: (error, _) => Card(child: Padding(padding: const EdgeInsets.all(16), child: Text('Chargement impossible : $error'))),
            data: (items) => items.isEmpty
              ? const Card(child: Padding(padding: EdgeInsets.all(20), child: Text('Aucun justificatif transmis pour le moment.')))
              : Column(children: items.map((d) => _DocumentTile(document: d)).toList())),
        ])));
  }
}
class _DocumentTile extends StatelessWidget {
  const _DocumentTile({required this.document});
  final DriverDocument document;
  @override
  Widget build(BuildContext context) {
    final Color color = document.status == 'APPROVED' ? Colors.green : document.status == 'REJECTED' ? Colors.red : Colors.orange;
    final label = document.status == 'APPROVED' ? 'Validé' : document.status == 'REJECTED' ? 'Refusé' : 'À examiner';
    return Card(margin: const EdgeInsets.only(bottom: 10), child: ListTile(
      leading: const Icon(Icons.description_outlined),
      title: Text(_types[document.type] ?? document.type),
      subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(document.originalName), Text('${(document.size / 1048576).toStringAsFixed(2)} Mo'),
        if (document.reviewNote?.isNotEmpty == true) Text('Motif / note : ${document.reviewNote!}'),
        Text('Déposé le ${_date(document.createdAt)}'),
      ]),
      trailing: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
        Icon(Icons.circle, size: 10, color: color), const SizedBox(height: 4), Text(label, style: TextStyle(color: color)),
      ]), isThreeLine: true));
  }
  String _date(DateTime d) => '${d.day.toString().padLeft(2, '0')}/${d.month.toString().padLeft(2, '0')}/${d.year}';
}


class _DriverOrder {
  const _DriverOrder({required this.id, required this.status, required this.shopName,
    required this.customerName, required this.paymentMethod, required this.totalAmount});
  factory _DriverOrder.fromJson(Map<String, dynamic> json) {
    int amount(dynamic value) => value is num ? value.toInt() : int.tryParse(value?.toString() ?? '') ?? 0;
    final shop = Map<String, dynamic>.from(json['shop'] as Map? ?? const {});
    final customer = Map<String, dynamic>.from(json['customer'] as Map? ?? const {});
    return _DriverOrder(
      id: json['id'] as String,
      status: json['status'] as String? ?? 'UNKNOWN',
      shopName: shop['name'] as String? ?? 'Boutique',
      customerName: customer['name'] as String? ?? 'Client',
      paymentMethod: json['paymentMethod'] as String? ?? '',
      totalAmount: amount(json['totalAmount']),
    );
  }
  final String id, status, shopName, customerName, paymentMethod;
  final int totalAmount;
}

class DriverDeliveriesScreen extends ConsumerStatefulWidget {
  const DriverDeliveriesScreen({super.key});
  @override
  ConsumerState<DriverDeliveriesScreen> createState() => _DriverDeliveriesScreenState();
}

class _DriverDeliveriesScreenState extends ConsumerState<DriverDeliveriesScreen> {
  bool _loading = true;
  String? _error;
  List<_DriverOrder> _orders = const [];

  String _money(int value) {
    final digits = value.toString();
    final out = StringBuffer();
    for (var i = 0; i < digits.length; i++) {
      if (i > 0 && (digits.length - i) % 3 == 0) out.write(' ');
      out.write(digits[i]);
    }
    return '$out F CFA';
  }

  Future<void> _load() async {
    if (mounted) setState(() { _loading = true; _error = null; });
    try {
      final result = await ref.read(driverApiClientProvider).request<Map<String, dynamic>>(
        path: '/orders',
        queryParameters: {'page': 1, 'limit': 50},
        parser: (data) => Map<String, dynamic>.from(data as Map),
      );
      final items = (result['items'] as List? ?? const [])
        .map((row) => _DriverOrder.fromJson(Map<String, dynamic>.from(row as Map)))
        .where((order) => order.status == 'CONFIRMED' || order.status == 'DELIVERING' || order.status == 'DELIVERED')
        .toList();
      if (mounted) setState(() => _orders = items);
    } catch (error) {
      if (mounted) setState(() => _error = error.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  void initState() { super.initState(); Future.microtask(_load); }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Mes livraisons'), actions: [
      IconButton(tooltip: 'Actualiser', onPressed: _loading ? null : _load, icon: const Icon(Icons.refresh)),
    ]),
    body: RefreshIndicator(onRefresh: _load, child: _loading && _orders.isEmpty
      ? ListView(children: const [SizedBox(height: 220, child: Center(child: CircularProgressIndicator()))])
      : _error != null && _orders.isEmpty
        ? ListView(padding: const EdgeInsets.all(20), children: [
            const Icon(Icons.cloud_off_outlined, size: 44),
            const SizedBox(height: 12),
            Text(_error!, textAlign: TextAlign.center),
            Center(child: TextButton.icon(onPressed: _load, icon: const Icon(Icons.refresh), label: const Text('Réessayer'))),
          ])
        : _orders.isEmpty
          ? ListView(padding: const EdgeInsets.all(24), children: const [
              Icon(Icons.local_shipping_outlined, size: 48),
              SizedBox(height: 12),
              Text('Aucune livraison ne vous est affectée pour le moment.', textAlign: TextAlign.center),
            ])
          : ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: _orders.length,
              separatorBuilder: (_, _) => const SizedBox(height: 10),
              itemBuilder: (context, index) {
                final order = _orders[index];
                final active = order.status == 'DELIVERING';
                return Card(child: Padding(padding: const EdgeInsets.all(14), child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [
                      const Icon(Icons.storefront_outlined, size: 19),
                      const SizedBox(width: 8),
                      Expanded(child: Text(order.shopName, style: Theme.of(context).textTheme.titleMedium)),
                      Chip(label: Text(active ? 'En cours' : 'À démarrer'),
                        visualDensity: VisualDensity.compact),
                    ]),
                    Text('Commande ${order.id.substring(0, 8)} · ${order.customerName}'),
                    const SizedBox(height: 6),
                    Text(_money(order.totalAmount), style: Theme.of(context).textTheme.titleSmall),
                    const SizedBox(height: 10),
                    Align(alignment: Alignment.centerLeft, child: OutlinedButton.icon(
                      onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(
                        builder: (_) => DriverDeliveryDetailScreen(orderId: order.id, onChanged: _load),
                      )),
                      icon: const Icon(Icons.visibility_outlined, size: 18),
                      label: const Text('Ouvrir la livraison'),
                    )),
                  ],
                )));
              },
            )),
  );
}

class DriverDeliveryDetailScreen extends ConsumerStatefulWidget {
  const DriverDeliveryDetailScreen({super.key, required this.orderId, required this.onChanged});
  final String orderId;
  final Future<void> Function() onChanged;
  @override
  ConsumerState<DriverDeliveryDetailScreen> createState() => _DriverDeliveryDetailScreenState();
}

class _DriverDeliveryDetailScreenState extends ConsumerState<DriverDeliveryDetailScreen> {
  bool _loading = true;
  bool _busy = false;
  String? _error;
  Map<String, dynamic>? _order;

  Future<void> _load() async {
    try {
      final result = await ref.read(driverApiClientProvider).request<Map<String, dynamic>>(
        path: '/orders/${widget.orderId}',
        parser: (data) => Map<String, dynamic>.from(data as Map),
      );
      if (mounted) setState(() { _order = result; _error = null; });
    } catch (error) {
      if (mounted) setState(() => _error = error.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _startDelivery() async {
    setState(() => _busy = true);
    try {
      await ref.read(driverApiClientProvider).request<Map<String, dynamic>>(
        method: 'PATCH', path: '/orders/${widget.orderId}/status',
        data: {'status': 'DELIVERING'},
        parser: (data) => Map<String, dynamic>.from(data as Map),
      );
      await _load();
      await widget.onChanged();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Livraison démarrée.')),
        );
      }
    } catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(error.toString())));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _confirmWithOtp() async {
    final controller = TextEditingController();
    final formKey = GlobalKey<FormState>();
    final otp = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Confirmer la remise au client'),
        content: Form(key: formKey, child: TextFormField(
          controller: controller,
          autofocus: true,
          keyboardType: TextInputType.number,
          maxLength: 6,
          decoration: const InputDecoration(labelText: 'Code à 6 chiffres', border: OutlineInputBorder()),
          validator: (value) => RegExp(r'^[0-9]{6}$').hasMatch(value?.trim() ?? '')
            ? null : 'Saisissez le code à 6 chiffres communiqué par le client.',
        )),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Annuler')),
          FilledButton(onPressed: () {
            if (formKey.currentState!.validate()) Navigator.pop(ctx, controller.text.trim());
          }, child: const Text('Confirmer')),
        ],
      ),
    );
    controller.dispose();
    if (otp == null) return;
    setState(() => _busy = true);
    try {
      await ref.read(driverApiClientProvider).request<Map<String, dynamic>>(
        method: 'POST', path: '/delivery/orders/${widget.orderId}/confirm',
        data: {'otp': otp},
        parser: (data) => Map<String, dynamic>.from(data as Map),
      );
      await _load();
      await widget.onChanged();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Livraison confirmée.')),
        );
      }
    } catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(error.toString())));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  void initState() { super.initState(); Future.microtask(_load); }

  @override
  Widget build(BuildContext context) {
    final order = _order;
    final status = order?['status'] as String? ?? '';
    final items = order?['items'] as List? ?? const [];
    final shop = Map<String, dynamic>.from(order?['shop'] as Map? ?? const {});
    final customer = Map<String, dynamic>.from(order?['customer'] as Map? ?? const {});
    return Scaffold(
      appBar: AppBar(title: const Text('Détail de la livraison')),
      body: _loading
        ? const Center(child: CircularProgressIndicator())
        : _error != null
          ? Center(child: Padding(padding: const EdgeInsets.all(20), child: Text(_error!, textAlign: TextAlign.center)))
          : ListView(padding: const EdgeInsets.all(16), children: [
              Card(child: ListTile(
                title: Text('Commande ${widget.orderId.substring(0, 8)}'),
                subtitle: Text('Statut : $status'),
                trailing: IconButton(tooltip: 'Actualiser', onPressed: _load, icon: const Icon(Icons.refresh)),
              )),
              Card(child: Column(children: [
                ListTile(leading: const Icon(Icons.storefront_outlined), title: Text(shop['name'] as String? ?? 'Boutique')),
                ListTile(leading: const Icon(Icons.person_outline), title: Text(customer['name'] as String? ?? 'Client')),
                ListTile(leading: const Icon(Icons.payments_outlined), title: Text(order?['paymentMethod'] as String? ?? 'Paiement')),
                ListTile(leading: const Icon(Icons.receipt_long_outlined), title: Text('${order?['totalAmount'] ?? '—'} F CFA')),
              ])),
              Text('Articles', style: Theme.of(context).textTheme.titleLarge),
              ...items.map((raw) {
                final item = Map<String, dynamic>.from(raw as Map);
                return ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(item['product'] is Map
                    ? (item['product']['name'] as String? ?? 'Article') : 'Article'),
                  subtitle: Text('Quantité : ${item['quantity'] ?? '—'}'),
                );
              }),
              const SizedBox(height: 12),
              if (status == 'CONFIRMED')
                FilledButton.icon(
                  onPressed: _busy ? null : _startDelivery,
                  icon: const Icon(Icons.play_arrow),
                  label: Text(_busy ? 'Mise à jour…' : 'Démarrer la livraison'),
                ),
              if (status == 'DELIVERING')
                FilledButton.icon(
                  onPressed: _busy ? null : _confirmWithOtp,
                  icon: const Icon(Icons.verified_outlined),
                  label: Text(_busy ? 'Confirmation…' : 'Confirmer avec le code client'),
                ),
              if (status == 'DELIVERED')
                const ListTile(leading: Icon(Icons.check_circle, color: Colors.green), title: Text('Livraison terminée')),
            ]),
    );
  }
}
).hasMatch(value?.trim() ?? '')
            ? null : 'Saisissez le code à 6 chiffres communiqué par le client.',
        )),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Annuler')),
          FilledButton(onPressed: () {
            if (formKey.currentState!.validate()) Navigator.pop(ctx, controller.text.trim());
          }, child: const Text('Confirmer')),
        ],
      ),
    );
    controller.dispose();
    if (otp == null) return;
    setState(() => _busy = true);
    try {
      await ref.read(driverApiClientProvider).request<Map<String, dynamic>>(
        method: 'POST', path: '/delivery/orders/${widget.orderId}/confirm',
        data: {'otp': otp},
        parser: (data) => Map<String, dynamic>.from(data as Map),
      );
      await _load();
      await widget.onChanged();
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Livraison confirmée.')),
        );
      }
    } catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(error.toString())));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  void initState() { super.initState(); Future.microtask(_load); }

  @override
  Widget build(BuildContext context) {
    final order = _order;
    final status = order?['status'] as String? ?? '';
    final items = order?['items'] as List? ?? const [];
    final shop = Map<String, dynamic>.from(order?['shop'] as Map? ?? const {});
    final customer = Map<String, dynamic>.from(order?['customer'] as Map? ?? const {});
    return Scaffold(
      appBar: AppBar(title: const Text('Détail de la livraison')),
      body: _loading
        ? const Center(child: CircularProgressIndicator())
        : _error != null
          ? Center(child: Padding(padding: const EdgeInsets.all(20), child: Text(_error!, textAlign: TextAlign.center)))
          : ListView(padding: const EdgeInsets.all(16), children: [
              Card(child: ListTile(
                title: Text('Commande ${widget.orderId.substring(0, 8)}'),
                subtitle: Text('Statut : $status'),
                trailing: IconButton(tooltip: 'Actualiser', onPressed: _load, icon: const Icon(Icons.refresh)),
              )),
              Card(child: Column(children: [
                ListTile(leading: const Icon(Icons.storefront_outlined), title: Text(shop['name'] as String? ?? 'Boutique')),
                ListTile(leading: const Icon(Icons.person_outline), title: Text(customer['name'] as String? ?? 'Client')),
                ListTile(leading: const Icon(Icons.payments_outlined), title: Text(order?['paymentMethod'] as String? ?? 'Paiement')),
                ListTile(leading: const Icon(Icons.receipt_long_outlined), title: Text('${order?['totalAmount'] ?? '—'} F CFA')),
              ])),
              Text('Articles', style: Theme.of(context).textTheme.titleLarge),
              ...items.map((raw) {
                final item = Map<String, dynamic>.from(raw as Map);
                return ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(item['product'] is Map
                    ? (item['product']['name'] as String? ?? 'Article') : 'Article'),
                  subtitle: Text('Quantité : ${item['quantity'] ?? '—'}'),
                );
              }),
              const SizedBox(height: 12),
              if (status == 'CONFIRMED')
                FilledButton.icon(
                  onPressed: _busy ? null : _startDelivery,
                  icon: const Icon(Icons.play_arrow),
                  label: Text(_busy ? 'Mise à jour…' : 'Démarrer la livraison'),
                ),
              if (status == 'DELIVERING')
                FilledButton.icon(
                  onPressed: _busy ? null : _confirmWithOtp,
                  icon: const Icon(Icons.verified_outlined),
                  label: Text(_busy ? 'Confirmation…' : 'Confirmer avec le code client'),
                ),
              if (status == 'DELIVERED')
                const ListTile(leading: Icon(Icons.check_circle, color: Colors.green), title: Text('Livraison terminée')),
            ]),
    );
  }
}
