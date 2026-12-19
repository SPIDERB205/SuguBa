import { lineTotal } from './marketplace.js';
import type { CartLine } from '../types/marketplace';

export type CheckoutPayload = {
  idempotencyKey: string;
  paymentMethod: 'CASH_ON_DELIVERY' | 'MOBILE_MONEY';
  deliveryAddress?: string;
  deliveryNeighborhood?: string;
  deliveryLatitude?: number;
  deliveryLongitude?: number;
  notes?: string;
  items: Array<{
    variantId: string;
    quantity: number;
    expectedTotalPrice: number;
  }>;
};

export type CheckoutDestination = {
  deliveryAddress: string;
  deliveryNeighborhood: string;
  deliveryLatitude: number | null;
  deliveryLongitude: number | null;
  deliveryNotes: string;
};

export function buildCheckoutPayload(
  cart: CartLine[],
  destination: CheckoutDestination,
  idempotencyKey: string,
  paymentMethod: CheckoutPayload['paymentMethod'] = 'CASH_ON_DELIVERY',
): CheckoutPayload {
  return {
    idempotencyKey,
    paymentMethod,
    ...(destination.deliveryAddress.trim() ? { deliveryAddress: destination.deliveryAddress.trim() } : {}),
    ...(destination.deliveryNeighborhood.trim()
      ? { deliveryNeighborhood: destination.deliveryNeighborhood.trim() } : {}),
    ...(destination.deliveryLatitude !== null && destination.deliveryLongitude !== null
      ? { deliveryLatitude: destination.deliveryLatitude, deliveryLongitude: destination.deliveryLongitude } : {}),
    ...(destination.deliveryNotes.trim() ? { notes: destination.deliveryNotes.trim() } : {}),
    items: cart.map((line) => ({
      variantId: line.variant.id,
      quantity: line.quantity,
      expectedTotalPrice: lineTotal(line.variant, line.quantity),
    })),
  };
}
