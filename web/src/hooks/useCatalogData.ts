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
  const [catalogSort, setCatalogSort] = useState<'recommended' | 'newest' | 'name' | 'price_asc' | 'price_desc' | 'promotions'>('recommended');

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
    request<Page<Product>>(`/catalog/products?${params.toString()}`, { signal: controller.signal })
      .then(setProducts)
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setCatalogError(err instanceof Error ? err.message : 'Catalogue indisponible.');
      })
      .finally(() => { if (!controller.signal.aborted) setCatalogLoading(false); });
    return () => controller.abort();
  }, [productPage, catalogRefresh, catalogSearch, catalogCategoryId, catalogMinPrice, catalogMaxPrice, catalogInStock, catalogSort]);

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
    catalogSort, setCatalogSort,
  };
}
