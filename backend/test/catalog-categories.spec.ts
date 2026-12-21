import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../src/prisma/prisma.service';
import { CatalogService } from '../src/catalog/catalog.service';
import { CatalogQueryDto } from '../src/catalog/dto/catalog-query.dto';
import {
  catalogQuerySchema,
  createProductSchema,
  updateProductSchema,
} from '../src/common/validation/schemas';
import { ProductsService } from '../src/products/products.service';
import { CreateProductDto } from '../src/products/dto/create-product.dto';
import { UpdateProductDto } from '../src/products/dto/update-product.dto';
import { RequestUser } from '../src/common/types/request-user.type';
import { ShopCategoriesService } from '../src/shop-categories/shop-categories.service';
import { ShopCategoriesController } from '../src/shop-categories/shop-categories.controller';
import { ParseCuidPipe } from '../src/shop-categories/parse-cuid.pipe';
import { ShopsService } from '../src/shops/shops.service';
import { NotificationDeliveryService } from '../src/notifications/notification-delivery.service';

jest.mock('../src/lib/permissions', () => ({
  PERMISSIONS: {
    products: {
      view_product: 'products.view_product',
      add_product: 'products.add_product',
      change_product: 'products.change_product',
    },
  },
  assertShopPermission: jest.fn().mockResolvedValue(undefined),
}));

const user: RequestUser = {
  id: 'merchant-1',
  phone: null,
  role: 'MERCHANT',
};
const validCuid = `c${'a'.repeat(24)}`;
const shopCategory = { id: validCuid, name: 'Accessoires' };
const categorizedProduct = {
  id: 'product-1',
  shopCategoryId: validCuid,
  shopCategory,
};

function createProductsService() {
  const transaction = {
    shop: {
      findUnique: jest.fn().mockResolvedValue({
        isVerified: true,
        subscription: null,
        _count: { products: 0 },
      }),
    },
    product: {
      create: jest.fn().mockResolvedValue({
        id: 'created-product',
        shopCategoryId: validCuid,
        shopCategory,
      }),
    },
  };
  const prisma = {
    shop: {
      findMany: jest.fn().mockResolvedValue([{ id: 'shop-1' }]),
      findUnique: jest.fn().mockResolvedValue({ id: 'shop-1' }),
    },
    category: {
      findUnique: jest.fn().mockResolvedValue({ id: 'global-category' }),
    },
    shopCategory: {
      findFirst: jest.fn().mockResolvedValue({ id: validCuid }),
    },
    product: {
      findMany: jest.fn().mockResolvedValue([categorizedProduct]),
      count: jest.fn().mockResolvedValue(1),
      findFirst: jest.fn().mockResolvedValue(null),
      findUnique: jest.fn().mockResolvedValue({
        id: 'product-1',
        shopId: 'shop-1',
        shop: { isVerified: true, subscription: null },
      }),
      update: jest.fn().mockResolvedValue(categorizedProduct),
    },
    productVariant: {
      findFirst: jest.fn().mockResolvedValue(null),
    },
    $transaction: jest.fn(
      (callback: (tx: typeof transaction) => Promise<unknown>) =>
        callback(transaction),
    ),
  };

  return {
    service: new ProductsService(prisma as unknown as PrismaService),
    prisma,
    transaction,
  };
}

