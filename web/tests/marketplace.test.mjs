import assert from 'node:assert/strict';
import test from 'node:test';
import { lineTotal, money, variantLabel } from '../dist/utils/marketplace.js';

function makeVariant(overrides = {}) {
  return {
    id: 'variant-1',
    size: null,
    color: null,
    price: 10,
    stockQty: 100,
    pricingMode: 'FLAT',
    priceTiers: [],
    ...overrides,
  };
}

test('uses the base unit price when no pricing tier applies', () => {
  assert.equal(lineTotal(makeVariant(), 3), 30);
});

test('FLAT pricing applies a tier only when its minimum quantity is reached', () => {
  const variant = makeVariant({
    pricingMode: 'FLAT',
    priceTiers: [{ minQuantity: 3, price: 8 }],
  });

  assert.equal(lineTotal(variant, 2), 20);
  assert.equal(lineTotal(variant, 3), 24);
});

test('FLAT pricing sorts tiers before selecting the applicable price', () => {
  const variant = makeVariant({
    pricingMode: 'FLAT',
    priceTiers: [
      { minQuantity: 5, price: 6 },
      { minQuantity: 3, price: 8 },
    ],
  });

  assert.equal(lineTotal(variant, 6), 36);
});

test('PROGRESSIVE pricing applies the tier price from its threshold unit', () => {
  const variant = makeVariant({
    pricingMode: 'PROGRESSIVE',
    priceTiers: [{ minQuantity: 3, price: 8 }],
  });

  assert.equal(lineTotal(variant, 2), 20);
  assert.equal(lineTotal(variant, 3), 28);
  assert.equal(lineTotal(variant, 4), 36);
});

test('PROGRESSIVE pricing combines multiple tiers in ascending quantity ranges', () => {
  const variant = makeVariant({
    pricingMode: 'PROGRESSIVE',
    priceTiers: [
      { minQuantity: 5, price: 6 },
      { minQuantity: 3, price: 8 },
    ],
  });

  assert.equal(lineTotal(variant, 6), 48);
});

test('line totals round unit prices to cents before multiplication', () => {
  assert.equal(lineTotal(makeVariant({ price: 10.005 }), 3), 30.03);
});

test('variant labels combine size and color, or fall back to Standard', () => {
  assert.equal(variantLabel(makeVariant()), 'Standard');
  assert.equal(variantLabel(makeVariant({ size: 'L' })), 'L');
  assert.equal(variantLabel(makeVariant({ size: 'L', color: 'Noir' })), 'L · Noir');
});

test('variant labels display color when size is absent', () => {
  assert.equal(variantLabel(makeVariant({ color: 'Noir' })), 'Noir');
});

test('formats numeric and string prices in French locale with FCFA', () => {
  assert.equal(money(1500), '1\u202f500 FCFA');
  assert.equal(money('2500.75'), '2\u202f500,75 FCFA');
});

test('limits displayed prices to two fractional digits', () => {
  assert.equal(money(1234.567), '1\u202f234,57 FCFA');
});

test('formats a zero price without fractional digits', () => {
  assert.equal(money(0), '0 FCFA');
});
