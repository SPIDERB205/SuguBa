import { PaymentMethod } from '@prisma/client';
import { createCheckoutSchema } from '../src/common/validation/schemas';

describe('createCheckoutSchema', () => {
  const valid = {
    idempotencyKey: 'checkout-2026-unique-0001',
    paymentMethod: PaymentMethod.MOBILE_MONEY,
    deliveryAddress: 'Rue 123, porte bleue, ACI 2000',
    items: [
      { variantId: 'variant-one', quantity: 2, expectedUnitPrice: 1000 },
      { variantId: 'variant-two', quantity: 1, expectedTotalPrice: 2500 },
    ],
  };

  it('accepts one checkout with items that may belong to different shops', () => {
    expect(createCheckoutSchema.parse(valid).items).toHaveLength(2);
  });

  it('rejects duplicate variants', () => {
    expect(() => createCheckoutSchema.parse({
      ...valid,
      items: [...valid.items, { variantId: 'variant-one', quantity: 1 }],
    })).toThrow();
  });

  it('requires a sufficiently long idempotency key', () => {
    expect(() => createCheckoutSchema.parse({ ...valid, idempotencyKey: 'short' })).toThrow();
  });

  it('rejects idempotency keys containing unsupported characters', () => {
    expect(() => createCheckoutSchema.parse({
      ...valid, idempotencyKey: 'checkout key with spaces',
    })).toThrow();
  });

  it('limits a checkout to 100 distinct variants', () => {
    const items = Array.from({ length: 101 }, (_, index) => ({
      variantId: `variant-${index}`, quantity: 1,
    }));
    expect(() => createCheckoutSchema.parse({ ...valid, items })).toThrow();
  });

  it('accepts an optional GPS destination when both coordinates are valid', () => {
    const parsed = createCheckoutSchema.parse({
      ...valid, deliveryLatitude: 12.6392, deliveryLongitude: -8.0029,
    });
    expect(parsed.deliveryLatitude).toBe(12.6392);
    expect(parsed.deliveryLongitude).toBe(-8.0029);
  });

  it('rejects a partial GPS coordinate pair', () => {
    expect(() => createCheckoutSchema.parse({
      ...valid, deliveryLatitude: 12.6392,
    })).toThrow();
  });

  it('rejects coordinates outside geographic bounds', () => {
    expect(() => createCheckoutSchema.parse({
      ...valid, deliveryLatitude: 95, deliveryLongitude: -8.0029,
    })).toThrow();
  });

  it('accepts GPS coordinates without a manual delivery address', () => {
    const parsed = createCheckoutSchema.parse({
      ...valid, deliveryAddress: undefined, deliveryLatitude: 12.6392, deliveryLongitude: -8.0029,
    });
    expect(parsed.deliveryAddress).toBeUndefined();
    expect(parsed.deliveryLatitude).toBe(12.6392);
  });

  it('requires an address when no GPS destination is supplied', () => {
    expect(() => createCheckoutSchema.parse({
      ...valid, deliveryAddress: undefined,
    })).toThrow();
  });

  it('accepts cash on delivery for a multi-shop checkout', () => {
    const parsed = createCheckoutSchema.parse({
      ...valid, paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
    });
    expect(parsed.paymentMethod).toBe(PaymentMethod.CASH_ON_DELIVERY);
  });
});
