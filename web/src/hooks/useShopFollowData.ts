import { useEffect, useState } from 'react';
import { request } from '../services/api/client';
import type { View } from '../types/marketplace';

export function useShopFollowData(
  view: View,
  token: string,
  selectedShopId: string,
  selectedProductShopId: string,
  setError: (message: string) => void,
) {
  const [followedShops, setFollowedShops] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!token || (view !== 'shop' && view !== 'product')) return;
    const shopId = view === 'shop' ? selectedShopId : selectedProductShopId;
    if (!shopId) return;
    const controller = new AbortController();
    request<{ followed: boolean }>(`/catalog/shops/${shopId}/follow`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    }).then(({ followed }) => {
      setFollowedShops((current) => {
        const next = new Set(current);
        if (followed) next.add(shopId);
        else next.delete(shopId);
        return next;
      });
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Suivi de la boutique indisponible.');
    });
    return () => controller.abort();
  }, [view, token, selectedShopId, selectedProductShopId, setError]);

  return { followedShops, setFollowedShops };
}
