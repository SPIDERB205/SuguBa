import type { Variant } from '../types/marketplace';

export const money = (value: number | string) =>
  `${Number(value).toLocaleString('fr-FR', { maximumFractionDigits: 2 })} FCFA`;

export const variantLabel = (variant: Variant) =>
  [variant.size, variant.color].filter(Boolean).join(' · ') || 'Standard';

export function lineTotal(variant: Variant, quantity: number): number {
  const tiers = [...variant.priceTiers].sort((a, b) => a.minQuantity - b.minQuantity);
  let unitCents = Math.round(Number(variant.price) * 100);
  if (variant.pricingMode === 'FLAT') {
    for (const tier of tiers) {
      if (tier.minQuantity <= quantity) unitCents = Math.round(Number(tier.price) * 100);
    }
    return unitCents * quantity / 100;
  }
  let totalCents = 0;
  let start = 1;
  for (const tier of tiers) {
    if (tier.minQuantity > quantity) break;
    totalCents += (tier.minQuantity - start) * unitCents;
    start = tier.minQuantity;
    unitCents = Math.round(Number(tier.price) * 100);
  }
  return (totalCents + (quantity - start + 1) * unitCents) / 100;
}
