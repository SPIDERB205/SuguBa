import { Injectable, NotFoundException } from '@nestjs/common';
import { publicShopWhere } from '../common/shop-availability';
import { publicProductVariantSelect } from '../common/product-variant.select';
import { withProductRatings } from '../common/product-ratings';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class FavoritesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string, page: number, limit: number) {
    const where = {
      userId,
      product: { isPublished: true, shop: publicShopWhere() },
    };
    const [items, total] = await Promise.all([
      this.prisma.favorite.findMany({
        where,
        include: {
          product: {
            include: {
              variants: { select: publicProductVariantSelect },
              images: { orderBy: { position: 'asc' } },
              category: true,
              shop: { select: { id: true, name: true, neighborhood: true, isVerified: true } },
              reviews: { select: { rating: true } },
            },
          },
        },
        orderBy: [{ createdAt: 'desc' }, { productId: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.favorite.count({ where }),
    ]);
    return {
      items: withProductRatings(items.map((item) => item.product)),
      total,
      page,
      limit,
    };
  }

  async add(userId: string, productId: string) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, isPublished: true, shop: publicShopWhere() },
      select: { id: true },
    });
    if (!product) throw new NotFoundException('Produit public introuvable.');
    await this.prisma.favorite.upsert({
      where: { userId_productId: { userId, productId } },
      create: { userId, productId },
      update: {},
    });
    return { ok: true };
  }

  async remove(userId: string, productId: string) {
    await this.prisma.favorite.deleteMany({ where: { userId, productId } });
    return { ok: true };
  }
}
