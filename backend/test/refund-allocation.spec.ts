import { allocateRefund } from '../src/refunds/refund-allocation';

describe('allocateRefund', () => {
  const base = {
    commissionBase: 10_000,
    grossPlatformCommission: 1_500,
    alreadyRefundedProduct: 0,
  };

  it('rétrocède la commission sur les produits et rend la livraison à la boutique', () => {
    expect(allocateRefund({ ...base, productRefund: 1_000, deliveryRefund: 200 })).toEqual({
      platformProductRefund: 150,
      merchantProductRefund: 850,
      merchantDeliveryRefund: 200,
    });
  });

  it('évite les écarts d’arrondi sur des remboursements successifs', () => {
    const first = allocateRefund({ ...base, productRefund: 1, deliveryRefund: 0 });
    const second = allocateRefund({ ...base, alreadyRefundedProduct: 1, productRefund: 1, deliveryRefund: 0 });
    expect(first.platformProductRefund + second.platformProductRefund).toBe(0);
    expect(first.merchantProductRefund + second.merchantProductRefund).toBe(2);
  });

  it('refuse un remboursement produit supérieur au solde remboursable', () => {
    expect(() => allocateRefund({
      ...base, alreadyRefundedProduct: 9_500, productRefund: 501, deliveryRefund: 0,
    })).toThrow('Le remboursement produits dépasse le montant initial.');
  });

  it('refuse les montants fractionnaires ou négatifs', () => {
    expect(() => allocateRefund({ ...base, productRefund: 1.5, deliveryRefund: 0 })).toThrow();
    expect(() => allocateRefund({ ...base, productRefund: -1, deliveryRefund: 0 })).toThrow();
  });
  it('permet de rembourser uniquement la livraison sans assiette produit', () => {
    expect(allocateRefund({
      productRefund: 0,
      deliveryRefund: 2_500,
      commissionBase: 0,
      grossPlatformCommission: 0,
      alreadyRefundedProduct: 0,
    })).toEqual({
      platformProductRefund: 0,
      merchantProductRefund: 0,
      merchantDeliveryRefund: 2_500,
    });
  });

  it('refuse une assiette nulle si un remboursement produit est demandé', () => {
    expect(() => allocateRefund({
      productRefund: 1,
      deliveryRefund: 0,
      commissionBase: 0,
      grossPlatformCommission: 0,
      alreadyRefundedProduct: 0,
    })).toThrow('Assiette de commission invalide.');
  });

});
