import { lineTotal } from './marketplace.js';
import type { CartLine } from '../types/marketplace';

export type CheckoutOrderPayload = {
  shopId: string;
  paymentMethod: 'CASH_ON_DELIVERY';
  notes?: string;
  items: Array<{
    variantId: string;
    quantity: number;
    expectedTotalPrice: number;
  }>;
};

export type CheckoutOrder = {
  shopId: string;
  shopName: string;
  payload: CheckoutOrderPayload;
};

export function buildCheckoutOrders(
  cart: CartLine[],
  deliveryNotes: string,
): CheckoutOrder[] {
  const groups = new Map<string, CartLine[]>();
  cart.forEach((line) => groups.set(
    line.product.shopId,
    [...(groups.get(line.product.shopId) ?? []), line],
  ));

  return Array.from(groups, ([shopId, lines]) => ({
    shopId,
    shopName: lines[0].product.shop.name,
    payload: {
      shopId,
      paymentMethod: 'CASH_ON_DELIVERY',
      ...(deliveryNotes.trim() ? { notes: deliveryNotes.trim() } : {}),
      items: lines.map((line) => ({
        variantId: line.variant.id,
        quantity: line.quantity,
        expectedTotalPrice: lineTotal(line.variant, line.quantity),
      })),
    },
  }));
}
