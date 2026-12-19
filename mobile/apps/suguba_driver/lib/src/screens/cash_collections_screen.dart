// ignore_for_file: deprecated_member_use
// Flutter 3.50 deprecates the umbrella material import; the app still uses its
// Material widgets throughout and will migrate imports in a dedicated pass.
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../providers.dart';

class _DriverCashCollection {
  const _DriverCashCollection({required this.orderId, required this.expectedAmount,
    required this.status, required this.orderStatus, required this.shopName, this.collectedAmount});
  factory _DriverCashCollection.fromJson(Map<String, dynamic> json) {
    final order = Map<String, dynamic>.from(json['order'] as Map? ?? const {});
    final shop = Map<String, dynamic>.from(order['shop'] as Map? ?? const {});
    int amount(dynamic value) => value is num ? value.toInt() : int.tryParse(value?.toString() ?? '') ?? 0;
    return _DriverCashCollection(
      orderId: json['orderId'] as String,
      expectedAmount: amount(json['expectedAmount']),
      collectedAmount: json['collectedAmount'] == null ? null : amount(json['collectedAmount']),
      status: json['status'] as String? ?? 'PENDING',
      orderStatus: order['status'] as String? ?? 'UNKNOWN',
      shopName: shop['name'] as String? ?? 'Boutique',
    );
  }
  final String orderId, status, orderStatus, shopName;
  final int expectedAmount;
  final int? collectedAmount;
}

class CashCollectionsScreen extends ConsumerStatefulWidget {
  const CashCollectionsScreen({super.key});
  @override
  ConsumerState<CashCollectionsScreen> createState() => _CashCollectionsScreenState();
}

class _CashCollectionsScreenState extends ConsumerState<CashCollectionsScreen> {
  bool _loading = true;
  bool _loadingMore = false;
  int _page = 1;
  int _totalPages = 1;
  String? _error;
  List<_DriverCashCollection> _items = const [];

  String _money(int? amount) {
    if (amount == null) return '—';
    final digits = amount.toString();
    final out = StringBuffer();
    for (var i = 0; i < digits.length; i++) {
      if (i > 0 && (digits.length - i) % 3 == 0) out.write(' ');
      out.write(digits[i]);
    }
    return '$out F CFA';
  }

  String _label(String status) => switch (status) {
    'PENDING' => 'À déclarer', 'DECLARED' => 'Déclarée', 'VERIFIED' => 'Vérifiée',
    'PARTIAL' => 'Partielle · à vérifier', 'DISPUTED' => 'En litige',
    'REMITTED' => 'Remise reçue', 'CANCELLED' => 'Annulée', _ => status,
  };

  Color _color(String status) => switch (status) {
    'REMITTED' || 'VERIFIED' => Colors.green.shade700,
    'DISPUTED' || 'PARTIAL' => Colors.deepOrange.shade700,
    _ => Theme.of(context).colorScheme.primary,
  };

