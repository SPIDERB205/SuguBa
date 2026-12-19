import { useEffect, useState } from 'react';
import type { CartLine, Product, Variant } from '../types/marketplace';
import { lineTotal } from '../utils/marketplace';

const CART_STORAGE_KEY = 'suguba.customer.cart.v1';

function loadSavedCart(): CartLine[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((line): line is CartLine => Boolean(
      line && typeof line === 'object' &&
      'product' in line && line.product && typeof line.product === 'object' &&
      'id' in line.product && typeof line.product.id === 'string' &&
      'variant' in line && line.variant && typeof line.variant === 'object' &&
      'id' in line.variant && typeof line.variant.id === 'string' &&
      'quantity' in line && Number.isInteger(line.quantity) && Number(line.quantity) > 0
    ));
  } catch {
    return [];
  }
}

export function useCartData(
  setError: (message: string) => void,
  setNotice: (message: string) => void,
) {
  const [cart, setCart] = useState<CartLine[]>(loadSavedCart);

  useEffect(() => {
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      setError('Impossible de sauvegarder le panier sur cet appareil. Vérifiez l’espace disponible du navigateur.');
    }
  }, [cart, setError]);

  const addToCart = (product: Product, variant: Variant, amount = product.minOrderQty) => {
    setError('');
    const existing = cart.find((line) => line.variant.id === variant.id);
    const quantity = (existing?.quantity ?? 0) + amount;
    if (!Number.isInteger(amount) || amount < product.minOrderQty || quantity > variant.stockQty) {
      setError('La quantité demandée dépasse le stock disponible.');
      return;
    }
    setCart(existing
      ? cart.map((line) => line.variant.id === variant.id ? { ...line, quantity } : line)
      : [...cart, { product, variant, quantity }]);
    setNotice(`${product.name} a été ajouté au panier.`);
  };

  const total = cart.reduce((sum, line) => sum + lineTotal(line.variant, line.quantity), 0);
  const shopCount = new Set(cart.map((line) => line.product.shopId)).size;
  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);

  return { cart, setCart, addToCart, total, shopCount, cartCount };
}
