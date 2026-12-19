import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:suguba_shared/suguba_shared.dart';

import '../providers.dart';

class CatalogScreen extends ConsumerStatefulWidget {
  const CatalogScreen({super.key});

  @override
  ConsumerState<CatalogScreen> createState() => _CatalogScreenState();
}

class _CatalogScreenState extends ConsumerState<CatalogScreen> {
  final _search = TextEditingController();
  String _categoryId = '';
  String _neighborhood = '';
  String _submittedSearch = '';

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final products = ref.watch(
      catalogProvider((
        q: _submittedSearch,
        categoryId: _categoryId,
        neighborhood: _neighborhood,
        region: '',
        minPrice: null,
        maxPrice: null,
        sort: 'newest',
      )),
    );
    return Scaffold(
      appBar: AppBar(title: const Text('SuguBa • Acheter local')),
      body: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 4),
              child: SearchBar(
                controller: _search,
                hintText: 'Rechercher un produit',
                onSubmitted: (value) =>
                    setState(() => _submittedSearch = value.trim()),
                trailing: [
                  IconButton(
                    onPressed: () =>
                        setState(() => _submittedSearch = _search.text.trim()),
                    icon: const Icon(Icons.search),
                  ),
                ],
              ),
            ),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 12),
              child: Row(
                children: [
                  _neighborhoodChip('Tous', ''),
                  for (final item in const [
                    'Hamdallaye',
                    'ACI 2000',
                    'Badalabougou',
                  ])
                    _neighborhoodChip(item, item),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: TextField(
                decoration: const InputDecoration(
                  labelText: 'ID catégorie (optionnel)',
                  prefixIcon: Icon(Icons.category_outlined),
                ),
                onSubmitted: (value) =>
                    setState(() => _categoryId = value.trim()),
              ),
            ),
            const SizedBox(height: 8),
            Expanded(
              child: products.when(
                loading: () => const Center(child: CircularProgressIndicator()),
                error: (error, __) => _ApiError(
                  error: error,
                  onRetry: () => ref.invalidate(catalogProvider),
                ),
                data: (items) => items.isEmpty
                    ? const Center(child: Text('Aucun produit trouvé.'))
                    : GridView.builder(
                        padding: const EdgeInsets.all(12),
                        gridDelegate:
                            const SliverGridDelegateWithFixedCrossAxisCount(
                              crossAxisCount: 2,
                              mainAxisSpacing: 12,
                              crossAxisSpacing: 12,
                              childAspectRatio: .72,
                            ),
                        itemCount: items.length,
                        itemBuilder: (_, index) =>
                            _ProductCard(product: items[index]),
                      ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _neighborhoodChip(String label, String value) => Padding(
    padding: const EdgeInsets.only(right: 4),
    child: FilterChip(
      label: Text(label),
      selected: _neighborhood == value,
      onSelected: (_) => setState(() => _neighborhood = value),
    ),
  );
}

class _ProductCard extends StatelessWidget {
  const _ProductCard({required this.product});

  final Product product;

  @override
  Widget build(BuildContext context) {
    final lowest = product.variants
        .where((variant) => variant.stockQty > 0)
        .map((variant) => variant.price)
        .fold<double>(double.infinity, (a, b) => a < b ? a : b);
    return Card(
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () => context.push('/products/${product.id}'),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: product.images.isEmpty
                  ? Container(
                      width: double.infinity,
                      color: Colors.grey.shade200,
                      child: const Icon(Icons.image_outlined, size: 48),
                    )
                  : Image.network(
                      product.images.first.url,
                      width: double.infinity,
                      fit: BoxFit.cover,
                    ),
            ),
            Padding(
              padding: const EdgeInsets.all(10),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    product.name,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.titleSmall,
                  ),
                  const SizedBox(height: 4),
                  Text(
                    lowest.isFinite ? formatFcfa(lowest) : 'Indisponible',
                    style: const TextStyle(fontWeight: FontWeight.bold),
                  ),
                  Text(
                    '${product.shop?.name ?? ''} • ${product.shop?.neighborhood ?? ''}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.bodySmall,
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

class _ApiError extends StatelessWidget {
  const _ApiError({required this.error, required this.onRetry});

  final Object error;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) => Center(
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          error is ApiException
              ? (error as ApiException).message
              : error.toString(),
        ),
        TextButton(onPressed: onRetry, child: const Text('Réessayer')),
      ],
    ),
  );
}
