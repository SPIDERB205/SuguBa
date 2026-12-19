import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CatalogQueryDto } from './dto/catalog-query.dto';
import { publicShopSelect, publicShopWhere } from '../common/shop-availability';
import {
  MAX_CATALOG_OFFSET,
  ProductReviewInput,
  PublicShopQueryInput,
} from '../common/validation/schemas';

type PublicShopQuery = Omit<PublicShopQueryInput, 'verifiedOnly'> & { verifiedOnly?: boolean };
type CatalogSort =
  | 'recommended'
  | 'newest'
  | 'name'
  | 'price_asc'
  | 'price_desc'
  | 'best_selling'
  | 'promotions';
type CatalogProductQuery = Omit<CatalogQueryDto, 'sort'> & {
  shopCategoryId?: string;
  minRating?: number;
  sort?: CatalogSort;
};

function normalizeBannerUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  const markdownLink = trimmed.match(/^\[(.*?)\]\((https?:\/\/.*?)\)$/i);
  return markdownLink ? markdownLink[2] : trimmed;
}

function normalizeBannerUrls(urls: string[] | null | undefined, fallback?: string | null): string[] {
  const values = urls?.length ? urls : fallback ? [fallback] : [];
  return values.map((url) => normalizeBannerUrl(url)).filter((url): url is string => Boolean(url));
}

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  async publicShops(query: PublicShopQuery) {
    const where: Prisma.ShopWhereInput = publicShopWhere();
    if (query.q) {
      where.OR = [
        { name: { contains: query.q, mode: 'insensitive' } },
        { description: { contains: query.q, mode: 'insensitive' } },
      ];
    }
    if (query.neighborhood) where.neighborhood = { equals: query.neighborhood, mode: 'insensitive' };
    if (query.region) where.region = { equals: query.region, mode: 'insensitive' };
    if (query.verifiedOnly) where.isVerified = true;
    const [items, total] = await Promise.all([
      this.prisma.shop.findMany({
        where,
        select: {
          id: true,
          name: true,
          slug: true,
          description: true,
          logoUrl: true,
          neighborhood: true,
          region: true,
          isVerified: true,
          bannerUrl: true,
          bannerUrls: true,
          openingHours: true,
          weeklyHours: true,
          _count: { select: { products: { where: { isPublished: true } }, followers: true } },
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.shop.count({ where }),
    ]);
    return {
      items: items.map((shop) => ({
        ...shop,
        bannerUrl: normalizeBannerUrl(shop.bannerUrl),
        bannerUrls: normalizeBannerUrls(shop.bannerUrls, shop.bannerUrl),
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async publicShop(id: string) {
    const shop = await this.prisma.shop.findFirst({
      where: { id, ...publicShopWhere() },
      select: {
        id: true, name: true, slug: true, description: true, logoUrl: true,
        bannerUrl: true, bannerUrls: true, neighborhood: true, region: true, isVerified: true,
        shopPhone: true, whatsappPhone: true, openingHours: true, weeklyHours: true, returnPolicy: true,
        deliveryFee: true,
        shop_categories: {
          orderBy: { name: 'asc' },
          select: {
            id: true,
            name: true,
            slug: true,
            parentId: true,
            _count: { select: { products: { where: { isPublished: true } } } },
          },
        },
        _count: { select: { products: { where: { isPublished: true } }, followers: true } },
      },
    });
    if (!shop) throw new NotFoundException('Boutique publique introuvable.');
    const now = new Date();
    const newArrivalsSince = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const [rating, reviews, promotions] = await Promise.all([
      this.prisma.productReview.aggregate({ where: { product: { shopId: id, isPublished: true } }, _avg: { rating: true }, _count: { _all: true } }),
      this.prisma.productReview.findMany({
        where: { product: { shopId: id, isPublished: true } },
        include: { user: { select: { name: true } }, product: { select: { name: true } } },
        orderBy: { updatedAt: 'desc' }, take: 8,
      }),
      this.prisma.promotion.findMany({
        where: { shopId: id, scope: 'SHOP', status: 'ACTIVE', startsAt: { lte: now }, endsAt: { gt: now } },
        select: { id: true, name: true, description: true, discountType: true, discountValue: true, productIds: true, startsAt: true, endsAt: true },
        orderBy: { startsAt: 'desc' },
      }),
    ]);
    const appliesToAllProducts = promotions.some((promotion) => promotion.productIds.length === 0);
    const promotedProductIds = [...new Set(promotions.flatMap((promotion) => promotion.productIds))];
    const [newProductsCount, promotionProductCount] = await Promise.all([
      this.prisma.product.count({ where: { shopId: id, isPublished: true, createdAt: { gte: newArrivalsSince } } }),
      promotions.length === 0
        ? Promise.resolve(0)
        : appliesToAllProducts
          ? Promise.resolve(shop._count.products)
          : this.prisma.product.count({ where: { shopId: id, isPublished: true, id: { in: promotedProductIds } } }),
    ]);
    return {
      ...shop,
      bannerUrl: normalizeBannerUrl(shop.bannerUrl),
      bannerUrls: normalizeBannerUrls(shop.bannerUrls, shop.bannerUrl),
      ratingAverage: rating._avg.rating === null ? null : Number(rating._avg.rating.toFixed(1)),
      ratingCount: rating._count._all,
      newProductsCount,
      promotionProductCount,
      reviews,
      promotions,
    };
  }

  async publicProducts(query: CatalogProductQuery) {
    const where: Prisma.ProductWhereInput = {
      isPublished: true,
      shop: publicShopWhere(),
    };
    const now = new Date();
    const activePromotions = this.prisma.promotion?.findMany
      ? await this.prisma.promotion.findMany({
          where: { scope: { in: ['PLATFORM', 'SHOP'] }, status: 'ACTIVE', startsAt: { lte: now }, endsAt: { gt: now } },
          select: { id: true, name: true, scope: true, shopId: true, discountType: true, discountValue: true, productIds: true },
        })
      : [];

    if (query.categoryId) {
      where.categoryId = query.categoryId;
    }
    if (query.shopId) {
      where.shopId = query.shopId;
    }
    if (query.shopCategoryId) {
      where.shopCategoryId = query.shopCategoryId;
    }
    if (query.sort === 'promotions') {
      const platformAppliesToAll = activePromotions.some((promotion) => promotion.scope === 'PLATFORM' && promotion.productIds.length === 0);
      if (!platformAppliesToAll) {
        const shopWideIds = activePromotions.filter((promotion) => promotion.scope === 'SHOP' && promotion.productIds.length === 0 && promotion.shopId).map((promotion) => promotion.shopId as string);
        const explicitlyPromotedIds = activePromotions.flatMap((promotion) => promotion.productIds);
        const shopWideProducts = shopWideIds.length
          ? await this.prisma.product.findMany({ where: { shopId: { in: shopWideIds }, isPublished: true }, select: { id: true } })
          : [];
        const promotedIds = [...new Set([...explicitlyPromotedIds, ...shopWideProducts.map((product) => product.id)])];
        where.id = { in: promotedIds };
      }
    }
    if (query.sort === 'newest') {
      const newArrivalsSince = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      where.createdAt = { gte: newArrivalsSince };
    }

    if (query.neighborhood || query.region) {
      where.shop = {
        ...publicShopWhere(),
        ...(query.region
          ? { region: { equals: query.region, mode: 'insensitive' } }
          : {}),
        ...(query.neighborhood
          ? { neighborhood: { equals: query.neighborhood, mode: 'insensitive' } }
          : {}),
      };
    }

    if (query.q) {
      where.OR = [
        { name: { contains: query.q, mode: 'insensitive' } },
        { description: { contains: query.q, mode: 'insensitive' } },
        { shop: { is: { name: { contains: query.q, mode: 'insensitive' } } } },
        { category: { is: { name: { contains: query.q, mode: 'insensitive' } } } },
      ];
    }

    const hasPriceFilter =
      query.minPrice !== undefined || query.maxPrice !== undefined;
    if (query.minRating !== undefined) where.reviews = { some: { rating: { gte: query.minRating } } };

    if (query.sort === 'promotions' && query.shopId) {
      const now = new Date();
      const promotions = await this.prisma.promotion.findMany({ where: { shopId: query.shopId, scope: 'SHOP', status: 'ACTIVE', startsAt: { lte: now }, endsAt: { gt: now } }, select: { productIds: true } });
      const appliesToAll = promotions.some((promotion) => promotion.productIds.length === 0);
      const productIds = [...new Set(promotions.flatMap((promotion) => promotion.productIds))];
      if (!appliesToAll) where.id = { in: productIds };
    }

    if (query.inStockOnly || hasPriceFilter) {
      const availableVariantWhere: Prisma.ProductVariantWhereInput = {
        stockQty: { gt: 0 },
      };
      if (hasPriceFilter) {
        availableVariantWhere.price = {
          ...(query.minPrice !== undefined ? { gte: query.minPrice } : {}),
          ...(query.maxPrice !== undefined ? { lte: query.maxPrice } : {}),
        };
      }
      where.variants = {
        some: availableVariantWhere,
      };
    }

    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const skip = (page - 1) * pageSize;
    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      !Number.isSafeInteger(pageSize) ||
      pageSize < 1 ||
      pageSize > 100 ||
      !Number.isSafeInteger(skip) ||
      skip > MAX_CATALOG_OFFSET
    ) {
      throw new BadRequestException('La pagination demandée est invalide.');
    }
    const sort = query.sort ?? 'recommended';
    const orderBy: Prisma.ProductOrderByWithRelationInput[] =
      sort === 'name'
        ? [{ name: 'asc' }, { id: 'asc' }]
        : sort === 'best_selling'
          ? [{ orderItems: { _count: 'desc' } }, { id: 'asc' }]
          : [{ createdAt: 'desc' }, { id: 'asc' }];

    if (sort === 'price_asc' || sort === 'price_desc') {
      const availableVariantConditions: Prisma.Sql[] = [
        Prisma.sql`v."productId" = p."id"`,
        Prisma.sql`v."stockQty" > 0`,
      ];
      if (query.minPrice !== undefined) {
        availableVariantConditions.push(
          Prisma.sql`v."price" >= ${query.minPrice}`,
        );
      }
      if (query.maxPrice !== undefined) {
        availableVariantConditions.push(
          Prisma.sql`v."price" <= ${query.maxPrice}`,
        );
      }

      const priceSortConditions: Prisma.Sql[] = [
        Prisma.sql`p."isPublished" = TRUE`,
        Prisma.sql`s."isPublished" = TRUE`,
        Prisma.sql`s."isVerified" = TRUE`,
      ];
      if (query.categoryId) {
        priceSortConditions.push(
          Prisma.sql`p."categoryId" = ${query.categoryId}`,
        );
      }
      if (query.shopId) {
        priceSortConditions.push(Prisma.sql`p."shopId" = ${query.shopId}`);
      }
      if (query.shopCategoryId) {
        priceSortConditions.push(
          Prisma.sql`p."shop_category_id" = ${query.shopCategoryId}`,
        );
      }
      if (query.region) {
        priceSortConditions.push(
          Prisma.sql`LOWER(s."region") = LOWER(${query.region})`,
        );
      }
      if (query.neighborhood) {
        priceSortConditions.push(
          Prisma.sql`LOWER(s."neighborhood") = LOWER(${query.neighborhood})`,
        );
      }
      if (query.q) {
        priceSortConditions.push(Prisma.sql`(
          p."name" ILIKE ('%' || ${query.q} || '%')
          OR p."description" ILIKE ('%' || ${query.q} || '%')
          OR s."name" ILIKE ('%' || ${query.q} || '%')
          OR EXISTS (
            SELECT 1
            FROM "categories" AS c
            WHERE c."id" = p."categoryId"
              AND c."name" ILIKE ('%' || ${query.q} || '%')
          )
        )`);
      }
      if (query.minRating !== undefined) {
        priceSortConditions.push(Prisma.sql`EXISTS (
          SELECT 1
          FROM "product_reviews" AS r
          WHERE r."productId" = p."id"
            AND r."rating" >= ${query.minRating}
        )`);
      }
      if (hasPriceFilter || query.inStockOnly) {
        priceSortConditions.push(
          Prisma.sql`available."minPrice" IS NOT NULL`,
        );
      }

      const priceOrder =
        sort === 'price_asc'
          ? Prisma.sql`available."minPrice" ASC NULLS LAST`
          : Prisma.sql`available."minPrice" DESC NULLS LAST`;
      const sortedIds = await this.prisma.$queryRaw<Array<{ id: string }>>(
        Prisma.sql`
          SELECT p."id" AS "id"
          FROM "products" AS p
          INNER JOIN "shops" AS s ON s."id" = p."shopId"
          LEFT JOIN LATERAL (
            SELECT MIN(v."price") AS "minPrice"
            FROM "product_variants" AS v
            WHERE ${Prisma.join(availableVariantConditions, ' AND ')}
          ) AS available ON TRUE
          WHERE ${Prisma.join(priceSortConditions, ' AND ')}
          ORDER BY ${priceOrder}, p."id" ASC
          LIMIT ${pageSize} OFFSET ${skip}
        `,
      );
      const ids = sortedIds.map(({ id }) => id);
      const [products, total] = await Promise.all([
        this.prisma.product.findMany({
          where: { ...where, id: { in: ids } },
          include: {
            variants: true,
            images: { orderBy: { position: 'asc' } },
            category: true,
            shop: { select: publicShopSelect },
            shopCategory: { select: { id: true, name: true } },
            reviews: { select: { rating: true } },
          },
        }),
        this.prisma.product.count({ where }),
      ]);
      const productById = new Map<string, (typeof products)[number]>();
      for (const product of products) {
        productById.set(product.id, product);
      }
      const items = ids.flatMap((id) => {
        const product = productById.get(id);
        return product ? [product] : [];
      });
<<<<<<< HEAD

      return { items: this.withProductRatings(items), total, page, pageSize };
=======
      const items = this.withProductPromotions(this.withProductRatings(allItems), activePromotions).slice((page - 1) * pageSize, page * pageSize);
      return { items, total, page, pageSize };
>>>>>>> upstream/admin/refonte-modules
    }

    const [items, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        include: {
          variants: true,
          images: { orderBy: { position: 'asc' } },
          category: true,
          shop: { select: publicShopSelect },
          shopCategory: { select: { id: true, name: true } },
          reviews: { select: { rating: true } },
        },
        orderBy,
        skip,
        take: pageSize,
      }),
      this.prisma.product.count({ where }),
    ]);

    return { items: this.withProductPromotions(this.withProductRatings(items), activePromotions), total, page, pageSize };
  }

  publicCategories() {
    return this.prisma.category.findMany({
      where: { products: { some: { isPublished: true, shop: publicShopWhere() } } },
      select: {
        id: true,
        name: true,
        slug: true,
        parentId: true,
        _count: { select: { products: { where: { isPublished: true, shop: publicShopWhere() } } } },
      },
      orderBy: { name: 'asc' },
    });
  }

  async publicProduct(id: string) {
    const product = await this.prisma.product.findFirst({
      where: {
        id,
        isPublished: true,
        shop: publicShopWhere(),
      },
      include: {
        variants: true,
        images: { orderBy: { position: 'asc' } },
        category: true,
        shop: { select: publicShopSelect },
        shopCategory: { select: { id: true, name: true } },
        reviews: { select: { rating: true } },
      },
    });

    if (!product) {
      throw new NotFoundException('Produit public introuvable.');
    }

    return this.withProductRatings([product])[0];
  }

  async followShop(shopId: string, userId: string) {
    const shop = await this.prisma.shop.findFirst({
      where: { id: shopId, ...publicShopWhere() },
      select: { id: true },
    });
    if (!shop) throw new NotFoundException('Boutique publique introuvable.');
    return this.prisma.shopFollow.upsert({
      where: { userId_shopId: { userId, shopId } },
      create: { userId, shopId },
      update: {},
      select: { shopId: true, createdAt: true },
    });
  }

  async unfollowShop(shopId: string, userId: string) {
    await this.prisma.shopFollow.deleteMany({ where: { shopId, userId } });
    return { ok: true };
  }

  async isShopFollowed(shopId: string, userId: string) {
    const followed = await this.prisma.shopFollow.findUnique({
      where: { userId_shopId: { userId, shopId } },
      select: { shopId: true },
    });
    return { followed: Boolean(followed) };
  }

  async reviewProduct(productId: string, userId: string, input: ProductReviewInput) {
    const purchase = await this.prisma.order.findFirst({
      where: {
        customerId: userId,
        status: 'DELIVERED',
        items: { some: { productId } },
      },
      select: { id: true },
    });
    if (!purchase) throw new NotFoundException('Achat livré introuvable pour ce produit.');
    return this.prisma.productReview.upsert({
      where: { userId_productId: { userId, productId } },
      create: { userId, productId, rating: input.rating, comment: input.comment || null },
      update: { rating: input.rating, comment: input.comment || null },
      select: { productId: true, rating: true, comment: true, updatedAt: true },
    });
  }

<<<<<<< HEAD
  private withProductRatings<T extends { reviews?: Array<{ rating: number }> }>(products: T[]) {
    return products.map(({ reviews, ...product }) => {
      if (!reviews) return product;

      return {
        ...product,
        ratingAverage: reviews.length
          ? Number((reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length).toFixed(1))
          : null,
        ratingCount: reviews.length,
      };
    });
=======
  private withProductPromotions<T extends { id: string; shopId: string }>(products: T[], promotions: Array<{
    id: string; name: string; scope: string; shopId: string | null;
    discountType: string; discountValue: Prisma.Decimal; productIds: string[];
  }>) {
    return products.map((product) => {
      const applicable = promotions.filter((promotion) =>
        (promotion.scope === 'PLATFORM' || promotion.shopId === product.shopId) &&
        (promotion.productIds.length === 0 || promotion.productIds.includes(product.id)),
      );
      const percentage = applicable.filter((promotion) => promotion.discountType === 'PERCENTAGE')
        .sort((a, b) => Number(b.discountValue) - Number(a.discountValue))[0];
      const fixed = applicable.filter((promotion) => promotion.discountType === 'FIXED')
        .sort((a, b) => Number(b.discountValue) - Number(a.discountValue))[0];
      const selected = percentage ?? fixed;
      return { ...product, promotion: selected ? {
        id: selected.id, name: selected.name, discountType: selected.discountType,
        discountValue: Number(selected.discountValue),
      } : null };
    });
  }
  private withProductRatings<T extends { reviews: Array<{ rating: number }> }>(products: T[]) {
    return products.map(({ reviews, ...product }) => ({
      ...product,
      ratingAverage: reviews.length
        ? Number((reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length).toFixed(1))
        : null,
      ratingCount: reviews.length,
    }));
>>>>>>> upstream/admin/refonte-modules
  }
}
