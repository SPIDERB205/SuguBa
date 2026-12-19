import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCheckoutOrders } from '../dist/utils/checkout.js';

function makeLine({
  shopId = 'shop-1',
  shopName = 'Boutique 1',
  variantId = 'variant-1',
  quantity = 2,
  price = 10,
} = {}) {
  return {
    product: {
      shopId,
      shop: { name: shopName },
    },
    variant: {
      id: variantId,
      size: null,
      color: null,
      price,
      stockQty: 100,
      pricingMode: 'FLAT',
      priceTiers: [],
    },
    quantity,
  };
}

test('builds one order per shop and preserves the cart shop order', () => {
  const orders = buildCheckoutOrders([
    makeLine({ shopId: 'shop-1', variantId: 'variant-1' }),
    makeLine({ shopId: 'shop-2', shopName: 'Boutique 2', variantId: 'variant-2', quantity: 3 }),
    makeLine({ shopId: 'shop-1', variantId: 'variant-3', quantity: 1, price: 5 }),
  ], '');

  assert.deepEqual(orders, [
    {
      shopId: 'shop-1',
      shopName: 'Boutique 1',
      payload: {
        shopId: 'shop-1',
        paymentMethod: 'CASH_ON_DELIVERY',
        items: [
          { variantId: 'variant-1', quantity: 2, expectedTotalPrice: 20 },
          { variantId: 'variant-3', quantity: 1, expectedTotalPrice: 5 },
        ],
      },
    },
    {
      shopId: 'shop-2',
      shopName: 'Boutique 2',
      payload: {
        shopId: 'shop-2',
        paymentMethod: 'CASH_ON_DELIVERY',
        items: [
          { variantId: 'variant-2', quantity: 3, expectedTotalPrice: 30 },
        ],
      },
    },
  ]);
});

test('trims delivery notes and includes them in every shop order', () => {
  const orders = buildCheckoutOrders([
    makeLine(),
    makeLine({ shopId: 'shop-2', shopName: 'Boutique 2' }),
  ], '  Appeler à l’arrivée  ');

  assert.equal(orders[0].payload.notes, 'Appeler à l’arrivée');
  assert.equal(orders[1].payload.notes, 'Appeler à l’arrivée');
});

test('omits delivery notes when they contain only whitespace', () => {
  const [order] = buildCheckoutOrders([makeLine()], '   ');

  assert.equal(Object.hasOwn(order.payload, 'notes'), false);
});

test('returns no orders for an empty cart', () => {
  assert.deepEqual(buildCheckoutOrders([], 'Instructions'), []);
});