  Future<void> _load({bool loadMore = false}) async {
    if (_loadingMore || (loadMore && _page >= _totalPages)) return;
    final requestedPage = loadMore ? _page + 1 : 1;
    if (loadMore) {
      setState(() => _loadingMore = true);
    } else {
      setState(() { _loading = true; _error = null; });
    }
    try {
      final result = await ref.read(driverApiClientProvider).request<Map<String, dynamic>>(
        path: '/delivery/orders/cash-collections/mine',
        queryParameters: {'page': requestedPage, 'limit': 20},
        parser: (data) => Map<String, dynamic>.from(data as Map),
      );
      final items = (result['items'] as List? ?? const [])
        .map((row) => _DriverCashCollection.fromJson(Map<String, dynamic>.from(row as Map)))
        .toList();
      final pagination = Map<String, dynamic>.from(result['pagination'] as Map? ?? const {});
      if (mounted) {
        setState(() {
          _items = loadMore ? [..._items, ...items] : items;
          _page = requestedPage;
          _totalPages = (pagination['totalPages'] as num?)?.toInt() ?? requestedPage;
        });
      }
    } catch (error) {
      if (mounted) {
        setState(() => _error = error.toString());
        if (loadMore) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('Impossible de charger les collectes suivantes.')),
          );
        }
      }
    } finally {
      if (mounted) {
        setState(() {
          if (loadMore) {
            _loadingMore = false;
          } else {
            _loading = false;
          }
        });
      }
    }
  }

  Future<void> _declare(_DriverCashCollection item) async {
    final amount = TextEditingController(text: item.expectedAmount.toString());
    final note = TextEditingController();
    final key = GlobalKey<FormState>();
    final data = await showDialog<Map<String, dynamic>>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Déclarer les espèces'),
        content: Form(key: key, child: Column(mainAxisSize: MainAxisSize.min, children: [
          Text('Commande ${item.orderId.substring(0, 8)} · ${item.shopName}'),
          const SizedBox(height: 12),
          Text('Montant attendu : ${_money(item.expectedAmount)}'),
          const SizedBox(height: 12),
          TextFormField(controller: amount, keyboardType: TextInputType.number,
            decoration: const InputDecoration(labelText: 'Montant encaissé (F CFA)', border: OutlineInputBorder()),
            validator: (value) {
              final parsed = int.tryParse(value?.trim() ?? '');
              if (parsed == null || parsed <= 0) return 'Saisissez un montant positif.';
              if (parsed > item.expectedAmount) return 'Le montant dépasse le montant attendu.';
              return null;
            }),
          const SizedBox(height: 10),
          TextFormField(controller: note, maxLength: 500, maxLines: 2,
            decoration: const InputDecoration(labelText: 'Note (facultative)', border: OutlineInputBorder())),
        ])),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Annuler')),
          FilledButton.icon(onPressed: () {
            if (!key.currentState!.validate()) return;
            Navigator.pop(ctx, {'amount': int.parse(amount.text.trim()), 'note': note.text.trim()});
          }, icon: const Icon(Icons.send_outlined), label: const Text('Transmettre')),
        ],
      ),
    );
    amount.dispose();
    note.dispose();
    if (data == null) return;
    try {
      await ref.read(driverApiClientProvider).request<Map<String, dynamic>>(
        method: 'POST',
        path: '/delivery/orders/${item.orderId}/cash-collection/declaration',
        data: data,
        parser: (response) => Map<String, dynamic>.from(response as Map),
      );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Déclaration transmise.')));
      await _load();
    } catch (error) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(error.toString())));
    }
  }

  @override
  void initState() { super.initState(); Future.microtask(_load); }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Mes collectes COD'), actions: [
      IconButton(tooltip: 'Actualiser', onPressed: _loading ? null : _load, icon: const Icon(Icons.refresh)),
    ]),
    body: RefreshIndicator(onRefresh: _load, child: _loading && _items.isEmpty
      ? ListView(children: [SizedBox(height: 220, child: Center(child: CircularProgressIndicator()))])
      : _error != null && _items.isEmpty
        ? ListView(padding: const EdgeInsets.all(20), children: [
            const Icon(Icons.cloud_off_outlined, size: 42), const SizedBox(height: 12),
            Text(_error!, textAlign: TextAlign.center),
            Center(child: TextButton.icon(onPressed: _load, icon: const Icon(Icons.refresh), label: const Text('Réessayer'))),
          ])
        : _items.isEmpty
          ? ListView(padding: EdgeInsets.all(24), children: [
              Icon(Icons.payments_outlined, size: 48),
              Text('Aucune collecte COD ne vous est affectée pour le moment.', textAlign: TextAlign.center),
            ])
          : ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: _items.length + (_page < _totalPages ? 1 : 0),
              separatorBuilder: (_, _) => const SizedBox(height: 10),
              itemBuilder: (context, index) {
                if (index >= _items.length) {
                  return Center(
                    child: OutlinedButton(
                      onPressed: _loadingMore ? null : () => _load(loadMore: true),
                      style: OutlinedButton.styleFrom(
                        minimumSize: const Size(0, 40),
                        padding: const EdgeInsets.symmetric(horizontal: 16),
                        visualDensity: VisualDensity.compact,
                      ),
                      child: _loadingMore
                          ? const SizedBox(
                              width: 16,
                              height: 16,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Text('Charger plus de collectes'),
                    ),
                  );
                }
                final item = _items[index];
                final canDeclare = item.status == 'PENDING' && item.orderStatus == 'DELIVERED';
                final color = _color(item.status);
                return Card(child: Padding(padding: const EdgeInsets.all(14), child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [
                      const Icon(Icons.storefront_outlined, size: 19), const SizedBox(width: 8),
                      Expanded(child: Text(item.shopName, style: Theme.of(context).textTheme.titleMedium)),
                      Flexible(child: Chip(label: Text(_label(item.status), style: TextStyle(color: color, fontSize: 11)),
                        backgroundColor: color.withValues(alpha: .08), visualDensity: VisualDensity.compact)),
                    ]),
                    Text('Commande ${item.orderId.substring(0, 8)} · ${item.orderStatus}'),
                    const SizedBox(height: 12),
                    Row(children: [
                      Expanded(child: _Amount(label: 'Attendu', value: _money(item.expectedAmount))),
                      Expanded(child: _Amount(label: 'Déclaré', value: _money(item.collectedAmount))),
                    ]),
                    if (canDeclare) ...[
                      const SizedBox(height: 12),
                      Align(
                        alignment: Alignment.centerLeft,
                        child: FilledButton.icon(
                          onPressed: () => _declare(item),
                          style: FilledButton.styleFrom(
                            minimumSize: const Size(0, 44),
                            padding: const EdgeInsets.symmetric(horizontal: 14),
                            visualDensity: VisualDensity.compact,
                          ),
                          icon: const Icon(Icons.payments_outlined, size: 18),
                          label: const Text('Déclarer les espèces'),
                        ),
                      ),
                    ] else if (item.status == 'PENDING')
                      const Padding(padding: EdgeInsets.only(top: 10),
                        child: Text('La déclaration sera disponible après confirmation de la livraison.')),
                  ],
                )));
              })),
  );
}

class _Amount extends StatelessWidget {
  const _Amount({required this.label, required this.value});
  final String label, value;
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
    Text(label, style: Theme.of(context).textTheme.labelMedium),
    const SizedBox(height: 3),
    Text(value, style: Theme.of(context).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
  ]);
}
