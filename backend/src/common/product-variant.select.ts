import { Prisma } from '@prisma/client';

export const publicProductVariantSelect = {
  id: true,
  size: true,
  color: true,
  price: true,
  stockQty: true,
  pricingMode: true,
  priceTiers: true,
} satisfies Prisma.ProductVariantSelect;
