import { Prisma } from '@prisma/client';

type ShopAvailability = {
  isPublished: boolean;
  isVerified: boolean;
};

/** Subscription state no longer participates in public shop availability. */
export function isShopPublic(shop: ShopAvailability, _now = new Date()): boolean {
  return shop.isPublished && shop.isVerified;
}

export function publicShopWhere(_now = new Date()): Prisma.ShopWhereInput {
  return { isPublished: true, isVerified: true };
}

export const publicShopSelect = {
  id: true,
  name: true,
  slug: true,
  description: true,
  logoUrl: true,
  bannerUrl: true,
  neighborhood: true,
  region: true,
  isVerified: true,
  shopPhone: true,
  whatsappPhone: true,
  openingHours: true,
  returnPolicy: true,
} satisfies Prisma.ShopSelect;
