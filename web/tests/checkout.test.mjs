import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCheckoutPayload } from '../dist/utils/checkout.js';

function makeLine({
  shopId = 'shop-1',
  shopName = 'Boutique 1',
  variantId = 'variant-1',
  quantity = 2,
  price = 10,
} = {}) {
  return {
    product: { shopId, shop: { name: shopName } },
    variant: { id: variantId, size: null, color: null, price, stockQty: 100, pricingMode: 'FLAT', priceTiers: [] },
    quantity,
  };
}

const destination = {
  deliveryAddress: '  Rue 123, porte bleue  ',
  deliveryNeighborhood: '  ACI 2000 ',
  deliveryLatitude: 12.6392,
  deliveryLongitude: -8.0029,
  deliveryNotes: '  Appeler à l’arrivée  ',
};

test('builds one parent checkout with every shop item and a shared destination', () => {
  const payload = buildCheckoutPayload([
    makeLine({ shopId: 'shop-1', variantId: 'variant-1' }),
    makeLine({ shopId: 'shop-2', shopName: 'Boutique 2', variantId: 'variant-2', quantity: 3 }),
    makeLine({ shopId: 'shop-1', variantId: 'variant-3', quantity: 1, price: 5 }),
  ], destination, 'checkout-key-123456');

  assert.equal(payload.idempotencyKey, 'checkout-key-123456');
  assert.equal(payload.deliveryAddress, 'Rue 123, porte bleue');
  assert.equal(payload.deliveryNeighborhood, 'ACI 2000');
  assert.equal(payload.deliveryLatitude, 12.6392);
  assert.equal(payload.deliveryLongitude, -8.0029);
  assert.equal(payload.notes, 'Appeler à l’arrivée');
  assert.deepEqual(payload.items, [
    { variantId: 'variant-1', quantity: 2, expectedTotalPrice: 20 },
    { variantId: 'variant-2', quantity: 3, expectedTotalPrice: 30 },
    { variantId: 'variant-3', quantity: 1, expectedTotalPrice: 5 },
  ]);
});

test('omits optional destination metadata when absent', () => {
  const payload = buildCheckoutPayload([makeLine()], {
    deliveryAddress: 'Quartier du Fleuve',
    deliveryNeighborhood: '',
    deliveryLatitude: null,
    deliveryLongitude: null,
    deliveryNotes: '   ',
  }, 'checkout-key-123456');

  assert.equal(payload.deliveryAddress, 'Quartier du Fleuve');
  assert.equal(Object.hasOwn(payload, 'deliveryNeighborhood'), false);
  assert.equal(Object.hasOwn(payload, 'deliveryLatitude'), false);
  assert.equal(Object.hasOwn(payload, 'deliveryLongitude'), false);
  assert.equal(Object.hasOwn(payload, 'notes'), false);
});

test('builds a GPS-only Mobile Money checkout without a manual address', () => {
  const payload = buildCheckoutPayload([makeLine()], {
    deliveryAddress: '',
    deliveryNeighborhood: '',
    deliveryLatitude: 12.6392,
    deliveryLongitude: -8.0029,
    deliveryNotes: '',
  }, 'checkout-key-123456', 'MOBILE_MONEY');

  assert.equal(payload.paymentMethod, 'MOBILE_MONEY');
  assert.equal(Object.hasOwn(payload, 'deliveryAddress'), false);
  assert.equal(payload.deliveryLatitude, 12.6392);
  assert.equal(payload.deliveryLongitude, -8.0029);
});