describe('catalog and category contracts', () => {
  it('accepts neighborhood and applies it in the database query before pagination', async () => {
    const query = catalogQuerySchema.parse({
      neighborhood: '  Hamdallaye  ',
      page: '3',
      pageSize: '5',
    });
    expect(query.neighborhood).toBe('Hamdallaye');

    const prisma = {
      product: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
    };
    const service = new CatalogService(prisma as unknown as PrismaService);

    await service.publicProducts(query as CatalogQueryDto);

    const findManyArgs = prisma.product.findMany.mock.calls[0][0];
    expect(findManyArgs.where.shop.neighborhood).toEqual({
      equals: 'Hamdallaye',
      mode: 'insensitive',
    });
    expect(findManyArgs.skip).toBe(10);
    expect(findManyArgs.take).toBe(5);
    expect(prisma.product.count).toHaveBeenCalledWith({
      where: findManyArgs.where,
    });
  });

  it('accepts CUIDs for shop category routes and rejects malformed or unknown IDs', async () => {
    const pipe = new ParseCuidPipe();
    expect(pipe.transform(validCuid)).toBe(validCuid);
    expect(() => pipe.transform('not-a-cuid')).toThrow(BadRequestException);

    const serviceMock = {
      update: jest.fn().mockResolvedValue({ id: validCuid }),
      remove: jest.fn().mockResolvedValue({ ok: true }),
    };
    const controller = new ShopCategoriesController(
      serviceMock as unknown as ShopCategoriesService,
    );
    await controller.update('shop-1', validCuid, user, { name: 'Rayon' });
    await controller.remove('shop-1', validCuid, user);
    expect(serviceMock.update).toHaveBeenCalledWith(
      'shop-1',
      validCuid,
      user,
      { name: 'Rayon' },
    );
    expect(serviceMock.remove).toHaveBeenCalledWith('shop-1', validCuid, user);

    const shopCategoryService = new ShopCategoriesService({
      shopCategory: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
    } as unknown as PrismaService);
    await expect(
      shopCategoryService.update('shop-1', validCuid, user, { name: 'Rayon' }),
    ).rejects.toThrow(NotFoundException);
  });

  it('preserves an omitted category, assigns valid IDs, and clears explicit nulls', async () => {
    const { service, prisma } = createProductsService();

    await service.update(user, 'product-1', {});
    expect(prisma.product.update.mock.calls[0][0].data).not.toHaveProperty(
      'categoryId',
    );

    await service.update(user, 'product-1', {
      categoryId: 'global-category',
    } as UpdateProductDto);
    expect(prisma.product.update.mock.calls[1][0].data.categoryId).toBe(
      'global-category',
    );

    await service.update(user, 'product-1', {
      categoryId: null,
    } as UpdateProductDto);
    expect(prisma.product.update.mock.calls[2][0].data.categoryId).toBeNull();
    expect(updateProductSchema.parse({}).categoryId).toBeUndefined();
    expect(updateProductSchema.parse({ categoryId: null }).categoryId).toBeNull();
    expect(updateProductSchema.safeParse({ categoryId: '' }).success).toBe(false);
    expect(createProductSchema.safeParse({ categoryId: '' }).success).toBe(false);
  });

  it('rejects a missing global category before creating or updating a product', async () => {
    const { service, prisma, transaction } = createProductsService();
    prisma.category.findUnique.mockResolvedValue(null);

    await expect(
      service.create(user, {
        shopId: 'shop-1',
        categoryId: 'missing-category',
        name: 'Produit',
        slug: 'produit',
        variants: [{ price: 100, stockQty: 1 }],
      } as CreateProductDto),
    ).rejects.toThrow(NotFoundException);
    expect(transaction.product.create).not.toHaveBeenCalled();

    await expect(
      service.update(user, 'product-1', {
        categoryId: 'missing-category',
      } as UpdateProductDto),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.product.update).not.toHaveBeenCalled();
  });

  it('allows only shop categories belonging to the product shop', async () => {
    const { service, prisma, transaction } = createProductsService();

    const created = await service.create(user, {
      shopId: 'shop-1',
      shopCategoryId: validCuid,
      name: 'Produit',
      slug: 'produit',
      variants: [{ price: 100, stockQty: 1 }],
    } as CreateProductDto);

    expect(prisma.shopCategory.findFirst).toHaveBeenCalledWith({
      where: { id: validCuid, shopId: 'shop-1' },
      select: { id: true },
    });
    expect(transaction.product.create.mock.calls[0][0].data.shopCategoryId).toBe(
      validCuid,
    );
    expect(created).toEqual({
      id: 'created-product',
      shopCategoryId: validCuid,
      shopCategory,
    });
    expect(transaction.product.create.mock.calls[0][0].include.shopCategory).toEqual({
      select: { id: true, name: true },
    });

    prisma.shopCategory.findFirst.mockResolvedValue(null);
    await expect(
      service.update(user, 'product-1', {
        shopCategoryId: validCuid,
      } as UpdateProductDto),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.product.update).not.toHaveBeenCalled();
  });

  it('returns null category fields when a product is created without a shop category', async () => {
    const { service, transaction } = createProductsService();
    const uncategorizedProduct = {
      id: 'created-product',
      shopCategoryId: null,
      shopCategory: null,
    };
    transaction.product.create.mockResolvedValueOnce(uncategorizedProduct);

    const result = await service.create(user, {
      shopId: 'shop-1',
      name: 'Produit',
      slug: 'produit',
      variants: [{ price: 100, stockQty: 1 }],
    } as CreateProductDto);

    expect(result).toEqual(uncategorizedProduct);
    expect(transaction.product.create.mock.calls[0][0].data.shopCategoryId).toBeNull();
  });

  it('returns the shop category after successful updates, clearing it with null and preserving it when omitted', async () => {
    const { service, prisma } = createProductsService();
    const original = {
      id: 'product-1',
      shopCategoryId: 'cbbbbbbbbbbbbbbbbbbbbbbbb',
      shopCategory: { id: 'cbbbbbbbbbbbbbbbbbbbbbbbb', name: 'Ancien rayon' },
    };
    const assigned = categorizedProduct;
    const cleared = { id: 'product-1', shopCategoryId: null, shopCategory: null };
    prisma.product.update
      .mockResolvedValueOnce(original)
      .mockResolvedValueOnce(assigned)
      .mockResolvedValueOnce(cleared);

    const unchanged = await service.update(user, 'product-1', {});
    expect(unchanged).toEqual(original);
    expect(prisma.product.update.mock.calls[0][0].data).not.toHaveProperty(
      'shopCategoryId',
    );

    const updated = await service.update(user, 'product-1', {
      shopCategoryId: validCuid,
    } as UpdateProductDto);
    expect(updated).toEqual(assigned);
    expect(prisma.product.update.mock.calls[1][0].data.shopCategoryId).toBe(
      validCuid,
    );

    const removed = await service.update(user, 'product-1', {
      shopCategoryId: null,
    } as UpdateProductDto);
    expect(removed).toEqual(cleared);
    expect(prisma.product.update.mock.calls[2][0].data.shopCategoryId).toBeNull();
    expect(prisma.product.update.mock.calls[2][0].include.shopCategory).toEqual({
      select: { id: true, name: true },
    });
  });

  it('returns the shop category from public and private product detail reads', async () => {
    const publicMocks = createProductsService();
    publicMocks.prisma.product.findFirst.mockResolvedValueOnce(categorizedProduct);
    const publicResult = await publicMocks.service.findById(
      { ...user, role: 'CLIENT' },
      'product-1',
    );
    expect(publicResult).toEqual(categorizedProduct);
    expect(
      publicMocks.prisma.product.findFirst.mock.calls[0][0].include.shopCategory,
    ).toEqual({ select: { id: true, name: true } });

    const privateMocks = createProductsService();
    const privateProduct = {
      ...categorizedProduct,
      shopId: 'shop-1',
      isPublished: false,
      shop: { isPublished: false, isVerified: false },
    };
    privateMocks.prisma.product.findUnique.mockResolvedValueOnce(privateProduct);
    const privateResult = await privateMocks.service.findById(user, 'product-1');
    expect(privateResult).toEqual(privateProduct);
    expect(
      privateMocks.prisma.product.findUnique.mock.calls[0][0].include.shopCategory,
    ).toEqual({ select: { id: true, name: true } });
  });

  it('returns shop categories in merchant and shop product lists', async () => {
    const { service, prisma } = createProductsService();

    const merchantResult = await service.listMerchantProducts(
      { ...user, role: 'ADMIN', isSuperAdmin: true },
      {},
    );
    expect(merchantResult.items[0]).toEqual(categorizedProduct);
    expect(
      prisma.product.findMany.mock.calls[0][0].include.shopCategory,
    ).toEqual({ select: { id: true, name: true } });

    const shopResult = await service.listByShop('shop-1', user);
    expect(shopResult[0]).toEqual(categorizedProduct);
    expect(
      prisma.product.findMany.mock.calls[1][0].include.shopCategory,
    ).toEqual({ select: { id: true, name: true } });
  });

  it('returns shop categories in public catalog lists and details', async () => {
    const prisma = {
      product: {
        findMany: jest.fn().mockResolvedValue([categorizedProduct]),
        count: jest.fn().mockResolvedValue(1),
        findFirst: jest.fn().mockResolvedValue(categorizedProduct),
      },
    };
    const service = new CatalogService(prisma as unknown as PrismaService);

    const listResult = await service.publicProducts({ page: 1, pageSize: 20 });
    expect(listResult.items[0]).toEqual({
      ...categorizedProduct,
      promotion: null,
    });
    expect(
      prisma.product.findMany.mock.calls[0][0].include.shopCategory,
    ).toEqual({ select: { id: true, name: true } });

    const detailResult = await service.publicProduct('product-1');
    expect(detailResult).toEqual(categorizedProduct);
    expect(
      prisma.product.findFirst.mock.calls[0][0].include.shopCategory,
    ).toEqual({ select: { id: true, name: true } });
  });

  it('returns only public shop category fields in products nested in shop responses', async () => {
    const shop = {
      id: 'shop-1',
      userId: 'owner-1',
      products: [categorizedProduct],
    };
    const prisma = {
      shop: {
        findMany: jest.fn().mockResolvedValue([shop]),
        count: jest.fn().mockResolvedValue(1),
        findFirst: jest.fn().mockResolvedValue(shop),
      },
    };
    const service = new ShopsService(
      prisma as unknown as PrismaService,
      {} as NotificationDeliveryService,
    );

    const listResult = await service.list({}, { ...user, role: 'CLIENT' });
    expect(listResult.items[0].products[0]).toEqual(categorizedProduct);
    const listProjection =
      prisma.shop.findMany.mock.calls[0][0].select.products.select;
    expect(listProjection.shopCategory).toEqual({
      select: { id: true, name: true },
    });

    const detailResult = await service.findById(
      { ...user, role: 'CLIENT' },
      'shop-1',
    );
    expect(detailResult.products[0]).toEqual(categorizedProduct);
    expect(detailResult).not.toHaveProperty('userId');
    const detailProjection =
      prisma.shop.findFirst.mock.calls[0][0].select.products.select;
    expect(detailProjection.shopCategory).toEqual({
      select: { id: true, name: true },
    });
  });
});
