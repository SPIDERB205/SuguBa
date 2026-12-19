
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
  String? _uploadError;
  bool _sharingLocation = false;
  bool _startingLocation = false;
  String? _locationError;
  DateTime? _lastLocationSentAt;
  StreamSubscription<Position>? _locationSubscription;

  @override
  void initState() {
    super.initState();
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
