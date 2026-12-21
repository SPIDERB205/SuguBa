import { useEffect, useState } from 'react';
import { request } from '../services/api/client';
import type { Category, Page, Product } from '../types/marketplace';

export function useCatalogData() {
  const [products, setProducts] = useState<Page<Product> | null>(null);
  const [shopCategories, setShopCategories] = useState<Category[]>([]);
  const [productPage, setProductPage] = useState(1);
  const [catalogRefresh, setCatalogRefresh] = useState(0);
  const [catalogError, setCatalogError] = useState('');
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [selectedVariants, setSelectedVariants] = useState<Record<string, string>>({});
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCategoryId, setCatalogCategoryId] = useState('');
  const [catalogMinPrice, setCatalogMinPrice] = useState(0);
  const [catalogMaxPrice, setCatalogMaxPrice] = useState<number | ''>('');
  const [catalogInStock, setCatalogInStock] = useState(false);
  const [catalogSort, setCatalogSort] = useState<'recommended' | 'newest' | 'name' | 'price_asc' | 'price_desc' | 'best_selling' | 'promotions'>('recommended');
  const [catalogRegion, setCatalogRegion] = useState('');
  const [catalogNeighborhood, setCatalogNeighborhood] = useState('');
  const [catalogMinRating, setCatalogMinRating] = useState<number | ''>('');

  useEffect(() => {
    const controller = new AbortController();
    setCatalogLoading(true);
    setCatalogError('');
    const params = new URLSearchParams({
      page: String(productPage),
      pageSize: '20',
      sort: catalogSort,
    });
    if (catalogSearch.trim()) params.set('q', catalogSearch.trim());
    if (catalogCategoryId) params.set('categoryId', catalogCategoryId);
    if (catalogMinPrice > 0) params.set('minPrice', String(catalogMinPrice));
    if (catalogMaxPrice !== '') params.set('maxPrice', String(catalogMaxPrice));
    if (catalogInStock) params.set('inStockOnly', 'true');
    if (catalogRegion.trim()) params.set('region', catalogRegion.trim());
    if (catalogNeighborhood.trim()) params.set('neighborhood', catalogNeighborhood.trim());
    if (catalogMinRating !== '') params.set('minRating', String(catalogMinRating));
    request<Page<Product>>(`/catalog/products?${params.toString()}`, { signal: controller.signal })
      .then(setProducts)
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setCatalogError(err instanceof Error ? err.message : 'Catalogue indisponible.');
      })
      .finally(() => { if (!controller.signal.aborted) setCatalogLoading(false); });
    return () => controller.abort();
  }, [productPage, catalogRefresh, catalogSearch, catalogCategoryId, catalogMinPrice, catalogMaxPrice, catalogInStock, catalogSort, catalogRegion, catalogNeighborhood, catalogMinRating]);

  useEffect(() => {
    const controller = new AbortController();
    request<Category[]>('/catalog/categories', { signal: controller.signal })
      .then(setShopCategories)
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setCatalogError(err instanceof Error ? err.message : 'Catégories indisponibles.');
      });
    return () => controller.abort();
  }, [catalogRefresh]);

  return {
    products, setProducts, shopCategories, setShopCategories,
    productPage, setProductPage, catalogRefresh, setCatalogRefresh,
    catalogError, setCatalogError, catalogLoading, setCatalogLoading,
    selectedVariants, setSelectedVariants, catalogSearch, setCatalogSearch,
    catalogCategoryId, setCatalogCategoryId, catalogMinPrice, setCatalogMinPrice,
    catalogMaxPrice, setCatalogMaxPrice, catalogInStock, setCatalogInStock,
    catalogSort, setCatalogSort, catalogRegion, setCatalogRegion,
    catalogNeighborhood, setCatalogNeighborhood, catalogMinRating, setCatalogMinRating,
  };
}
