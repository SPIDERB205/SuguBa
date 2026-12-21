import { PrismaService } from '../src/prisma/prisma.service';
import { CatalogService } from '../src/catalog/catalog.service';
import { CatalogQueryDto } from '../src/catalog/dto/catalog-query.dto';
import { catalogQuerySchema } from '../src/common/validation/schemas';

type TestProduct = {
  id: string;
  shopId: string;
  variants: Array<{ price: number; stockQty: number }>;
  reviews?: Array<{ rating: number }>;
  shopCategoryId: string | null;
  shopCategory: { id: string; name: string } | null;
  promotion: {
    id: string;
    name: string;
    discountType: string;
    discountValue: number;
  } | null;
};

type TestPromotion = {
  id: string;
  name: string;
  scope: string;
  shopId: string | null;
  discountType: string;
  discountValue: number;
  productIds: string[];
};

const product = (
  id: string,
  variants: TestProduct['variants'] = [],
): TestProduct => ({
  id,
  shopId: 'shop-1',
  variants,
  shopCategoryId: null,
  shopCategory: null,
  promotion: null,
});

function createCatalogService(options?: {
  products?: TestProduct[];
  rankedIds?: string[];
  total?: number;
  promotions?: TestPromotion[];
}) {
  const prisma = {
    product: {
      findMany: jest.fn().mockResolvedValue(options?.products ?? []),
      count: jest
        .fn()
        .mockResolvedValue(options?.total ?? options?.products?.length ?? 0),
    },
    promotion: {
      findMany: jest.fn().mockResolvedValue(options?.promotions ?? []),
    },
    $queryRaw: jest
      .fn()
      .mockResolvedValue((options?.rankedIds ?? []).map((id) => ({ id }))),
  };
  return {
    service: new CatalogService(prisma as unknown as PrismaService),
    prisma,
  };
}

