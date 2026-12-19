import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CatalogQueryDto } from './dto/catalog-query.dto';
import { publicShopSelect, publicShopWhere } from '../common/shop-availability';
import {
  MAX_CATALOG_OFFSET,
  PublicShopQueryInput,
} from '../common/validation/schemas';

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  async publicShops(query: PublicShopQueryInput) {
    const where = publicShopWhere();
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
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.shop.count({ where }),
    ]);
    return { items, total, page: query.page, pageSize: query.pageSize };
  }

  async publicShop(id: string) {
    const shop = await this.prisma.shop.findFirst({
      where: { id, ...publicShopWhere() },
      select: {
        id: true, name: true, slug: true, description: true, logoUrl: true,
        bannerUrl: true, neighborhood: true, region: true, isVerified: true,
        shopPhone: true, whatsappPhone: true, openingHours: true, returnPolicy: true,
      },
    });
    if (!shop) throw new NotFoundException('Boutique publique introuvable.');
    return shop;
  }

  async publicProducts(query: CatalogQueryDto) {
    const where: Prisma.ProductWhereInput = {
      isPublished: true,
      shop: publicShopWhere(),
    };

    if (query.categoryId) {
      where.categoryId = query.categoryId;
    }
    if (query.shopId) {
      where.shopId = query.shopId;
    }

    if (query.neighborhood) {
      where.shop = {
        ...publicShopWhere(),
        ...(query.region ? { region: query.region } : {}),
        neighborhood: query.neighborhood,
      };
    } else if (query.region) {
      where.shop = {
        ...publicShopWhere(),
        region: query.region,
      };
    }

    if (query.q) {
      where.OR = [
        { name: { contains: query.q, mode: 'insensitive' } },
        { description: { contains: query.q, mode: 'insensitive' } },
      ];
    }

    const hasPriceFilter =
      query.minPrice !== undefined || query.maxPrice !== undefined;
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
    const sort = query.sort ?? 'newest';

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
      if (query.region) {
        priceSortConditions.push(Prisma.sql`s."region" = ${query.region}`);
      }
      if (query.neighborhood) {
        priceSortConditions.push(
          Prisma.sql`s."neighborhood" = ${query.neighborhood}`,
        );
      }
      if (query.q) {
        priceSortConditions.push(Prisma.sql`(
          p."name" ILIKE ('%' || ${query.q} || '%')
          OR p."description" ILIKE ('%' || ${query.q} || '%')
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

      return { items, total, page, pageSize };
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
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip,
        take: pageSize,
      }),
      this.prisma.product.count({ where }),
    ]);

    return { items, total, page, pageSize };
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
      },
    });

    if (!product) {
      throw new NotFoundException('Produit public introuvable.');
    }

    return product;
  }
}
