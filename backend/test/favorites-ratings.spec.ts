import { PrismaService } from '../src/prisma/prisma.service';
import { CatalogService } from '../src/catalog/catalog.service';
import { FavoritesService } from '../src/favorites/favorites.service';

const publicVariant = {
  id: 'variant-1',
  size: 'M',
  color: 'Bleu',
  price: 2500,
  stockQty: 8,
  pricingMode: 'PROGRESSIVE',
  priceTiers: [{ minQuantity: 5, price: 2200 }],
};

const productWithReviews = (reviews: Array<{ rating: number }>) => ({
  id: 'product-1',
  shopId: 'shop-1',
  isPublished: true,
  variants: [publicVariant],
  images: [],
  category: null,
  shop: { id: 'shop-1', name: 'Boutique', isVerified: true },
  reviews,
});

function createFavoritesService(
  product: ReturnType<typeof productWithReviews>,
) {
  const prisma = {
    favorite: {
      findMany: jest.fn().mockResolvedValue([{ product }]),
      count: jest.fn().mockResolvedValue(1),
    },
  };
  return {
    service: new FavoritesService(prisma as unknown as PrismaService),
    prisma,
  };
}

describe('favorite product ratings', () => {
  it('uses the catalog average and count for products with multiple reviews', async () => {
    const product = productWithReviews([
      { rating: 5 },
      { rating: 4 },
      { rating: 4 },
    ]);
    const { service, prisma } = createFavoritesService(product);
    const favoriteResult = await service.list('customer-1', 1, 20);
    const catalogPrisma = {
      product: {
        findMany: jest.fn().mockResolvedValue([product]),
        count: jest.fn().mockResolvedValue(1),
      },
    };
    const catalog = new CatalogService(
      catalogPrisma as unknown as PrismaService,
    );
    const catalogResult = await catalog.publicProducts({
      page: 1,
      pageSize: 20,
    });

    expect(favoriteResult.items[0]).toMatchObject({
      ratingAverage: 4.3,
      ratingCount: 3,
    });
    expect(catalogResult.items[0]).toMatchObject({
      ratingAverage: 4.3,
      ratingCount: 3,
    });
    expect(favoriteResult.items[0]).not.toHaveProperty('reviews');
    expect(
      prisma.favorite.findMany.mock.calls[0][0].include.product.include.reviews,
    ).toEqual({ select: { rating: true } });
  });

  it('returns the catalog defaults for products without reviews', async () => {
    const product = productWithReviews([]);
    const { service, prisma } = createFavoritesService(product);

    const result = await service.list('customer-1', 1, 20);

    expect(result.items[0]).toMatchObject({
      ratingAverage: null,
      ratingCount: 0,
    });
    expect(result.items[0].variants[0]).toEqual(publicVariant);
    expect(
      prisma.favorite.findMany.mock.calls[0][0].include.product.include.variants,
    ).toEqual({
      select: {
        id: true,
        size: true,
        color: true,
        price: true,
        stockQty: true,
        pricingMode: true,
        priceTiers: true,
      },
    });
    expect(result.items[0].variants[0]).not.toHaveProperty('sku');
    expect(result.items[0].variants[0]).not.toHaveProperty('productId');
    expect(result.items[0].variants[0]).not.toHaveProperty('createdAt');
    expect(result.items[0].variants[0]).not.toHaveProperty('updatedAt');
  });
});