describe('public catalog filters and sorting', () => {
  it('filters region and neighborhood together without case sensitivity', async () => {
    const query = catalogQuerySchema.parse({
      region: 'Bamako',
      neighborhood: 'Hamdallaye',
    });
    const matchingProduct = product('matching');
    const { service, prisma } = createCatalogService({
      products: [matchingProduct],
    });

    const result = await service.publicProducts(query as CatalogQueryDto);

    expect(result.items).toEqual([matchingProduct]);
    expect(prisma.product.findMany.mock.calls[0][0].where.shop).toEqual({
      isPublished: true,
      isVerified: true,
      region: { equals: 'Bamako', mode: 'insensitive' },
      neighborhood: { equals: 'Hamdallaye', mode: 'insensitive' },
    });
  });

  it('filters shop categories together with the selected shop', async () => {
    const shopCategoryId = `c${'a'.repeat(24)}`;
    const matchingProduct = {
      ...product('matching'),
      shopCategoryId,
      shopCategory: { id: shopCategoryId, name: 'Accessoires' },
    };
    const otherCategoryProduct = {
      ...product('other-category'),
      shopCategoryId: `c${'b'.repeat(24)}`,
      shopCategory: { id: `c${'b'.repeat(24)}`, name: 'Vêtements' },
    };
    const uncategorizedProduct = product('uncategorized');
    const otherShopProduct = {
      ...matchingProduct,
      id: 'other-shop',
      shopId: 'shop-2',
    };
    const databaseProducts = [
      matchingProduct,
      otherCategoryProduct,
      uncategorizedProduct,
      otherShopProduct,
    ];
    const { service, prisma } = createCatalogService({
      products: databaseProducts,
    });
    prisma.product.findMany.mockImplementation(({ where }) =>
      Promise.resolve(
        databaseProducts.filter(
          (candidate) =>
            candidate.shopCategoryId === where.shopCategoryId &&
            candidate.shopId === where.shopId,
        ),
      ),
    );
    prisma.product.count.mockImplementation(({ where }) =>
      Promise.resolve(
        databaseProducts.filter(
          (candidate) =>
            candidate.shopCategoryId === where.shopCategoryId &&
            candidate.shopId === where.shopId,
        ).length,
      ),
    );
    const query = catalogQuerySchema.parse({ shopCategoryId, shopId: 'shop-1' });

    const result = await service.publicProducts(query as CatalogQueryDto);

    expect(result.items).toEqual([matchingProduct]);
    expect(result.total).toBe(1);
    expect(prisma.product.findMany.mock.calls[0][0].where).toMatchObject({
      shopCategoryId,
      shopId: 'shop-1',
    });
    expect(prisma.product.count.mock.calls[0][0].where).toEqual(
      prisma.product.findMany.mock.calls[0][0].where,
    );
  });

  it('returns no products for a valid but nonexistent shop category ID', async () => {
    const shopCategoryId = `c${'z'.repeat(24)}`;
    const { service, prisma } = createCatalogService();
    const query = catalogQuerySchema.parse({ shopCategoryId });

    await expect(
      service.publicProducts(query as CatalogQueryDto),
    ).resolves.toMatchObject({ items: [], total: 0 });
    expect(prisma.product.findMany.mock.calls[0][0].where.shopCategoryId).toBe(
      shopCategoryId,
    );
  });

  it('filters shop categories in the SQL price-sorting path', async () => {
    const shopCategoryId = `c${'a'.repeat(24)}`;
    const matchingProduct = {
      ...product('matching', [{ price: 100, stockQty: 2 }]),
      shopCategoryId,
      shopCategory: { id: shopCategoryId, name: 'Accessoires' },
    };
    const { service, prisma } = createCatalogService({
      products: [
        matchingProduct,
        {
          ...product('other-category', [{ price: 80, stockQty: 2 }]),
          shopCategoryId: `c${'b'.repeat(24)}`,
        },
        product('uncategorized', [{ price: 60, stockQty: 2 }]),
      ],
      rankedIds: ['matching'],
      total: 1,
    });
    const query = catalogQuerySchema.parse({
      shopCategoryId,
      shopId: 'shop-1',
      sort: 'price_asc',
    });

    const result = await service.publicProducts(query as CatalogQueryDto);

    const sql = prisma.$queryRaw.mock.calls[0][0];
    expect(result.items).toEqual([matchingProduct]);
    expect(sql.text).toMatch(/p\."shop_category_id" = \$\d+/);
    expect(sql.values).toContain(shopCategoryId);
    expect(sql.values).toContain('shop-1');
    expect(prisma.product.findMany.mock.calls[0][0].where).toMatchObject({
      shopCategoryId,
      shopId: 'shop-1',
      id: { in: ['matching'] },
    });
  });

  it('does not restrict products by shop category when that filter is omitted', async () => {
    const products = [
      {
        ...product('categorized'),
        shopCategoryId: `c${'a'.repeat(24)}`,
      },
      {
        ...product('other-category'),
        shopCategoryId: `c${'b'.repeat(24)}`,
      },
      product('uncategorized'),
    ];
    const { service, prisma } = createCatalogService({ products });

    const result = await service.publicProducts(
      catalogQuerySchema.parse({}) as CatalogQueryDto,
    );

    expect(result.items).toEqual(products);
    expect(
      prisma.product.findMany.mock.calls[0][0].where,
    ).not.toHaveProperty('shopCategoryId');
  });

  it.each([
    ['minimum', { minPrice: '125' }, { gte: 125 }],
    ['maximum', { maxPrice: '375' }, { lte: 375 }],
    ['range', { minPrice: '125', maxPrice: '375' }, { gte: 125, lte: 375 }],
  ])('returns products with available variants in the %s price filter', async (
    _label,
    params,
    expectedPrice,
  ) => {
    const matchingProduct = product('in-range', [
      { price: 90, stockQty: 0 },
      { price: 200, stockQty: 4 },
    ]);
    const query = catalogQuerySchema.parse(params);
    const { service, prisma } = createCatalogService({
      products: [matchingProduct],
    });

    const result = await service.publicProducts(query as CatalogQueryDto);

    expect(result.items).toEqual([matchingProduct]);
    expect(prisma.product.findMany.mock.calls[0][0].where.variants).toEqual({
      some: {
        stockQty: { gt: 0 },
        price: expectedPrice,
      },
    });
    expect(prisma.product.count.mock.calls[0][0].where).toEqual(
      prisma.product.findMany.mock.calls[0][0].where,
    );
  });

  it('matches a product when one of several available variants is in range', async () => {
    const matchingProduct = product('multi-variant', [
      { price: 80, stockQty: 5 },
      { price: 160, stockQty: 2 },
      { price: 120, stockQty: 0 },
    ]);
    const query = catalogQuerySchema.parse({
      minPrice: 150,
      maxPrice: 170,
    });
    const { service } = createCatalogService({ products: [matchingProduct] });

    const result = await service.publicProducts(query as CatalogQueryDto);

    expect(result.items).toEqual([matchingProduct]);
  });

  it('does not match products without variants for a price filter', async () => {
    const { service, prisma } = createCatalogService();
    const result = await service.publicProducts(
      catalogQuerySchema.parse({ minPrice: 100 }) as CatalogQueryDto,
    );

    expect(result.items).toEqual([]);
    expect(prisma.product.findMany.mock.calls[0][0].where.variants).toEqual({
      some: {
        stockQty: { gt: 0 },
        price: { gte: 100 },
      },
    });
  });

  it.each([
    ['non-numeric', { minPrice: 'abc' }],
    ['blank', { minPrice: '' }],
    ['infinite', { maxPrice: 'Infinity' }],
    ['negative', { minPrice: '-1' }],
  ])('rejects %s price values', (_label, params) => {
    expect(catalogQuerySchema.safeParse(params).success).toBe(false);
  });

  it('rejects a minimum price greater than the maximum', () => {
    expect(
      catalogQuerySchema.safeParse({ minPrice: '250', maxPrice: '100' })
        .success,
    ).toBe(false);
  });

  it('rejects sorting values outside the supported contract', () => {
    expect(catalogQuerySchema.safeParse({ sort: 'random' }).success).toBe(false);
  });

  it('defaults to recommended with stable newest-first pagination for existing calls', async () => {
    const newest = product('newest');
    const older = product('older');
    const { service, prisma } = createCatalogService({
      products: [newest, older],
    });
    const query = catalogQuerySchema.parse({ page: '1', pageSize: '2' });

    const result = await service.publicProducts(query as CatalogQueryDto);

    expect(result.items).toEqual([newest, older]);
    expect(result).toMatchObject({ page: 1, pageSize: 2, total: 2 });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(prisma.product.findMany.mock.calls[0][0]).toMatchObject({
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      skip: 0,
      take: 2,
    });
    expect(query.sort).toBe('recommended');
  });

  it('sorts by the minimum available variant price ascending and restores database order', async () => {
    const cheaper = product('cheaper', [{ price: 100, stockQty: 2 }]);
    const dearer = product('dearer', [{ price: 200, stockQty: 3 }]);
    const { service, prisma } = createCatalogService({
      products: [dearer, cheaper],
      rankedIds: ['cheaper', 'dearer'],
    });

    const result = await service.publicProducts(
      catalogQuerySchema.parse({ sort: 'price_asc' }) as CatalogQueryDto,
    );

    expect(result.items).toEqual([cheaper, dearer]);
    expect(prisma.$queryRaw.mock.calls[0][0].text).toContain(
      'available."minPrice" ASC NULLS LAST, p."id" ASC',
    );
    expect(prisma.product.findMany.mock.calls[0][0].include.shopCategory).toEqual({
      select: { id: true, name: true },
    });
  });

  it('keeps SQL price order and pagination while adding ratings and applicable promotions', async () => {
    const cheaper = {
      ...product('cheaper', [{ price: 100, stockQty: 2 }]),
      reviews: [{ rating: 5 }, { rating: 4 }],
    };
    const dearer = {
      ...product('dearer', [{ price: 200, stockQty: 3 }]),
      reviews: [{ rating: 3 }],
    };
    const { service, prisma } = createCatalogService({
      products: [dearer, cheaper],
      rankedIds: ['cheaper', 'dearer'],
      total: 5,
      promotions: [
        {
          id: 'shop-promotion',
          name: 'Promotion boutique',
          scope: 'SHOP',
          shopId: 'shop-1',
          discountType: 'PERCENTAGE',
          discountValue: 10,
          productIds: ['cheaper'],
        },
        {
          id: 'platform-promotion',
          name: 'Promotion plateforme',
          scope: 'PLATFORM',
          shopId: null,
          discountType: 'FIXED',
          discountValue: 500,
          productIds: ['dearer'],
        },
      ],
    });

    const result = await service.publicProducts(
      catalogQuerySchema.parse({
        sort: 'price_asc',
        page: '2',
        pageSize: '2',
      }) as CatalogQueryDto,
    );

    expect(result.items).toMatchObject([
      {
        id: 'cheaper',
        ratingAverage: 4.5,
        ratingCount: 2,
        promotion: {
          id: 'shop-promotion',
          discountType: 'PERCENTAGE',
          discountValue: 10,
        },
      },
      {
        id: 'dearer',
        ratingAverage: 3,
        ratingCount: 1,
        promotion: {
          id: 'platform-promotion',
          discountType: 'FIXED',
          discountValue: 500,
        },
      },
    ]);
    expect(result).toMatchObject({ total: 5, page: 2, pageSize: 2 });
    expect(prisma.$queryRaw.mock.calls[0][0].values.slice(-2)).toEqual([2, 2]);
    expect(prisma.product.findMany.mock.calls[0][0]).not.toHaveProperty('skip');
    expect(prisma.product.findMany.mock.calls[0][0]).not.toHaveProperty('take');
  });

  it('sorts by the minimum available variant price descending', async () => {
    const dearer = product('dearer', [{ price: 200, stockQty: 3 }]);
    const cheaper = product('cheaper', [{ price: 100, stockQty: 2 }]);
    const { service, prisma } = createCatalogService({
      products: [cheaper, dearer],
      rankedIds: ['dearer', 'cheaper'],
    });

    const result = await service.publicProducts(
      catalogQuerySchema.parse({ sort: 'price_desc' }) as CatalogQueryDto,
    );

    expect(result.items).toEqual([dearer, cheaper]);
    expect(prisma.$queryRaw.mock.calls[0][0].text).toContain(
      'available."minPrice" DESC NULLS LAST, p."id" ASC',
    );
  });

  it.each(['%', '_', '\\', "d'ami", 'a%b_c'])(
    'uses the Prisma-compatible parameterized search pattern for %s',
    async (q) => {
      const { service, prisma } = createCatalogService({
        rankedIds: ['matched'],
      });

      await service.publicProducts(
        catalogQuerySchema.parse({ q, sort: 'price_asc' }) as CatalogQueryDto,
      );

      const sql = prisma.$queryRaw.mock.calls[0][0];
      expect(sql.text).toContain(
        `p."name" ILIKE ('%' || $`,
      );
      expect(sql.text).toContain(
        `p."description" ILIKE ('%' || $`,
      );
      expect(sql.text).not.toContain('POSITION(');
      expect(sql.values).toContain(q);
      expect(prisma.product.findMany.mock.calls[0][0].where.OR).toEqual([
        { name: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
        { shop: { is: { name: { contains: q, mode: 'insensitive' } } } },
        { category: { is: { name: { contains: q, mode: 'insensitive' } } } },
      ]);
    },
  );

  it('uses stable ID ordering for equal prices and applies pagination in SQL', async () => {
    const second = product('product-b', [{ price: 100, stockQty: 1 }]);
    const third = product('product-c', [{ price: 100, stockQty: 1 }]);
    const { service, prisma } = createCatalogService({
      products: [third, second],
      rankedIds: ['product-b', 'product-c'],
    });

    const result = await service.publicProducts(
      catalogQuerySchema.parse({
        sort: 'price_asc',
        page: '2',
        pageSize: '2',
      }) as CatalogQueryDto,
    );

    expect(result.items).toEqual([second, third]);
    expect(prisma.$queryRaw.mock.calls[0][0].text).toContain(
      'ORDER BY available."minPrice" ASC NULLS LAST, p."id" ASC',
    );
    expect(prisma.$queryRaw.mock.calls[0][0].text.trim()).toMatch(
      /LIMIT \$\d+ OFFSET \$\d+$/,
    );
    expect(prisma.$queryRaw.mock.calls[0][0].values.slice(-2)).toEqual([2, 2]);
  });

  it('returns an empty page beyond the last product with consistent metadata', async () => {
    const { service, prisma } = createCatalogService({ total: 3 });
    const result = await service.publicProducts(
      catalogQuerySchema.parse({ page: '3', pageSize: '2' }) as CatalogQueryDto,
    );

    expect(result).toEqual({ items: [], total: 3, page: 3, pageSize: 2 });
    expect(prisma.product.findMany.mock.calls[0][0]).toMatchObject({
      skip: 4,
      take: 2,
    });
  });

  it('returns empty items and zero metadata for an empty catalog', async () => {
    const { service } = createCatalogService();
    const result = await service.publicProducts(
      catalogQuerySchema.parse({ page: '1', pageSize: '20' }) as CatalogQueryDto,
    );

    expect(result).toEqual({ items: [], total: 0, page: 1, pageSize: 20 });
  });

  it('returns a normal page with matching pagination metadata', async () => {
    const first = product('first');
    const { service, prisma } = createCatalogService({
      products: [first],
      total: 3,
    });
    const result = await service.publicProducts(
      catalogQuerySchema.parse({ page: '2', pageSize: '1' }) as CatalogQueryDto,
    );

    expect(result).toEqual({ items: [first], total: 3, page: 2, pageSize: 1 });
    expect(prisma.product.findMany.mock.calls[0][0]).toMatchObject({
      skip: 1,
      take: 1,
    });
  });

  it.each([
    ['not an integer', { page: '1.5' }],
    ['not numeric', { page: 'invalid' }],
    ['unsafe integer', { page: '9007199254740992' }],
    ['excessive offset', { page: '100002', pageSize: '100' }],
  ])('rejects a page that is %s', (_label, params) => {
    expect(catalogQuerySchema.safeParse(params).success).toBe(false);
  });

  it('rejects a page whose offset exceeds the safe integer capacity in the service', async () => {
    const { service, prisma } = createCatalogService();

    await expect(
      service.publicProducts({
        page: Number.MAX_SAFE_INTEGER,
        pageSize: 2,
      } as CatalogQueryDto),
    ).rejects.toThrow('La pagination demandée est invalide.');

    expect(prisma.product.findMany).not.toHaveBeenCalled();
    expect(prisma.product.count).not.toHaveBeenCalled();
  });
});
