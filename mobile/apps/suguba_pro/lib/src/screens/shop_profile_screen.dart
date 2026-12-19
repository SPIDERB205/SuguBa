import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:suguba_shared/suguba_shared.dart';

import '../providers.dart';

class ShopProfileScreen extends ConsumerStatefulWidget {
  const ShopProfileScreen({required this.shopId, super.key});
  final String shopId;
  @override
  ConsumerState<ShopProfileScreen> createState() => _ShopProfileScreenState();
}

class _ShopProfileScreenState extends ConsumerState<ShopProfileScreen> {
  final _form = GlobalKey<FormState>();
  final _fields = <String, TextEditingController>{
    for (final name in [
      'name',
      'description',
      'region',
      'neighborhood',
      'shopPhone',
      'whatsappPhone',
      'openingHours',
      'returnPolicy',
      'lowStockThreshold',
    ])
      name: TextEditingController(),
  };
  bool _loading = true, _saving = false, _loaded = false;
  String? _error;
  final _imagePicker = ImagePicker();
  final List<String> _bannerUrls = [];
  final List<XFile> _selectedBanners = [];
  final Map<String, Map<String, dynamic>> _weeklyHours = {
    'monday': {'closed': false, 'intervals': [{'open': '08:00', 'close': '18:00'}]},
    'tuesday': {'closed': false, 'intervals': [{'open': '08:00', 'close': '18:00'}]},
    'wednesday': {'closed': false, 'intervals': [{'open': '08:00', 'close': '18:00'}]},
    'thursday': {'closed': false, 'intervals': [{'open': '08:00', 'close': '18:00'}]},
    'friday': {'closed': false, 'intervals': [{'open': '08:00', 'close': '18:00'}]},
    'saturday': {'closed': false, 'intervals': [{'open': '08:00', 'close': '14:00'}]},
    'sunday': {'closed': true, 'intervals': []},
  };
  static const _dayLabels = {
    'monday': 'Lundi', 'tuesday': 'Mardi', 'wednesday': 'Mercredi',
    'thursday': 'Jeudi', 'friday': 'Vendredi', 'saturday': 'Samedi',
    'sunday': 'Dimanche',
  };

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  @override
  void dispose() {
    for (final field in _fields.values) {
      field.dispose();
    }
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final data = await ref
          .read(apiClientProvider)
          .request<Map<String, dynamic>>(
            path: '/shops/${widget.shopId}/profile',
            parser: (data) => Map<String, dynamic>.from(data as Map),
          );
      if (!mounted) return;
      for (final field in _fields.entries) {
        field.value.text = '${data[field.key] ?? ''}';
      }
      _bannerUrls
        ..clear()
        ..addAll((data['bannerUrls'] as List? ?? const []).whereType<String>());
      if (_bannerUrls.isEmpty && data['bannerUrl'] is String && (data['bannerUrl'] as String).isNotEmpty) {
        _bannerUrls.add(data['bannerUrl'] as String);
      }
      if (data['weeklyHours'] is Map) {
        _weeklyHours
          ..clear()
          ..addEntries((data['weeklyHours'] as Map).entries.map((entry) =>
            MapEntry(entry.key.toString(), Map<String, dynamic>.from(entry.value as Map))));
      }
      setState(() => _loaded = true);
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } on Exception catch (error) {
      if (mounted) setState(() => _error = error.toString());
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _pickBanners() async {
    final remaining = 10 - _bannerUrls.length - _selectedBanners.length;
    if (remaining <= 0) return;
    try {
      final images = await _imagePicker.pickMultiImage(imageQuality: 85);
      if (!mounted || images.isEmpty) return;
      setState(() => _selectedBanners.addAll(images.take(remaining)));
    } on Exception catch (error) {
      if (mounted) setState(() => _error = 'Sélection des images impossible : $error');
    }
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final client = ref.read(apiClientProvider);
      if (_selectedBanners.isNotEmpty) {
        final uploaded = await client.uploadImages(
          path: '/uploads/images',
          filePaths: _selectedBanners.map((image) => image.path).toList(),
        );
        _bannerUrls.addAll(uploaded);
        _selectedBanners.clear();
      }
      await client.request<void>(
            method: 'PATCH',
            path: '/shops/${widget.shopId}',
            data: {
              for (final entry in _fields.entries)
                entry.key: entry.key == 'lowStockThreshold'
                    ? int.parse(entry.value.text)
                    : entry.value.text.trim(),
              'bannerUrls': _bannerUrls,
              'bannerUrl': _bannerUrls.isEmpty ? '' : _bannerUrls.first,
              'weeklyHours': _weeklyHours,
            },
            parser: (_) {},
          );
      if (!mounted) return;
      try {
        await ref.read(authControllerProvider.notifier).refreshProfile();
      } on ApiException catch (error) {
        if (mounted) {
          setState(
            () => _error =
                'Profil enregistré, mais actualisation impossible : ${error.message}',
          );
        }
        return;
      }
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Profil de boutique enregistré.')),
        );
      }
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } on Exception catch (error) {
      if (mounted) setState(() => _error = error.toString());
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Widget _field(
    String key,
    String label, {
    bool required = false,
    int? maxLength,
    bool numeric = false,
  }) => TextFormField(
    controller: _fields[key],
    maxLength: maxLength,
    keyboardType: numeric ? TextInputType.number : TextInputType.text,
    inputFormatters: numeric ? [FilteringTextInputFormatter.digitsOnly] : null,
    decoration: InputDecoration(labelText: label),
    validator: (value) {
      final text = value?.trim() ?? '';
      if (required && text.isEmpty) return 'Ce champ est requis.';
      if (numeric &&
          (int.tryParse(text) == null || int.parse(text) > 1000000)) {
        return 'Saisissez un nombre entre 0 et 1 000 000.';
      }
      return null;
    },
  );

  List<Map<String, dynamic>> _intervals(String day) =>
      List<Map<String, dynamic>>.from(_weeklyHours[day]?['intervals'] as List? ?? const []);

  String _timeFor(String day, String key) {
    final intervals = _intervals(day);
    return intervals.isEmpty ? (key == 'open' ? '08:00' : '18:00') : intervals.first[key] as String;
  }

  Future<void> _setTime(String day, String key) async {
    final current = _timeFor(day, key).split(':');
    final picked = await showTimePicker(
      context: context,
      initialTime: TimeOfDay(hour: int.parse(current[0]), minute: int.parse(current[1])),
    );
    if (picked == null || !mounted) return;
    final range = _intervals(day).isEmpty
        ? <String, dynamic>{'open': '08:00', 'close': '18:00'}
        : Map<String, dynamic>.from(_intervals(day).first);
    range[key] = '${picked.hour.toString().padLeft(2, '0')}:${picked.minute.toString().padLeft(2, '0')}';
    setState(() => _weeklyHours[day] = {'closed': false, 'intervals': [range]});
  }

  Widget _hoursEditor() => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Align(alignment: Alignment.centerLeft, child: Text('Horaires d’ouverture', style: Theme.of(context).textTheme.titleMedium)),
      for (final day in _dayLabels.entries)
        Card(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            child: Column(
              children: [
                Row(
                  children: [
                    Expanded(child: Text(day.value, style: const TextStyle(fontWeight: FontWeight.w600))),
                    Checkbox(
                      value: _weeklyHours[day.key]?['closed'] == true,
                      onChanged: (closed) => setState(() => _weeklyHours[day.key] = {
                        'closed': closed == true,
                        'intervals': closed == true ? [] : [{'open': '08:00', 'close': '18:00'}],
                      }),
                    ),
                    const Text('Fermé'),
                  ],
                ),
                if (_weeklyHours[day.key]?['closed'] != true)
                  Row(
                    children: [
                      Expanded(child: TextButton(onPressed: () => _setTime(day.key, 'open'), child: Text('Ouverture : ${_timeFor(day.key, 'open')}'))),
                      Expanded(child: TextButton(onPressed: () => _setTime(day.key, 'close'), child: Text('Fermeture : ${_timeFor(day.key, 'close')}'))),
                    ],
                  ),
              ],
            ),
          ),
        ),
      const Align(alignment: Alignment.centerLeft, child: Text('Fuseau horaire : Bamako (GMT).')),
    ],
  );

  Widget _bannerEditor() => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Align(alignment: Alignment.centerLeft, child: Text('Bannières de la boutique', style: Theme.of(context).textTheme.titleMedium)),
      Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          for (var index = 0; index < _bannerUrls.length; index++)
            Stack(
              children: [
                Image.network(_bannerUrls[index], width: 104, height: 76, fit: BoxFit.cover),
                Positioned(
                  right: 0,
                  top: 0,
                  child: IconButton.filledTonal(
                    visualDensity: VisualDensity.compact,
                    onPressed: () => setState(() => _bannerUrls.removeAt(index)),
                    icon: const Icon(Icons.close, size: 16),
                  ),
                ),
              ],
            ),
          for (final file in _selectedBanners) Chip(label: Text(file.name)),
        ],
      ),
      Align(
        alignment: Alignment.centerLeft,
        child: OutlinedButton.icon(
          onPressed: _saving || _bannerUrls.length + _selectedBanners.length >= 10 ? null : _pickBanners,
          icon: const Icon(Icons.add_photo_alternate_outlined),
          label: const Text('Choisir plusieurs images'),
        ),
      ),
      const Align(alignment: Alignment.centerLeft, child: Text('10 images maximum · défilement automatique sur la boutique publique.')),
    ],
  );

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Profil de boutique')),
    body: _loading
        ? const Center(child: CircularProgressIndicator())
        : ListView(
            padding: const EdgeInsets.all(16),
            children: [
              if (_error != null) ...[
                Text(
                  _error!,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
                TextButton(
                  onPressed: _loading ? null : _load,
                  child: const Text('Recharger'),
                ),
              ],
              if (_loaded)
                Form(
                  key: _form,
                  child: Column(
                    children: [
                      _field('name', 'Nom', required: true, maxLength: 100),
                      _field('description', 'Description', maxLength: 500),
                      _field(
                        'region',
                        'Région',
                        required: true,
                        maxLength: 100,
                      ),
                      _field(
                        'neighborhood',
                        'Quartier',
                        required: true,
                        maxLength: 100,
                      ),
                      _field(
                        'shopPhone',
                        'Téléphone',
                        required: true,
                        maxLength: 30,
                      ),
                      _field('whatsappPhone', 'WhatsApp', maxLength: 30),
                      _field('openingHours', 'Ancien descriptif des horaires (facultatif)', maxLength: 200),
                      _bannerEditor(),
                      const SizedBox(height: 12),
                      _hoursEditor(),
                      _field(
                        'returnPolicy',
                        'Politique de retour',
                        maxLength: 500,
                      ),
                      _field(
                        'lowStockThreshold',
                        'Seuil de stock faible par variante',
                        required: true,
                        numeric: true,
                      ),
                      const Text(
                        'Les ruptures sont distinctes du stock faible.',
                      ),
                      const SizedBox(height: 12),
                      FilledButton(
                        onPressed: _saving ? null : _save,
                        child: Text(
                          _saving ? 'Enregistrement…' : 'Enregistrer',
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          ),
  );
}
