import { PrismaService } from '../src/prisma/prisma.service';
import { CatalogService } from '../src/catalog/catalog.service';
import { ProductsService } from '../src/products/products.service';
import { ShopsService } from '../src/shops/shops.service';
import { FavoritesService } from '../src/favorites/favorites.service';
import { RequestUser } from '../src/common/types/request-user.type';
import { NotificationDeliveryService } from '../src/notifications/notification-delivery.service';

jest.mock('../src/lib/permissions', () => ({
  PERMISSIONS: {
    products: { view_product: 'products.view_product' },
    shops: { view_shop: 'shops.view_shop' },
    wallets: { manage_payout: 'wallets.manage_payout' },
  },
  assertShopPermission: jest.fn().mockResolvedValue(undefined),
  hasPermission: jest.fn().mockReturnValue(false),
}));

const expectedPublicVariantSelect = {
  id: true,
  size: true,
  color: true,
  price: true,
  stockQty: true,
  pricingMode: true,
  priceTiers: true,
};

const publicVariant = {
  id: 'variant-1',
  size: 'M',
  color: 'Bleu',
  price: 2500,
  stockQty: 8,
  pricingMode: 'PROGRESSIVE',
  priceTiers: [{ minQuantity: 5, price: 2200 }],
};

const merchantVariant = {
  ...publicVariant,
  productId: 'product-1',
  sku: 'SKU-1',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-02T00:00:00.000Z'),
};

const publicProduct = {
  id: 'product-1',
  shopId: 'shop-1',
  isPublished: true,
  variants: [publicVariant],
  reviews: [],
};

function expectPublicVariantProjection(variants: unknown) {
  expect(variants).toEqual({ select: expectedPublicVariantSelect });
}

function expectNoPrivateVariantFields(variant: Record<string, unknown>) {
  expect(variant).not.toHaveProperty('sku');
  expect(variant).not.toHaveProperty('productId');
  expect(variant).not.toHaveProperty('createdAt');
  expect(variant).not.toHaveProperty('updatedAt');
}

describe('public ProductVariant projections', () => {
  it('limits catalog lists, SQL price-sorted lists, and product details', async () => {
    const prisma = {
      product: {
        findMany: jest.fn().mockResolvedValue([publicProduct]),
        count: jest.fn().mockResolvedValue(1),
        findFirst: jest.fn().mockResolvedValue(publicProduct),
      },
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'product-1' }]),
    };
    const service = new CatalogService(prisma as unknown as PrismaService);

    const list = await service.publicProducts({ page: 1, pageSize: 20 });
    const sortedList = await service.publicProducts({
      page: 1,
      pageSize: 20,
      sort: 'price_asc',
    });
    const detail = await service.publicProduct('product-1');

    expectPublicVariantProjection(
      prisma.product.findMany.mock.calls[0][0].include.variants,
    );
    expectPublicVariantProjection(
      prisma.product.findMany.mock.calls[1][0].include.variants,
    );
    expectPublicVariantProjection(
      prisma.product.findFirst.mock.calls[0][0].include.variants,
    );
    for (const product of [
      list.items[0],
      sortedList.items[0],
      detail,
    ]) {
      expect(product.variants[0]).toEqual(publicVariant);
      expectNoPrivateVariantFields(product.variants[0]);
    }
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('limits public product lists and public product details', async () => {
    const prisma = {
      product: {
        findMany: jest.fn().mockResolvedValue([publicProduct]),
        count: jest.fn().mockResolvedValue(1),
        findFirst: jest.fn().mockResolvedValue(publicProduct),
      },
    };
    const service = new ProductsService(prisma as unknown as PrismaService);
    const client = {
      id: 'client-1',
      phone: null,
      role: 'CLIENT',
    } as RequestUser;

    const list = await service.list({});
    const detail = await service.findById(client, 'product-1');

    expectPublicVariantProjection(
      prisma.product.findMany.mock.calls[0][0].include.variants,
    );
    expectPublicVariantProjection(
      prisma.product.findFirst.mock.calls[0][0].include.variants,
    );
    expect(list.items[0].variants[0]).toEqual(publicVariant);
    expect(detail.variants[0]).toEqual(publicVariant);
    expectNoPrivateVariantFields(list.items[0].variants[0]);
    expectNoPrivateVariantFields(detail.variants[0]);
  });

  it('limits variants in public shop lists and shop details', async () => {
    const publicShop = {
      id: 'shop-1',
      userId: 'owner-1',
      products: [publicProduct],
    };
    const prisma = {
      shop: {
        findMany: jest.fn().mockResolvedValue([publicShop]),
        count: jest.fn().mockResolvedValue(1),
        findFirst: jest.fn().mockResolvedValue(publicShop),
      },
    };
    const service = new ShopsService(
      prisma as unknown as PrismaService,
      {} as NotificationDeliveryService,
    );
    const client = {
      id: 'client-1',
      phone: null,
      role: 'CLIENT',
    } as RequestUser;

    const list = await service.list({}, client);
    const detail = await service.findById(client, 'shop-1');
    const listSelect = prisma.shop.findMany.mock.calls[0][0].select;
    const detailSelect = prisma.shop.findFirst.mock.calls[0][0].select;

    expectPublicVariantProjection(
      listSelect.products.select.variants,
    );
    expectPublicVariantProjection(
      detailSelect.products.select.variants,
    );
    expect(list.items[0].products[0].variants[0]).toEqual(publicVariant);
    expect(detail.products[0].variants[0]).toEqual(publicVariant);
    expectNoPrivateVariantFields(list.items[0].products[0].variants[0]);
    expectNoPrivateVariantFields(detail.products[0].variants[0]);
  });

  it('limits variants returned in the customer favorites list', async () => {
    const prisma = {
      favorite: {
        findMany: jest.fn().mockResolvedValue([
          { product: publicProduct },
        ]),
        count: jest.fn().mockResolvedValue(1),
      },
    };
    const service = new FavoritesService(prisma as unknown as PrismaService);

    const result = await service.list('client-1', 1, 20);

    expectPublicVariantProjection(
      prisma.favorite.findMany.mock.calls[0][0].include.product.include.variants,
    );
    expect(result.items[0].variants[0]).toEqual(publicVariant);
    expectNoPrivateVariantFields(result.items[0].variants[0]);
  });
});

