import { useState } from 'react';
import type { CartLine, Product, Variant } from '../types/marketplace';
import { lineTotal } from '../utils/marketplace';

export function useCartData(
  setError: (message: string) => void,
  setNotice: (message: string) => void,
) {
  const [cart, setCart] = useState<CartLine[]>([]);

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
