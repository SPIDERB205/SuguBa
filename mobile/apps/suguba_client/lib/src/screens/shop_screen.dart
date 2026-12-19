import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:suguba_shared/suguba_shared.dart';

import '../providers.dart';

class ShopScreen extends ConsumerStatefulWidget {
  const ShopScreen({super.key, required this.shopId});

  final String shopId;

  @override
  ConsumerState<ShopScreen> createState() => _ShopScreenState();
}

class _ShopScreenState extends ConsumerState<ShopScreen> {
  int page = 1;

  @override
  Widget build(BuildContext context) {
    final shop = ref.watch(publicShopProvider(widget.shopId));
    final products = ref.watch(
      shopProductsProvider((shopId: widget.shopId, page: page)),
    );
    return Scaffold(
      appBar: AppBar(title: const Text('Boutique')),
      body: shop.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (error, _) => Center(
          child: Text(
            error is ApiException ? error.message : 'Boutique indisponible.',
          ),
        ),
        data: (shop) => ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if (shop.bannerUrls.isNotEmpty || (shop.bannerUrl?.isNotEmpty ?? false))
              ShopBannerCarousel(
                images: shop.bannerUrls.isNotEmpty ? shop.bannerUrls : [shop.bannerUrl!],
              ),
            Text(shop.name, style: Theme.of(context).textTheme.headlineSmall),
            Text('${shop.neighborhood} · ${shop.region}'),
            if (shop.isVerified) const Text('Boutique vérifiée'),
            if (shop.description != null && shop.description!.isNotEmpty)
              Text(shop.description!),
            if (shop.shopPhone.isNotEmpty)
              Text('Téléphone : ${shop.shopPhone}'),
            if (shop.weeklyHours != null && shop.weeklyHours!.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text('Horaires d’ouverture', style: Theme.of(context).textTheme.titleMedium),
              for (final entry in shop.weeklyHours!.entries)
                Builder(builder: (context) {
                  final value = Map<String, dynamic>.from(entry.value as Map);
                  final closed = value['closed'] == true;
                  final intervals = (value['intervals'] as List? ?? const []);
                  final times = intervals.map((item) {
                    final range = Map<String, dynamic>.from(item as Map);
                    return '${range['open']} – ${range['close']}';
                  }).join(' / ');
                  return Padding(
                    padding: const EdgeInsets.symmetric(vertical: 2),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(const {
                          'monday': 'Lundi', 'tuesday': 'Mardi', 'wednesday': 'Mercredi',
                          'thursday': 'Jeudi', 'friday': 'Vendredi', 'saturday': 'Samedi',
                          'sunday': 'Dimanche',
                        }[entry.key] ?? entry.key),
                        Text(closed ? 'Fermé' : times),
                      ],
                    ),
                  );
                }),
            ] else if (shop.openingHours != null && shop.openingHours!.isNotEmpty)
              Text('Horaires : ${shop.openingHours}'),
            if (shop.returnPolicy != null && shop.returnPolicy!.isNotEmpty)
              Text('Retours : ${shop.returnPolicy}'),
            const SizedBox(height: 20),
            Text('Produits', style: Theme.of(context).textTheme.titleLarge),
            products.when(
              loading: () => const Center(child: CircularProgressIndicator()),
              error: (error, _) => Column(
                children: [
                  Text(
                    error is ApiException
                        ? error.message
                        : 'Produits indisponibles.',
                  ),
                  TextButton(
                    onPressed: () => ref.invalidate(shopProductsProvider),
                    child: const Text('Réessayer'),
                  ),
                ],
              ),
              data: (result) => Column(
                children: [
                  if (result.items.isEmpty)
                    const Text('Aucun produit disponible.'),
                  for (final product in result.items)
                    ListTile(
                      leading: product.images.isEmpty
                          ? const Icon(Icons.inventory_2_outlined)
                          : Image.network(
                              product.images.first.url,
                              width: 52,
                              fit: BoxFit.cover,
                            ),
                      title: Text(product.name),
                      subtitle: Text(
                        product.variants.isEmpty
                            ? 'Indisponible'
                            : 'Prix de base : ${formatFcfa(product.variants.first.price)}',
                      ),
                      trailing: const Icon(Icons.chevron_right),
                      onTap: () => context.push('/products/${product.id}'),
                    ),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      TextButton(
                        onPressed: page > 1
                            ? () => setState(() => page--)
                            : null,
                        child: const Text('Précédent'),
                      ),
                      Text('Page $page'),
                      TextButton(
                        onPressed: page * 20 < result.total
                            ? () => setState(() => page++)
                            : null,
                        child: const Text('Suivant'),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}


class ShopBannerCarousel extends StatefulWidget {
  const ShopBannerCarousel({required this.images, super.key});
  final List<String> images;

  @override
  State<ShopBannerCarousel> createState() => _ShopBannerCarouselState();
}

class _ShopBannerCarouselState extends State<ShopBannerCarousel> {
  final PageController _controller = PageController();
  Timer? _timer;
  int _index = 0;

  @override
  void initState() {
    super.initState();
    _startAutoPlay();
  }

  @override
  void didUpdateWidget(covariant ShopBannerCarousel oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.images.join('|') != widget.images.join('|')) {
      _index = 0;
      if (_controller.hasClients) _controller.jumpToPage(0);
      _startAutoPlay();
    }
  }

  void _startAutoPlay() {
    _timer?.cancel();
    if (widget.images.length < 2) return;
    _timer = Timer.periodic(const Duration(seconds: 5), (_) {
      if (!mounted || !_controller.hasClients) return;
      final next = (_index + 1) % widget.images.length;
      _controller.animateToPage(
        next,
        duration: const Duration(milliseconds: 450),
        curve: Curves.easeInOut,
      );
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Column(
    children: [
      SizedBox(
        height: 190,
        child: ClipRRect(
          borderRadius: BorderRadius.circular(14),
          child: PageView.builder(
            controller: _controller,
            itemCount: widget.images.length,
            onPageChanged: (index) => setState(() => _index = index),
            itemBuilder: (context, index) => Image.network(
              widget.images[index],
              width: double.infinity,
              fit: BoxFit.cover,
              errorBuilder: (_, __, ___) => const ColoredBox(
                color: Color(0xFFECECEC),
                child: Center(child: Icon(Icons.storefront_outlined, size: 48)),
              ),
            ),
          ),
        ),
      ),
      if (widget.images.length > 1)
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: List.generate(widget.images.length, (index) => Icon(
            Icons.circle,
            size: 8,
            color: index == _index ? Theme.of(context).colorScheme.primary : Colors.grey,
          )),
        ),
    ],
  );
}
