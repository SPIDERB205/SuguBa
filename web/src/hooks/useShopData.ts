import { useEffect, useState } from 'react';
import { request } from '../services/api/client';
import type { Page, Product, Shop, View } from '../types/marketplace';

export function useShopData(view: View, selectedShopId: string) {
  const [shops, setShops] = useState<Page<Shop> | null>(null);
  const [shopDetail, setShopDetail] = useState<Shop | null>(null);
  const [shopProducts, setShopProducts] = useState<Page<Product> | null>(null);
  const [shopProductsPage, setShopProductsPage] = useState(1);
  const [shopProductSearch, setShopProductSearch] = useState('');
  const [shopCategoryId, setShopCategoryId] = useState('');
  const [shopProductSort, setShopProductSort] = useState('recommended');
  const [shopDetailLoading, setShopDetailLoading] = useState(false);
  const [shopDetailError, setShopDetailError] = useState('');
  const [shopPage, setShopPage] = useState(1);
  const [shopsRefresh, setShopsRefresh] = useState(0);
  const [shopsSearch, setShopsSearch] = useState('');
  const [shopsNeighborhood, setShopsNeighborhood] = useState('');
  const [shopsVerifiedOnly, setShopsVerifiedOnly] = useState(false);
  const [shopsError, setShopsError] = useState('');
  const [shopsLoading, setShopsLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setShopsLoading(true);
    setShopsError('');
    const params = new URLSearchParams({ page: String(shopPage), pageSize: '20' });
    if (shopsSearch.trim()) params.set('q', shopsSearch.trim());
    if (shopsNeighborhood.trim()) params.set('neighborhood', shopsNeighborhood.trim());
    if (shopsVerifiedOnly) params.set('verifiedOnly', 'true');
    request<Page<Shop>>(`/catalog/shops?${params.toString()}`, { signal: controller.signal })
      .then(setShops)
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setShopsError(err instanceof Error ? err.message : 'Boutiques indisponibles.');
      })
      .finally(() => { if (!controller.signal.aborted) setShopsLoading(false); });
    return () => controller.abort();
  }, [shopPage, shopsRefresh, shopsSearch, shopsNeighborhood, shopsVerifiedOnly]);

  // The profile is fetched only when entering a shop or selecting another shop.
  useEffect(() => {
    if (view !== 'shop' || !selectedShopId) return;
    const controller = new AbortController();
    setShopDetailLoading(true);
    setShopDetailError('');
    request<Shop>(`/catalog/shops/${encodeURIComponent(selectedShopId)}`, { signal: controller.signal })
      .then(setShopDetail)
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setShopDetailError(err instanceof Error ? err.message : 'Boutique indisponible.');
      })
      .finally(() => { if (!controller.signal.aborted) setShopDetailLoading(false); });
    return () => controller.abort();
  }, [view, selectedShopId]);

  // Filters and pagination refresh only the product list, not the shop profile.
  useEffect(() => {
    if (view !== 'shop' || !selectedShopId) return;
    const controller = new AbortController();
    const params = new URLSearchParams({
      shopId: selectedShopId,
      page: String(shopProductsPage),
      pageSize: '20',
    });
    if (shopCategoryId) {
      const isShopCategory = shopDetail?.shop_categories?.some((category) => category.id === shopCategoryId);
      params.set(isShopCategory ? 'shopCategoryId' : 'categoryId', shopCategoryId);
    }
    if (shopProductSearch.trim()) params.set('q', shopProductSearch.trim());
    params.set('sort', shopProductSort);

    request<Page<Product>>(`/catalog/products?${params.toString()}`, { signal: controller.signal })
      .then(setShopProducts)
      .catch(() => undefined);
    return () => controller.abort();
  }, [view, selectedShopId, shopProductsPage, shopCategoryId, shopProductSearch, shopProductSort, shopDetail?.shop_categories]);

  return {
    shops, shopDetail, shopProducts, shopProductsPage, setShopProductsPage,
    shopProductSearch, setShopProductSearch, shopCategoryId, setShopCategoryId,
    shopProductSort, setShopProductSort,
    shopDetailLoading, shopDetailError, shopPage, setShopPage,
    shopsRefresh, setShopsRefresh, shopsError, shopsLoading,
    shopsSearch, setShopsSearch, shopsNeighborhood, setShopsNeighborhood,
    shopsVerifiedOnly, setShopsVerifiedOnly,
  };
}
