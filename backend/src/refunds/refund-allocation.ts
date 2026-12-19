export type RefundAllocation = {
  platformProductRefund: number;
  merchantProductRefund: number;
  merchantDeliveryRefund: number;
};

/**
 * Product refund is split against the original product commission base.
 * Delivery refund is returned 100% to the shop because delivery was never
 * included in the 15% commission base and belongs entirely to the shop.
 * Pass cumulative already-refunded amounts to avoid rounding drift.
 */
export function allocateRefund(input: {
  productRefund: number;
  deliveryRefund: number;
  commissionBase: number;
  grossPlatformCommission: number;
  alreadyRefundedProduct: number;
}): RefundAllocation {
  const vals = Object.values(input);
  if (vals.some((v) => !Number.isSafeInteger(v) || v < 0)) throw new Error('Montant de remboursement invalide.');
  if (input.commissionBase === 0) {
    if (input.productRefund !== 0 || input.alreadyRefundedProduct !== 0 || input.grossPlatformCommission !== 0) {
      throw new Error('Assiette de commission invalide.');
    }
    return {
      platformProductRefund: 0,
      merchantProductRefund: 0,
      merchantDeliveryRefund: input.deliveryRefund,
    };
  }
  if (input.commissionBase < 0) throw new Error('Assiette de commission invalide.');
  if (input.alreadyRefundedProduct + input.productRefund > input.commissionBase) {
    throw new Error('Le remboursement produits dépasse le montant initial.');
  }
  const cumulative = input.alreadyRefundedProduct + input.productRefund;
  const roundHalfUp = (n: number) => Math.floor(n + 0.5);
  const cumulativePlatform = roundHalfUp(
    (input.grossPlatformCommission * cumulative) / input.commissionBase,
  );
  const previousPlatform = roundHalfUp(
    (input.grossPlatformCommission * input.alreadyRefundedProduct) / input.commissionBase,
  );
  const platformProductRefund = cumulativePlatform - previousPlatform;
  return {
    platformProductRefund,
    merchantProductRefund: input.productRefund - platformProductRefund,
    merchantDeliveryRefund: input.deliveryRefund,
  };
}
