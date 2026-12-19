import { useEffect, useState } from 'react';
import { request } from '../services/api/client';
import type { ApiPage, Product, View } from '../types/marketplace';

export function useFavoritesData(
  token: string,
  view: View,
  refresh: number,
  setSectionError: (message: string) => void,
) {
  const [favorites, setFavorites] = useState<ApiPage<Product> | null>(null);
  const [favoritesPage, setFavoritesPage] = useState(1);

  useEffect(() => {
    if (!token || view !== 'favorites') return;
    const controller = new AbortController();
    setFavorites(null);
    setSectionError('');
    request<ApiPage<Product>>(`/favorites?page=${favoritesPage}&limit=20`, {
      headers: { Authorization: `Bearer ${token}` }, signal: controller.signal,
    }).then(setFavorites).catch((err: unknown) => {
      if (!controller.signal.aborted) setSectionError(err instanceof Error ? err.message : 'Favoris indisponibles.');
    });
    return () => controller.abort();
  }, [token, view, favoritesPage, refresh, setSectionError]);

  return { favorites, setFavorites, favoritesPage, setFavoritesPage };
}