describe('merchant ProductVariant projections', () => {
  it('retains the full variant and SKU for merchant product lists', async () => {
    const merchantProduct = { ...publicProduct, variants: [merchantVariant] };
    const prisma = {
      shop: {
        findMany: jest.fn().mockResolvedValue([{ id: 'shop-1' }]),
      },
      product: {
        findMany: jest.fn().mockResolvedValue([merchantProduct]),
        count: jest.fn().mockResolvedValue(1),
      },
    };
    const service = new ProductsService(prisma as unknown as PrismaService);
    const admin = {
      id: 'admin-1',
      phone: null,
      role: 'ADMIN',
      isSuperAdmin: true,
    } as RequestUser;

    const result = await service.listMerchantProducts(admin, {});

    expect(prisma.product.findMany.mock.calls[0][0].include.variants).toBe(true);
    expect(result.items[0].variants[0]).toEqual(merchantVariant);
    expect(result.items[0].variants[0].sku).toBe('SKU-1');
  });

  it('retains the full variant and SKU in authorized private product details', async () => {
    const privateProduct = {
      ...publicProduct,
      isPublished: false,
      variants: [merchantVariant],
      shop: { isPublished: false, isVerified: false },
    };
    const prisma = {
      product: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn().mockResolvedValue(privateProduct),
      },
    };
    const service = new ProductsService(prisma as unknown as PrismaService);
    const merchant = {
      id: 'merchant-1',
      phone: null,
      role: 'MERCHANT',
    } as RequestUser;

    const result = await service.findById(merchant, 'product-1');

    expect(prisma.product.findUnique.mock.calls[0][0].include.variants).toBe(
      true,
    );
    expect(result.variants[0]).toEqual(merchantVariant);
    expect(result.variants[0]).toHaveProperty('sku', 'SKU-1');
  });

  it('retains the full variant and SKU in merchant shop details', async () => {
    const merchantShop = {
      id: 'shop-1',
      userId: 'merchant-1',
      products: [{ ...publicProduct, variants: [merchantVariant] }],
    };
    const prisma = {
      shop: {
        findFirst: jest.fn().mockResolvedValue(merchantShop),
      },
    };
    const service = new ShopsService(
      prisma as unknown as PrismaService,
      {} as NotificationDeliveryService,
    );

    const result = await service.findByUserId('merchant-1');

    expect(
      prisma.shop.findFirst.mock.calls[0][0].select.products.select.variants,
    ).toBe(true);
    expect(result.products[0].variants[0]).toEqual(merchantVariant);
    expect(result.products[0].variants[0].sku).toBe('SKU-1');
  });
});
