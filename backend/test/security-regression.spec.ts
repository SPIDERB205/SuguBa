import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { promises as fsPromises } from 'fs';
import {
  OrderStatus,
  MerchantPayoutMode,
  MerchantPayoutStatus,
  BulkPricingMode,
  PaymentMethod,
  Prisma,
  Role,
  ShopMemberRole,
  UserStatus,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { AuthService } from '../src/auth/auth.service';
import { GoogleIdentityService } from '../src/auth/google-identity.service';
import { ConfigService } from '@nestjs/config';
import { loginSchema } from '../src/common/validation/schemas';
import { OrdersService } from '../src/orders/orders.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { isShopPublic, publicShopSelect, publicShopWhere } from '../src/common/shop-availability';
import { CatalogService } from '../src/catalog/catalog.service';
import { calculatePriceSegments, validatePriceTiers } from '../src/common/bulk-pricing';
import { ProductsService } from '../src/products/products.service';
import { WalletsService } from '../src/wallets/wallets.service';
import { ShopsService } from '../src/shops/shops.service';

describe('security regressions', () => {
  it('records manual payout review without changing financial status', async () => {
    const payout = {
      id: 'payout-1', mode: MerchantPayoutMode.MANUAL,
      status: MerchantPayoutStatus.REQUESTED, requestedById: 'merchant-1',
    };
    const tx = {
      merchantPayout: { findUnique: jest.fn().mockResolvedValue(payout) },
      merchantPayoutAudit: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({}),
      },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new WalletsService(prisma as unknown as PrismaService, []);

    await expect(service.reviewManualPayout('payout-1', 'Contrôle des justificatifs', 'admin-1'))
      .resolves.toEqual({ id: 'payout-1', reviewRecorded: true });
    expect(tx.merchantPayoutAudit.create).toHaveBeenCalledWith({
      data: {
        payoutId: 'payout-1', actorId: 'admin-1',
        action: 'MANUAL_PAYOUT_REVIEWED', reason: 'Contrôle des justificatifs',
      },
    });
    expect(tx.merchantPayout).not.toHaveProperty('update');
  });

  it('prevents the reviewer from making the final manual payout decision', async () => {
    const payout = {
      id: 'payout-1', mode: MerchantPayoutMode.MANUAL,
      status: MerchantPayoutStatus.REQUESTED, requestedById: 'merchant-1',
      walletId: 'wallet-1', shopId: 'shop-1', amount: 5000,
    };
    const tx = {
      merchantPayout: { findUnique: jest.fn().mockResolvedValue(payout), update: jest.fn() },
      merchantPayoutAudit: {
        findFirst: jest.fn().mockResolvedValue({ actorId: 'admin-1' }),
        create: jest.fn(),
      },
      merchantWallet: { findUniqueOrThrow: jest.fn(), update: jest.fn() },
      ledgerEntry: { create: jest.fn() },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new WalletsService(prisma as unknown as PrismaService, []);

    await expect(service.resolveManualPayout('payout-1', true, 'Transfert vérifié', 'admin-1'))
      .rejects.toBeInstanceOf(ConflictException);
    expect(tx.merchantPayout.update).not.toHaveBeenCalled();
    expect(tx.merchantWallet.update).not.toHaveBeenCalled();
    expect(tx.ledgerEntry.create).not.toHaveBeenCalled();
  });


  it('calculates wholesale prices at the threshold for both merchant modes', () => {
    const base = new Prisma.Decimal(2000);
    const tiers = validatePriceTiers(base, [{ minQuantity: 10, price: 1800 }]);
    const total = (mode: BulkPricingMode, quantity: number) =>
      calculatePriceSegments(base, mode, tiers, quantity)
        .reduce((sum, segment) => sum.add(segment.unitPrice.mul(segment.quantity)), new Prisma.Decimal(0))
        .toNumber();
    expect(total(BulkPricingMode.FLAT, 9)).toBe(18000);
    expect(total(BulkPricingMode.FLAT, 10)).toBe(18000);
    expect(total(BulkPricingMode.PROGRESSIVE, 10)).toBe(19800);
    expect(total(BulkPricingMode.PROGRESSIVE, 11)).toBe(21600);
    expect(() => validatePriceTiers(base, [{ minQuantity: 10, price: 2100 }])).toThrow();
    expect(() => validatePriceTiers(base, [
      { minQuantity: 10, price: 1800 }, { minQuantity: 10, price: 1700 },
    ])).toThrow();
  });

  it('lists only public shops with explicitly selected public fields', async () => {
    const prisma = {
      shop: {
        findMany: jest.fn().mockResolvedValue([{ id: 'shop-1', name: 'Boutique', bannerUrl: null, bannerUrls: [] }]),
        count: jest.fn().mockResolvedValue(1),
      },
    };
    const service = new CatalogService(prisma as unknown as PrismaService);
    const result = await service.publicShops({ page: 2, pageSize: 10 });
    const query = prisma.shop.findMany.mock.calls[0][0];
    expect(query.where).toEqual(publicShopWhere());
    expect(query.select).toEqual({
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
    });
    expect(query.skip).toBe(10);
    expect(prisma.shop.count).toHaveBeenCalledWith({ where: query.where });
    expect(result).toEqual({ items: [{ id: 'shop-1', name: 'Boutique', bannerUrl: null, bannerUrls: [] }], total: 1, page: 2, pageSize: 10 });
  });

  it('only exposes public shop details and filters storefront products by shop', async () => {
    const prisma = {
      shop: { findFirst: jest.fn().mockResolvedValue(null) },
      product: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
    };
    const service = new CatalogService(prisma as unknown as PrismaService);
    await expect(service.publicShop('shop-1')).rejects.toMatchObject({ status: 404 });
    const shopQuery = prisma.shop.findFirst.mock.calls[0][0];
    expect(shopQuery.where).toEqual({
      id: 'shop-1',
      ...publicShopWhere(),
    });

    expect(shopQuery.select).not.toHaveProperty('payoutPhone');
    await service.publicProducts({ shopId: 'shop-1', page: 1, pageSize: 20 });
    expect(prisma.product.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ shopId: 'shop-1', isPublished: true }),
      include: expect.objectContaining({
        shop: { select: publicShopSelect },
      }),
    }));
  });

  it('uses a public shop projection for catalog product details', async () => {
    const prisma = {
      product: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'product-1',
          shop: { id: 'shop-1', name: 'Boutique' },
        }),
      },
    };
    const service = new CatalogService(prisma as unknown as PrismaService);

    await service.publicProduct('product-1');

    expect(prisma.product.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'product-1', isPublished: true, shop: publicShopWhere() },
      include: expect.objectContaining({ shop: { select: publicShopSelect } }),
    }));
  });

  it('uses a public shop projection for client-facing product lists and details', async () => {
    const prisma = {
      product: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        findFirst: jest.fn().mockResolvedValue({
          id: 'product-1',
          shop: { id: 'shop-1', name: 'Boutique' },
        }),
      },
    };
    const service = new ProductsService(prisma as unknown as PrismaService);
    const client = { id: 'client-1', phone: '+22360000001', role: Role.CLIENT };

    await service.list({});
    expect(prisma.product.findMany.mock.calls[0][0].include.shop).toEqual({ select: publicShopSelect });

    await service.findById(client, 'product-1');
    expect(prisma.product.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'product-1', isPublished: true, shop: publicShopWhere() },
      include: expect.objectContaining({ shop: { select: publicShopSelect } }),
    }));
  });

  it('limits public shop lists to public fields and published products', async () => {
    const prisma = {
      shop: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
    };
    const service = new ShopsService(
      prisma as unknown as PrismaService,
      {} as import('../src/notifications/notification-delivery.service').NotificationDeliveryService,
    );

    await service.list({ page: 1, limit: 20 });

    const query = prisma.shop.findMany.mock.calls[0][0];
    expect(query.select).not.toHaveProperty('payoutPhone');
    expect(query.select.products.where).toEqual({ isPublished: true });
    expect(query.select.products.select).toHaveProperty('variants');
    expect(query.where).toEqual(publicShopWhere());
  });

  it('keeps private shop data available to an authorized merchant only', async () => {
    const internalShop = {
      id: 'shop-1',
      userId: 'merchant-1',
      isPublished: false,
      isVerified: false,
      payoutPhone: '+22360000000',
      products: [{ id: 'draft-1', isPublished: false, variants: [] }],
    };
    const prisma = {
      shop: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn()
          .mockResolvedValueOnce({ id: 'shop-1', userId: 'merchant-1' })
          .mockResolvedValueOnce({ userId: 'merchant-1', members: [] }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(internalShop),
      },
    };
    const service = new ShopsService(
      prisma as unknown as PrismaService,
      {} as import('../src/notifications/notification-delivery.service').NotificationDeliveryService,
    );

    await expect(service.findById(
      { id: 'merchant-1', phone: '+22360000000', role: Role.MERCHANT },
      'shop-1',
    )).resolves.toEqual(internalShop);
    expect(prisma.shop.findUniqueOrThrow.mock.calls[0][0].select).toHaveProperty('payoutPhone', true);
    expect(prisma.shop.findUniqueOrThrow.mock.calls[0][0].select.products.select).not.toHaveProperty('where');
  });

  it('does not expose payout details to a shop member with view permission', async () => {
    const memberShop = {
      id: 'shop-1',
      isPublished: false,
      isVerified: false,
      products: [],
    };
    const prisma = {
      shop: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn()
          .mockResolvedValueOnce({ id: 'shop-1', userId: 'owner-1' })
          .mockResolvedValueOnce({
            userId: 'owner-1',
            members: [{ role: ShopMemberRole.SALES_AGENT, customPermissions: [] }],
          }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(memberShop),
      },
    };
    const service = new ShopsService(
      prisma as unknown as PrismaService,
      {} as import('../src/notifications/notification-delivery.service').NotificationDeliveryService,
    );

    await expect(service.findById(
      { id: 'sales-1', phone: '+22360000003', role: Role.MERCHANT },
      'shop-1',
    )).resolves.toEqual(memberShop);
    const select = prisma.shop.findUniqueOrThrow.mock.calls[0][0].select;
    expect(select).not.toHaveProperty('payoutPhone');
    expect(select).not.toHaveProperty('payoutProvider');
    expect(select).not.toHaveProperty('merchantCode');
    expect(select).not.toHaveProperty('merchantCodeProvider');
  });

  it('allows shop managers to update commercial details but not financial data or receive it in responses', async () => {
    const shop = {
      id: 'shop-1',
      userId: 'owner-1',
      isVerified: false,
      isPublished: false,
      verifiedAt: null,
      publishedAt: null,
    };
    const financialShop = {
      ...shop,
      payoutPhone: '+22360000000',
      payoutProvider: 'provider',
      merchantCode: 'merchant-code',
      merchantCodeProvider: 'merchant-provider',
      subscription: null,
    };
    const prisma = {
      shop: {
        findUnique: jest.fn()
          .mockResolvedValueOnce(shop)
          .mockResolvedValueOnce({
            userId: 'owner-1',
            members: [{ role: ShopMemberRole.MANAGER, customPermissions: [] }],
          }),
        update: jest.fn().mockResolvedValue(financialShop),
      },
    };
    const service = new ShopsService(
      prisma as unknown as PrismaService,
      {} as import('../src/notifications/notification-delivery.service').NotificationDeliveryService,
    );
    const manager = { id: 'manager-1', phone: '+22360000001', role: Role.MERCHANT };

    const result = await service.update(manager, 'shop-1', { name: 'Nom commercial modifié' });
    expect(prisma.shop.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ name: 'Nom commercial modifié' }),
    }));
    expect(result).not.toHaveProperty('payoutPhone');
    expect(result).not.toHaveProperty('payoutProvider');
    expect(result).not.toHaveProperty('merchantCode');
    expect(result).not.toHaveProperty('merchantCodeProvider');

    for (const field of ['payoutPhone', 'payoutProvider', 'merchantCode', 'merchantCodeProvider'] as const) {
      prisma.shop.findUnique
        .mockResolvedValueOnce(shop)
        .mockResolvedValueOnce({
          userId: 'owner-1',
          members: [{ role: ShopMemberRole.MANAGER, customPermissions: [] }],
        });
      await expect(service.update(manager, 'shop-1', { [field]: 'modification non autorisée' }))
        .rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(prisma.shop.update).toHaveBeenCalledTimes(1);
  });

  it('allows the shop owner to update financial details', async () => {
    const prisma = {
      shop: {
        findUnique: jest.fn()
          .mockResolvedValueOnce({ id: 'shop-1', userId: 'owner-1' })
          .mockResolvedValueOnce({ userId: 'owner-1', members: [] }),
        update: jest.fn().mockResolvedValue({
          id: 'shop-1',
          payoutPhone: '+22360000000',
          payoutProvider: 'provider',
          merchantCode: 'merchant-code',
          merchantCodeProvider: 'merchant-provider',
          subscription: null,
        }),
      },
    };
    const service = new ShopsService(
      prisma as unknown as PrismaService,
      {} as import('../src/notifications/notification-delivery.service').NotificationDeliveryService,
    );

    await expect(service.update(
      { id: 'owner-1', phone: '+22360000000', role: Role.MERCHANT },
      'shop-1',
      {
        payoutPhone: '+22360000000',
        payoutProvider: 'provider',
        merchantCode: 'merchant-code',
        merchantCodeProvider: 'merchant-provider',
      },
    )).resolves.toHaveProperty('payoutPhone', '+22360000000');
    expect(prisma.shop.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        payoutPhone: '+22360000000',
        payoutProvider: 'provider',
        merchantCode: 'merchant-code',
        merchantCodeProvider: 'merchant-provider',
      }),
    }));
  });

  it('allows only an administrator with payout-management permission to update financial details', async () => {
    const shop = { id: 'shop-1', userId: 'owner-1' };
    const prisma = {
      shop: {
        findUnique: jest.fn().mockResolvedValue(shop),
        update: jest.fn().mockResolvedValue({ id: 'shop-1', payoutPhone: '+22360000000' }),
      },
    };
    const service = new ShopsService(
      prisma as unknown as PrismaService,
      {} as import('../src/notifications/notification-delivery.service').NotificationDeliveryService,
    );

    await expect(service.update(
      {
        id: 'admin-1',
        phone: '+22360000001',
        role: Role.ADMIN,
        permissions: ['shops.change_shop', 'wallets.manage_payout'],
      },
      'shop-1',
      { payoutPhone: '+22360000000' },
    )).resolves.toHaveProperty('payoutPhone', '+22360000000');
    expect(prisma.shop.update).toHaveBeenCalledTimes(1);

    prisma.shop.update.mockClear();
    await expect(service.update(
      { id: 'admin-2', phone: '+22360000002', role: Role.ADMIN, permissions: ['shops.change_shop'] },
      'shop-1',
      { payoutPhone: '+22360000000' },
    )).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.shop.update).not.toHaveBeenCalled();
  });

  it('requires payout-management permission for administrator financial data in internal shop lists', async () => {
    const financialFields = ['payoutPhone', 'payoutProvider', 'merchantCode', 'merchantCodeProvider'];
    const readList = async (permissions: string[]) => {
      const prisma = {
        shop: {
          findMany: jest.fn().mockResolvedValue([]),
          count: jest.fn().mockResolvedValue(0),
        },
      };
      const service = new ShopsService(
        prisma as unknown as PrismaService,
        {} as import('../src/notifications/notification-delivery.service').NotificationDeliveryService,
      );
      await service.list(
        { onlyPublished: false },
        { id: 'admin-1', phone: '+22360000001', role: Role.ADMIN, permissions },
      );
      return prisma.shop.findMany.mock.calls[0][0].select;
    };

    const authorizedSelect = await readList(['shops.view_shop', 'wallets.manage_payout']);
    const unauthorizedSelect = await readList(['shops.view_shop']);
    for (const field of financialFields) {
      expect(authorizedSelect).toHaveProperty(field, true);
      expect(unauthorizedSelect).not.toHaveProperty(field);
    }
  });

  it('requires payout-management permission for administrator financial data in shop details', async () => {
    const financialFields = ['payoutPhone', 'payoutProvider', 'merchantCode', 'merchantCodeProvider'];
    for (const isPublic of [true, false]) {
      for (const canViewFinancialData of [true, false]) {
        const prisma = {
          shop: {
            findFirst: jest.fn().mockResolvedValue(
              isPublic ? { id: 'shop-1', userId: 'owner-1', name: 'Boutique publique' } : null,
            ),
            findUnique: jest.fn().mockResolvedValue({ id: 'shop-1', userId: 'owner-1' }),
            findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'shop-1', payoutPhone: '+22360000000' }),
          },
        };
        const service = new ShopsService(
          prisma as unknown as PrismaService,
          {} as import('../src/notifications/notification-delivery.service').NotificationDeliveryService,
        );
        const permissions = ['shops.view_shop'];
        if (canViewFinancialData) permissions.push('wallets.manage_payout');

        const result = await service.findById(
          { id: 'admin-1', phone: '+22360000001', role: Role.ADMIN, permissions },
          'shop-1',
        );

        if (isPublic && !canViewFinancialData) {
          expect(result).not.toHaveProperty('userId');
          for (const field of financialFields) expect(result).not.toHaveProperty(field);
          expect(prisma.shop.findUniqueOrThrow).not.toHaveBeenCalled();
        } else {
          const select = prisma.shop.findUniqueOrThrow.mock.calls[0][0].select;
          for (const field of financialFields) {
            if (canViewFinancialData) expect(select).toHaveProperty(field, true);
            else expect(select).not.toHaveProperty(field);
          }
        }
      }
    }
  });

  it('does not let an administrator who owns a shop bypass payout permission', async () => {
    const prisma = {
      shop: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn()
          .mockResolvedValueOnce({ id: 'shop-1', userId: 'admin-1' })
          .mockResolvedValueOnce({ id: 'shop-1', userId: 'admin-1' }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ id: 'shop-1' }),
        update: jest.fn(),
      },
    };
    const service = new ShopsService(
      prisma as unknown as PrismaService,
      {} as import('../src/notifications/notification-delivery.service').NotificationDeliveryService,
    );
    const adminOwner = {
      id: 'admin-1',
      phone: '+22360000001',
      role: Role.ADMIN,
      permissions: ['shops.view_shop', 'shops.change_shop'],
    };

    await service.findById(adminOwner, 'shop-1');
    const select = prisma.shop.findUniqueOrThrow.mock.calls[0][0].select;
    expect(select).not.toHaveProperty('payoutPhone');
    await expect(service.update(adminOwner, 'shop-1', { payoutPhone: '+22360000000' }))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.shop.update).not.toHaveBeenCalled();
  });

  it('retains payout details in internal shop lists for the authorized owner', async () => {
    const fullOwnerShop = {
      id: 'shop-1',
      userId: 'merchant-1',
      payoutPhone: '+22360000000',
      products: [],
    };
    const prisma = {
      shop: {
        findMany: jest.fn()
          .mockResolvedValueOnce([{ id: 'shop-1', userId: 'merchant-1' }])
          .mockResolvedValueOnce([{ id: 'shop-1', userId: 'merchant-1', products: [] }])
          .mockResolvedValueOnce([fullOwnerShop]),
        findUnique: jest.fn().mockResolvedValue({ userId: 'merchant-1', members: [] }),
        count: jest.fn().mockResolvedValue(1),
      },
    };
    const service = new ShopsService(
      prisma as unknown as PrismaService,
      {} as import('../src/notifications/notification-delivery.service').NotificationDeliveryService,
    );

    await expect(service.list(
      { onlyPublished: false },
      { id: 'merchant-1', phone: '+22360000000', role: Role.MERCHANT },
    )).resolves.toMatchObject({ items: [fullOwnerShop], total: 1 });
    expect(prisma.shop.findMany.mock.calls[2][0].select).toHaveProperty('payoutPhone', true);
  });

  it('does not return private shops to a user without shop-view permission', async () => {
    const prisma = {
      shop: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn()
          .mockResolvedValueOnce({ id: 'shop-1' })
          .mockResolvedValueOnce({ userId: 'owner-1', members: [] }),
        findUniqueOrThrow: jest.fn(),
      },
    };
    const service = new ShopsService(
      prisma as unknown as PrismaService,
      {} as import('../src/notifications/notification-delivery.service').NotificationDeliveryService,
    );

    await expect(service.findById(
      { id: 'merchant-2', phone: '+22360000002', role: Role.MERCHANT },
      'shop-1',
    )).rejects.toMatchObject({ status: 403 });
    expect(prisma.shop.findUniqueOrThrow).not.toHaveBeenCalled();
  });

  it('retains access to a private product for an authorized merchant', async () => {
    const privateProduct = {
      id: 'draft-1',
      isPublished: false,
      shopId: 'shop-1',
      shop: { isPublished: false, isVerified: false },
    };
    const prisma = {
      product: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn().mockResolvedValue(privateProduct),
      },
      shop: {
        findUnique: jest.fn().mockResolvedValue({ userId: 'merchant-1', members: [] }),
      },
    };
    const service = new ProductsService(prisma as unknown as PrismaService);

    await expect(service.findById(
      { id: 'merchant-1', phone: '+22360000000', role: Role.MERCHANT },
      'draft-1',
    )).resolves.toEqual(privateProduct);
    expect(prisma.shop.findUnique).toHaveBeenCalled();
  });

  it('blocks publishing a product for an unverified shop but allows drafts', async () => {
    const shop = {
      findUnique: jest.fn()
        .mockResolvedValueOnce({ userId: 'merchant-1', members: [] })
        .mockResolvedValueOnce({ id: 'shop-1', isVerified: false }),
    };
    const product = {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'product-1' }),
    };
    const service = new ProductsService({
      shop,
      product,
      $transaction: jest.fn((callback) => callback({ shop, product })),
    } as unknown as PrismaService);
    const merchant = { id: 'merchant-1', phone: '+22360000000', role: Role.MERCHANT };
    const productInput = {
      shopId: 'shop-1',
      name: 'Produit',
      slug: 'produit',
      variants: [],
    };

    await expect(service.create(merchant, { ...productInput, isPublished: true }))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(product.create).not.toHaveBeenCalled();

    shop.findUnique
      .mockResolvedValueOnce({ userId: 'merchant-1', members: [] })
      .mockResolvedValueOnce({ id: 'shop-1', isVerified: false });
    await service.create(merchant, { ...productInput, isPublished: false });
    expect(product.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ isPublished: false }),
    }));
  });

  it('requires products.add_product for a provided shopId', async () => {
    const productCreate = jest.fn();
    const service = new ProductsService({
      shop: {
        findUnique: jest.fn().mockResolvedValue({ userId: 'merchant-1', members: [] }),
      },
      product: { create: productCreate },
    } as unknown as PrismaService);
    const merchantWithoutPermission = {
      id: 'merchant-1',
      phone: '+22360000000',
      role: Role.MERCHANT,
      permissions: [],
    };

    await expect(service.create(merchantWithoutPermission, {
      shopId: 'shop-1',
      name: 'Produit',
      slug: 'produit',
      variants: [],
    })).rejects.toBeInstanceOf(ForbiddenException);
    expect(productCreate).not.toHaveBeenCalled();
  });

  it('requires products.add_product when the shop is selected automatically', async () => {
    const productCreate = jest.fn();
    const service = new ProductsService({
      shop: {
        findFirst: jest.fn().mockResolvedValue({ id: 'shop-1' }),
        findUnique: jest.fn().mockResolvedValue({ userId: 'merchant-1', members: [] }),
      },
      product: { create: productCreate },
    } as unknown as PrismaService);
    const merchantWithoutPermission = {
      id: 'merchant-1',
      phone: '+22360000000',
      role: Role.MERCHANT,
      permissions: [],
    };

    await expect(service.create(merchantWithoutPermission, {
      name: 'Produit',
      slug: 'produit',
      variants: [],
    })).rejects.toBeInstanceOf(ForbiddenException);
    expect(productCreate).not.toHaveBeenCalled();
  });

  it('enforces maxProducts and allows creating products below the configured limit', async () => {
    const createAtLimit = jest.fn();
    const limitedService = new ProductsService({
      shop: {
        findUnique: jest.fn()
          .mockResolvedValueOnce({ userId: 'merchant-1', members: [] })
          .mockResolvedValueOnce({
            id: 'shop-1',
            isVerified: true,
            subscription: { maxProducts: 1 },
            _count: { products: 1 },
          }),
      },
      product: { findFirst: jest.fn().mockResolvedValue(null), create: createAtLimit },
      $transaction: jest.fn((callback) => callback({
        shop: {
          findUnique: jest.fn().mockResolvedValue({
            isVerified: true,
            subscription: { maxProducts: 1 },
            _count: { products: 1 },
          }),
        },
        product: { create: createAtLimit },
      })),
    } as unknown as PrismaService);
    const merchant = { id: 'merchant-1', phone: '+22360000000', role: Role.MERCHANT };
    const input = { shopId: 'shop-1', name: 'Produit', slug: 'produit', variants: [] };

    await expect(limitedService.create(merchant, input)).rejects.toMatchObject({
      response: { code: 'PRODUCT_LIMIT_REACHED' },
    });
    expect(createAtLimit).not.toHaveBeenCalled();

    const createBelowLimit = jest.fn().mockResolvedValue({ id: 'product-1' });
    const availableService = new ProductsService({
      shop: {
        findUnique: jest.fn()
          .mockResolvedValueOnce({ userId: 'merchant-1', members: [] })
          .mockResolvedValueOnce({ id: 'shop-1', isVerified: true }),
      },
      product: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: createBelowLimit,
      },
      $transaction: jest.fn((callback) => callback({
        shop: {
          findUnique: jest.fn().mockResolvedValue({
            isVerified: true,
            subscription: { maxProducts: 2 },
            _count: { products: 1 },
          }),
        },
        product: { create: createBelowLimit },
      })),
    } as unknown as PrismaService);

    await availableService.create(merchant, input);
    expect(createBelowLimit).toHaveBeenCalled();
  });

  it('enforces maxAgents for active members', async () => {
    const tx = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'agent-1',
          phone: '+22360000002',
          role: Role.CLIENT,
        }),
      },
      shop: {
        findUnique: jest.fn().mockResolvedValue({
          userId: 'owner-1',
          subscription: { maxAgents: 1 },
        }),
      },
      shopMember: {
        findUnique: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(1),
        upsert: jest.fn(),
      },
    };
    const prisma = {
      shop: { findUnique: jest.fn().mockResolvedValue({ userId: 'owner-1' }) },
      $transaction: jest.fn((callback) => callback(tx)),
    };
    const service = new ShopsService(
      prisma as unknown as PrismaService,
      {} as import('../src/notifications/notification-delivery.service').NotificationDeliveryService,
    );

    await expect(service.addMember(
      { id: 'owner-1', phone: '+22360000000', role: Role.MERCHANT },
      'shop-1',
      { userId: 'agent-1', role: ShopMemberRole.MANAGER, customPermissions: [] },
    )).rejects.toMatchObject({ response: { code: 'AGENT_LIMIT_REACHED' } });
    expect(tx.shopMember.upsert).not.toHaveBeenCalled();

    tx.shopMember.count.mockResolvedValue(0);
    tx.shopMember.upsert.mockResolvedValue({ id: 'member-1' });
    await expect(service.addMember(
      { id: 'owner-1', phone: '+22360000000', role: Role.MERCHANT },
      'shop-1',
      { userId: 'agent-1', role: ShopMemberRole.MANAGER, customPermissions: [] },
    )).resolves.toEqual({ id: 'member-1' });
  });

  it('enforces maxAgents when reactivating a member', async () => {
    const tx = {
      shopMember: {
        findFirst: jest.fn().mockResolvedValue({ id: 'member-1', isActive: false }),
        count: jest.fn().mockResolvedValue(1),
        update: jest.fn(),
      },
      shop: {
        findUnique: jest.fn().mockResolvedValue({
          subscription: { maxAgents: 1 },
        }),
      },
    };
    const prisma = {
      shop: { findUnique: jest.fn().mockResolvedValue({ userId: 'owner-1' }) },
      $transaction: jest.fn((callback) => callback(tx)),
    };
    const service = new ShopsService(
      prisma as unknown as PrismaService,
      {} as import('../src/notifications/notification-delivery.service').NotificationDeliveryService,
    );

    await expect(service.updateMember(
      { id: 'owner-1', phone: '+22360000000', role: Role.MERCHANT },
      'shop-1',
      'member-1',
      { isActive: true },
    )).rejects.toMatchObject({ response: { code: 'AGENT_LIMIT_REACHED' } });
    expect(tx.shopMember.update).not.toHaveBeenCalled();
  });

  it('returns the notification consent in merchant dossier login', async () => {
    const passwordHash = await bcrypt.hash('mot-de-passe', 4);
    const prisma = {
      user: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'merchant-1',
          role: Role.MERCHANT,
          passwordHash,
          status: UserStatus.PENDING,
        }),
      },
      shop: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'shop-1',
          name: 'Boutique',
          isVerified: false,
          isPublished: false,
          externalNotificationsConsent: true,
        }),
      },
    };
    const service = new AuthService(
      { sign: jest.fn().mockReturnValue('token') } as unknown as JwtService,
      prisma as unknown as PrismaService,
      {} as GoogleIdentityService,
    );

    await expect(service.loginMerchantDossier({
      phone: '+22360000000',
      password: 'mot-de-passe',
    })).resolves.toMatchObject({
      externalNotificationsConsent: true,
    });
    expect(prisma.shop.findFirst.mock.calls[0][0].select)
      .toHaveProperty('externalNotificationsConsent', true);
  });

  it('lets only the shop owner update notification consent and records its timestamp', async () => {
    const prisma = {
      shop: {
        findUnique: jest.fn().mockResolvedValue({ userId: 'owner-1' }),
        update: jest.fn().mockResolvedValue({
          id: 'shop-1',
          externalNotificationsConsent: true,
          externalNotificationsConsentAt: new Date(),
        }),
      },
    };
    const service = new ShopsService(
      prisma as unknown as PrismaService,
      {} as import('../src/notifications/notification-delivery.service').NotificationDeliveryService,
    );

    await service.updateNotificationConsent(
      { id: 'owner-1', phone: '+22360000000', role: Role.MERCHANT },
      'shop-1',
      true,
    );
    expect(prisma.shop.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        externalNotificationsConsent: true,
        externalNotificationsConsentAt: expect.any(Date),
      }),
    }));

    await service.updateNotificationConsent(
      { id: 'owner-1', phone: '+22360000000', role: Role.MERCHANT },
      'shop-1',
      false,
    );
    expect(prisma.shop.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: {
        externalNotificationsConsent: false,
        externalNotificationsConsentAt: null,
      },
    }));

    await expect(service.updateNotificationConsent(
      { id: 'member-1', phone: '+22360000001', role: Role.MERCHANT },
      'shop-1',
      false,
    )).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.shop.update).toHaveBeenCalledTimes(2);
  });

  it('allows publishing for a verified shop and still enforces product permissions', async () => {
    const merchantShop = {
      findUnique: jest.fn()
        .mockResolvedValueOnce({ userId: 'merchant-1', members: [] })
        .mockResolvedValueOnce({ id: 'shop-1', isVerified: true }),
    };
    const productCreate = jest.fn().mockResolvedValue({ id: 'product-1' });
    const createService = new ProductsService({
      shop: merchantShop,
      product: { findFirst: jest.fn().mockResolvedValue(null), create: productCreate },
      $transaction: jest.fn((callback) => callback({
        shop: {
          findUnique: jest.fn().mockResolvedValue({ isVerified: true }),
        },
        product: { create: productCreate },
      })),
    } as unknown as PrismaService);
    await createService.create(
      { id: 'merchant-1', phone: '+22360000000', role: Role.MERCHANT },
      { shopId: 'shop-1', name: 'Produit', slug: 'produit', variants: [], isPublished: true },
    );
    expect(productCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ isPublished: true }),
    }));

    const forbiddenProductUpdate = jest.fn();
    const updateService = new ProductsService({
      product: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'product-1',
          shopId: 'shop-1',
          shop: { isVerified: true },
        }),
        update: forbiddenProductUpdate,
      },
      shop: {
        findUnique: jest.fn().mockResolvedValue({ userId: 'owner-1', members: [] }),
      },
    } as unknown as PrismaService);
    await expect(updateService.update(
      { id: 'client-1', phone: '+22360000001', role: Role.CLIENT },
      'product-1',
      { isPublished: true },
    )).rejects.toMatchObject({ status: 403 });
    expect(forbiddenProductUpdate).not.toHaveBeenCalled();
  });

  it('blocks publishing an existing product for an unverified shop but allows unpublishing', async () => {
    const shop = {
      findUnique: jest.fn().mockResolvedValue({ userId: 'merchant-1', members: [] }),
    };
    const productUpdate = jest.fn().mockResolvedValue({ id: 'product-1' });
    const product = {
      findUnique: jest.fn().mockResolvedValue({
        id: 'product-1',
        shopId: 'shop-1',
        shop: { isVerified: false },
      }),
      update: productUpdate,
    };
    const service = new ProductsService({ shop, product } as unknown as PrismaService);
    const merchant = { id: 'merchant-1', phone: '+22360000000', role: Role.MERCHANT };

    await expect(service.update(merchant, 'product-1', { isPublished: true }))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(productUpdate).not.toHaveBeenCalled();

    await service.update(merchant, 'product-1', { isPublished: false });
    expect(productUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ isPublished: false }),
    }));
  });

  it('physically deletes a product when it has no order history', async () => {
    const filename = '123e4567-e89b-42d3-a456-426614174000.jpg';
    const unlinkSpy = jest.spyOn(fsPromises, 'unlink').mockResolvedValue(undefined);
    const tx = {
      product: {
        findUnique: jest.fn().mockResolvedValue({
          isPublished: false,
          images: [{ url: `http://localhost:3000/uploads/${filename}` }],
          _count: { orderItems: 0 },
        }),
        delete: jest.fn(),
      },
    };
    const prisma = {
      product: { findUnique: jest.fn().mockResolvedValue({ id: 'product-1', shopId: 'shop-1' }) },
      shop: { findUnique: jest.fn().mockResolvedValue({ userId: 'merchant-1', members: [] }) },
      productImage: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((callback) => callback(tx)),
    };
    const service = new ProductsService(prisma as unknown as PrismaService);

    try {
      await expect(service.remove(
        { id: 'merchant-1', phone: '+22360000000', role: Role.MERCHANT },
        'product-1',
      )).resolves.toEqual({ ok: true });
      expect(tx.product.delete).toHaveBeenCalledWith({ where: { id: 'product-1' } });
      expect(unlinkSpy).toHaveBeenCalledWith(expect.stringContaining(filename));
    } finally {
      unlinkSpy.mockRestore();
    }
  });

  it('archives a product with order history and keeps its historical order consultable', async () => {
    const tx = {
      product: {
        findUnique: jest.fn().mockResolvedValue({
          isPublished: true,
          images: [],
          _count: { orderItems: 1 },
        }),
        update: jest.fn(),
        delete: jest.fn(),
      },
    };
    const prisma = {
      product: { findUnique: jest.fn().mockResolvedValue({ id: 'product-1', shopId: 'shop-1' }) },
      shop: { findUnique: jest.fn().mockResolvedValue({ userId: 'merchant-1', members: [] }) },
      $transaction: jest.fn((callback) => callback(tx)),
    };
    const service = new ProductsService(prisma as unknown as PrismaService);

    await expect(service.remove(
      { id: 'merchant-1', phone: '+22360000000', role: Role.MERCHANT },
      'product-1',
    )).resolves.toEqual({ ok: true, archived: true });
    expect(tx.product.update).toHaveBeenCalledWith({
      where: { id: 'product-1' },
      data: { isPublished: false },
    });
    expect(tx.product.delete).not.toHaveBeenCalled();

    const historicalOrder = {
      id: 'order-1',
      customerId: 'customer-1',
      shopId: 'shop-1',
      items: [{
        quantity: 2,
        unitPrice: 900,
        totalPrice: 1800,
        product: { name: 'Produit archivé' },
        variant: { size: 'M', color: 'Bleu', sku: 'SKU-1' },
      }],
    };
    const orderService = new OrdersService({
      order: { findUnique: jest.fn().mockResolvedValue(historicalOrder) },
    } as unknown as PrismaService);

    await expect(orderService.findOne(
      { id: 'customer-1', phone: '+22360000001', role: Role.CLIENT },
      'order-1',
    )).resolves.toEqual(historicalOrder);

    const publicProductFindMany = jest.fn().mockResolvedValue([]);
    const catalogService = new ProductsService({
      product: { findMany: publicProductFindMany, count: jest.fn().mockResolvedValue(0) },
    } as unknown as PrismaService);
    await catalogService.list({});
    expect(publicProductFindMany.mock.calls[0][0].where.isPublished).toBe(true);
  });

  it('physically deletes an unreferenced variant', async () => {
    const tx = {
      product: {
        findUnique: jest.fn().mockResolvedValue({
          isPublished: true,
          _count: { variants: 2 },
        }),
      },
      productVariant: {
        findUnique: jest.fn().mockResolvedValue({ _count: { orderItems: 0 } }),
        delete: jest.fn(),
      },
    };
    const prisma = {
      product: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'product-1',
          shopId: 'shop-1',
          isPublished: true,
          variants: [{ id: 'variant-1' }, { id: 'variant-2' }],
        }),
      },
      shop: { findUnique: jest.fn().mockResolvedValue({ userId: 'merchant-1', members: [] }) },
      $transaction: jest.fn((callback) => callback(tx)),
    };
    const service = new ProductsService(prisma as unknown as PrismaService);

    await expect(service.deleteVariant(
      { id: 'merchant-1', phone: '+22360000000', role: Role.MERCHANT },
      'product-1',
      'variant-1',
    )).resolves.toEqual({ ok: true });
    expect(tx.productVariant.delete).toHaveBeenCalledWith({ where: { id: 'variant-1' } });
  });

  it('archives a historically referenced variant without changing its stock or historical prices', async () => {
    const tx = {
      product: {
        findUnique: jest.fn().mockResolvedValue({
          isPublished: true,
          _count: { variants: 1 },
        }),
        update: jest.fn(),
      },
      productVariant: {
        findUnique: jest.fn().mockResolvedValue({ _count: { orderItems: 1 } }),
        delete: jest.fn(),
        update: jest.fn(),
      },
    };
    const prisma = {
      product: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'product-1',
          shopId: 'shop-1',
          isPublished: true,
          variants: [{
            id: 'variant-1',
            stockQty: 7,
            price: new Prisma.Decimal(900),
          }],
        }),
      },
      shop: { findUnique: jest.fn().mockResolvedValue({ userId: 'merchant-1', members: [] }) },
      $transaction: jest.fn((callback) => callback(tx)),
    };
    const service = new ProductsService(prisma as unknown as PrismaService);

    await expect(service.deleteVariant(
      { id: 'merchant-1', phone: '+22360000000', role: Role.MERCHANT },
      'product-1',
      'variant-1',
    )).resolves.toEqual({ ok: true, archived: true });
    expect(tx.product.update).toHaveBeenCalledWith({
      where: { id: 'product-1' },
      data: { isPublished: false },
    });
    expect(tx.productVariant.delete).not.toHaveBeenCalled();
    expect(tx.productVariant.update).not.toHaveBeenCalled();
  });

  it('deletes an uploaded product image only when no product still references it', async () => {
    const filename = '123e4567-e89b-42d3-a456-426614174000.jpg';
    const imageUrl = `http://localhost:3000/uploads/${filename}`;
    const unlinkSpy = jest.spyOn(fsPromises, 'unlink').mockResolvedValue(undefined);
    const findReferences = jest.fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'shared-image' });
    const prisma = {
      product: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'product-1',
          shopId: 'shop-1',
          images: [{ id: 'image-1', url: imageUrl }],
        }),
      },
      shop: { findUnique: jest.fn().mockResolvedValue({ userId: 'merchant-1', members: [] }) },
      productImage: { findFirst: findReferences },
      $transaction: jest.fn((callback) => callback({
        productImage: {
          delete: jest.fn(),
          findMany: jest.fn().mockResolvedValue([]),
          update: jest.fn(),
        },
      })),
    };
    const service = new ProductsService(prisma as unknown as PrismaService);

    try {
      await service.deleteImage(
        { id: 'merchant-1', phone: '+22360000000', role: Role.MERCHANT },
        'product-1',
        'image-1',
      );
      expect(unlinkSpy).toHaveBeenCalledWith(expect.stringContaining(filename));

      unlinkSpy.mockClear();
      await service.deleteImage(
        { id: 'merchant-1', phone: '+22360000000', role: Role.MERCHANT },
        'product-1',
        'image-1',
      );
      expect(unlinkSpy).not.toHaveBeenCalled();
    } finally {
      unlinkSpy.mockRestore();
    }
  });

  it('does not remove an image file when the database transaction fails to commit', async () => {
    const imageUrl = 'http://localhost:3000/uploads/123e4567-e89b-42d3-a456-426614174000.jpg';
    const unlinkSpy = jest.spyOn(fsPromises, 'unlink').mockResolvedValue(undefined);
    const transactionError = new Error('Commit failed');
    const prisma = {
      product: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'product-1',
          shopId: 'shop-1',
          images: [{ id: 'image-1', url: imageUrl }],
        }),
      },
      shop: { findUnique: jest.fn().mockResolvedValue({ userId: 'merchant-1', members: [] }) },
      productImage: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(async (callback) => {
        await callback({
          productImage: {
            delete: jest.fn(),
            findMany: jest.fn().mockResolvedValue([]),
            update: jest.fn(),
          },
        });
        throw transactionError;
      }),
    };
    const service = new ProductsService(prisma as unknown as PrismaService);

    try {
      await expect(service.deleteImage(
        { id: 'merchant-1', phone: '+22360000000', role: Role.MERCHANT },
        'product-1',
        'image-1',
      )).rejects.toBe(transactionError);
      expect(prisma.productImage.findFirst).not.toHaveBeenCalled();
      expect(unlinkSpy).not.toHaveBeenCalled();
    } finally {
      unlinkSpy.mockRestore();
    }
  });

  it('does not remove external or nonconforming image files', async () => {
    const unlinkSpy = jest.spyOn(fsPromises, 'unlink').mockResolvedValue(undefined);
    const imageUrls = [
      'https://cdn.example.com/images/external-image.jpg',
      'http://localhost:3000/uploads/avatar.png',
    ];
    let imageIndex = 0;
    const prisma = {
      product: {
        findUnique: jest.fn(() => Promise.resolve({
          id: 'product-1',
          shopId: 'shop-1',
          images: [{ id: imageIndex === 0 ? 'image-1' : 'image-2', url: imageUrls[imageIndex++] }],
        })),
      },
      shop: { findUnique: jest.fn().mockResolvedValue({ userId: 'merchant-1', members: [] }) },
      productImage: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((callback) => callback({
        productImage: {
          delete: jest.fn(),
          findMany: jest.fn().mockResolvedValue([]),
          update: jest.fn(),
        },
      })),
    };
    const service = new ProductsService(prisma as unknown as PrismaService);

    try {
      for (const imageId of ['image-1', 'image-2']) {
        await service.deleteImage(
          { id: 'merchant-1', phone: '+22360000000', role: Role.MERCHANT },
          'product-1',
          imageId,
        );
      }
      expect(prisma.productImage.findFirst).not.toHaveBeenCalled();
      expect(unlinkSpy).not.toHaveBeenCalled();
    } finally {
      unlinkSpy.mockRestore();
    }
  });

  it('surfaces local image deletion failures without silently completing', async () => {
    const imageUrl = 'http://localhost:3000/uploads/123e4567-e89b-42d3-a456-426614174000.webp';
    const unlinkSpy = jest.spyOn(fsPromises, 'unlink').mockRejectedValue(
      Object.assign(new Error('Permission denied'), { code: 'EACCES' }),
    );
    const imageDelete = jest.fn();
    const prisma = {
      product: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'product-1',
          shopId: 'shop-1',
          images: [{ id: 'image-1', url: imageUrl }],
        }),
      },
      shop: { findUnique: jest.fn().mockResolvedValue({ userId: 'merchant-1', members: [] }) },
      productImage: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((callback) => callback({
        productImage: {
          delete: imageDelete,
          findMany: jest.fn().mockResolvedValue([]),
          update: jest.fn(),
        },
      })),
    };
    const service = new ProductsService(prisma as unknown as PrismaService);

    try {
      await expect(service.deleteImage(
        { id: 'merchant-1', phone: '+22360000000', role: Role.MERCHANT },
        'product-1',
        'image-1',
      )).rejects.toThrow('L’image a été supprimée en base, mais son fichier local n’a pas pu être supprimé.');
      expect(imageDelete).toHaveBeenCalledWith({ where: { id: 'image-1' } });
    } finally {
      unlinkSpy.mockRestore();
    }
  });

  it('filters public products by search, stock and price without exposing private shops', async () => {
    const prisma = {
      product: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
    };
    const service = new CatalogService(prisma as unknown as PrismaService);
    await service.publicProducts({
      q: 'wax',
      shopId: 'shop-1',
      minPrice: 5000,
      maxPrice: 15000,
      inStockOnly: true,
      page: 1,
      pageSize: 20,
    });
    const query = prisma.product.findMany.mock.calls[0][0];
    expect(query.where).toEqual(expect.objectContaining({
      isPublished: true,
      shopId: 'shop-1',
      shop: publicShopWhere(),
      variants: {
        some: {
          stockQty: { gt: 0 },
          price: { gte: 5000, lte: 15000 },
        },
      },
    }));
    expect(query.where.OR).toEqual(expect.arrayContaining([
      { name: { contains: 'wax', mode: 'insensitive' } },
      { shop: { is: { name: { contains: 'wax', mode: 'insensitive' } } } },
    ]));
  });

  it('lets authorized merchants configure tiers without changing them on stock-only edits', async () => {
    const variant = {
      id: 'variant-1', sku: null, size: null, color: null, price: new Prisma.Decimal(2000),
      stockQty: 20, pricingMode: BulkPricingMode.FLAT, priceTiers: [{ minQuantity: 10, price: 1800 }],
    };
    const prisma = {
      product: { findUnique: jest.fn().mockResolvedValue({ shopId: 'shop-1', variants: [variant] }) },
      shop: { findUnique: jest.fn().mockResolvedValue({ userId: 'merchant-1', members: [] }) },
      productVariant: { update: jest.fn().mockResolvedValue({}) },
    };
    const service = new ProductsService(prisma as unknown as PrismaService);
    const merchant = { id: 'merchant-1', phone: '+22360000000', role: Role.MERCHANT };
    await service.updateVariant(merchant, 'product-1', 'variant-1', { stockQty: 8 });
    expect(prisma.productVariant.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ stockQty: 8, priceTiers: variant.priceTiers }),
    }));
    await service.updateVariant(merchant, 'product-1', 'variant-1', {
      pricingMode: BulkPricingMode.PROGRESSIVE,
      priceTiers: [{ minQuantity: 5, price: 1900 }],
    });
    expect(prisma.productVariant.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ pricingMode: BulkPricingMode.PROGRESSIVE, priceTiers: [{ minQuantity: 5, price: 1900 }] }),
    }));
    await expect(service.updateVariant(
      { id: 'other', phone: '+22360000001', role: Role.CLIENT }, 'product-1', 'variant-1',
      { priceTiers: [] },
    )).rejects.toMatchObject({ status: 403 });
  });

  it('filters customer order history before pagination, including for merchants', async () => {
    const prisma = {
      order: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
    };
    const service = new OrdersService(prisma as unknown as PrismaService);
    await service.list({ id: 'merchant-1', phone: '+22360000000', role: Role.MERCHANT }, {
      page: 2, limit: 20, customerOnly: true,
    });
    expect(prisma.order.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { customerId: 'merchant-1' },
      skip: 20,
      take: 20,
    }));
    expect(prisma.order.count).toHaveBeenCalledWith({ where: { customerId: 'merchant-1' } });
  });

  it('keeps a published and verified shop available', () => {
  expect(
    isShopPublic({
      isPublished: true,
      isVerified: true,
    }),
  ).toBe(true);
});

  it('requires verification before a shop becomes publicly available', () => {
    expect(
      isShopPublic({
        isPublished: true,
        isVerified: false,
      }),
    ).toBe(false);
  });

  it('keeps an expired trial shop available when it is published and verified', () => {
  expect(
    isShopPublic({
      isPublished: true,
      isVerified: true,
    }),
  ).toBe(true);
});

  it('requires a password in the login contract', () => {
    expect(loginSchema.safeParse({ phone: '+22360000005' }).success).toBe(false);
    expect(
      loginSchema.safeParse({
        phone: '+22360000005',
        password: 'SuguBa@2026',
      }).success,
    ).toBe(true);
  });

  it('rejects inactive accounts even when the password is correct', async () => {
    const password = 'SuguBa@2026';
    const prisma = {
      user: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'user-1',
          phone: '+22360000005',
          name: 'Inactive User',
          username: null,
          role: Role.CLIENT,
          status: UserStatus.SUSPENDED,
          passwordHash: await bcrypt.hash(password, 4),
        }),
      },
    };
    const service = new AuthService(
      new JwtService(),
      prisma as unknown as PrismaService,
      new GoogleIdentityService(new ConfigService()),
    );

    await expect(
      service.login({ phone: '+22360000005', password }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('aggregates duplicate variants before reserving stock', async () => {
    const tx = {
      order: {
        create: jest.fn().mockResolvedValue({
          id: 'order-1',
          totalAmount: new Prisma.Decimal(2000),
        }),
      },
      productVariant: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      orderItem: {
        create: jest.fn().mockResolvedValue({}),
      },
    };
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'customer-1',
          status: UserStatus.ACTIVE,
        }),
        findMany: jest.fn().mockResolvedValue([{ id: 'admin-1' }]),
      },
      notification: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
      shop: {
          findUnique: jest.fn().mockResolvedValue({
          id: 'shop-1',
          isPublished: true,
          isVerified: true,
        }),
      },
      productVariant: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'variant-1',
            productId: 'product-1',
            price: new Prisma.Decimal(1000),
            pricingMode: BulkPricingMode.FLAT,
            priceTiers: [],
            stockQty: 10,
            product: {
              id: 'product-1',
              shopId: 'shop-1',
              name: 'Produit',
              minOrderQty: 2,
              isPublished: true,
            },
          },
        ]),
      },
      $transaction: jest.fn((callback) => callback(tx)),
    };
    const service = new OrdersService(prisma as unknown as PrismaService);

    await service.create('customer-1', {
      shopId: 'shop-1',
      paymentMethod: PaymentMethod.MOBILE_MONEY,
      items: [
        { variantId: 'variant-1', quantity: 1 },
        { variantId: 'variant-1', quantity: 1 },
      ],
    });

    expect(tx.productVariant.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.productVariant.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'variant-1',
          stockQty: { gte: 2 },
          price: new Prisma.Decimal(1000),
          pricingMode: BulkPricingMode.FLAT,
          priceTiers: { equals: [] },
        },
        data: { stockQty: { decrement: 2 } },
      }),
    );
    expect(tx.orderItem.create).toHaveBeenCalledTimes(1);
    expect(prisma.user.findMany).toHaveBeenCalledWith({
      where: { role: 'ADMIN', status: 'ACTIVE' },
      select: { id: true },
    });
    expect(prisma.notification.createMany).toHaveBeenCalledWith({
      data: [{
        userId: 'admin-1',
        type: 'NEW_ORDER',
        title: 'Nouvelle commande',
        message: 'Une nouvelle commande vient d’être créée (order-1).',
        link: '/orders',
      }],
    });
  });

  it('rejects a stale price and reserves stock only at the accepted price', async () => {
    const tx = {
      order: { create: jest.fn().mockResolvedValue({ id: 'order-1', totalAmount: new Prisma.Decimal(1000) }) },
      productVariant: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      orderItem: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
  user: {
    findUnique: jest.fn().mockResolvedValue({
      id: 'customer-1',
      status: UserStatus.ACTIVE,
    }),
    findMany: jest.fn().mockResolvedValue([]),
  },
  shop: {
    findUnique: jest.fn().mockResolvedValue({
      id: 'shop-1',
      isPublished: true,
      isVerified: true,
    }),
  },
      productVariant: { findMany: jest.fn().mockResolvedValue([{
        id: 'variant-1', productId: 'product-1', price: new Prisma.Decimal(1000), stockQty: 10,
        pricingMode: BulkPricingMode.FLAT, priceTiers: [],
        product: { id: 'product-1', shopId: 'shop-1', name: 'Produit', minOrderQty: 1, isPublished: true },
      }]) },
      $transaction: jest.fn((callback) => callback(tx)),
    };
    const service = new OrdersService(prisma as unknown as PrismaService);
    const order = {
      shopId: 'shop-1',
      paymentMethod: PaymentMethod.MOBILE_MONEY,
      items: [{ variantId: 'variant-1', quantity: 1, expectedUnitPrice: 900 }],
    };

    await expect(service.create('customer-1', order)).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.$transaction).not.toHaveBeenCalled();

    order.items[0].expectedUnitPrice = 1000;
    await service.create('customer-1', order);
    expect(tx.productVariant.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'variant-1', stockQty: { gte: 1 }, price: new Prisma.Decimal(1000), pricingMode: BulkPricingMode.FLAT, priceTiers: { equals: [] } },
    }));

    tx.productVariant.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(service.create('customer-1', order)).rejects.toBeInstanceOf(ConflictException);
  });

  it('records progressive price segments while reserving stock once', async () => {
    const tx = {
      order: { create: jest.fn().mockResolvedValue({ id: 'order-1', totalAmount: new Prisma.Decimal(19800) }) },
      productVariant: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      orderItem: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
  user: {
    findUnique: jest.fn().mockResolvedValue({
      id: 'customer-1',
      status: UserStatus.ACTIVE,
    }),
    findMany: jest.fn().mockResolvedValue([]),
  },
  shop: {
    findUnique: jest.fn().mockResolvedValue({
      id: 'shop-1',
      isPublished: true,
      isVerified: true,
    }),
  },
  productVariant: {
    findMany: jest.fn().mockResolvedValue([{
      id: 'variant-1',
      productId: 'product-1',
      price: new Prisma.Decimal(2000),
      stockQty: 20,
      pricingMode: BulkPricingMode.PROGRESSIVE,
      priceTiers: [{ minQuantity: 10, price: 1800 }],
      product: {
        id: 'product-1',
        shopId: 'shop-1',
        name: 'Produit',
        minOrderQty: 1,
        isPublished: true,
      },
    }]),
  },
  $transaction: jest.fn((callback) => callback(tx)),
};
    const service = new OrdersService(prisma as unknown as PrismaService);
    const order = {
  shopId: 'shop-1',
  paymentMethod: PaymentMethod.MOBILE_MONEY,
  items: [{ variantId: 'variant-1', quantity: 10, expectedTotalPrice: 19800 }],
};
    await service.create('customer-1', order);
    expect(tx.productVariant.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.orderItem.create.mock.calls.map(([arg]) => ({
      quantity: arg.data.quantity,
      unitPrice: arg.data.unitPrice.toNumber(),
      totalPrice: arg.data.totalPrice.toNumber(),
    }))).toEqual([
      { quantity: 9, unitPrice: 2000, totalPrice: 18000 },
      { quantity: 1, unitPrice: 1800, totalPrice: 1800 },
    ]);
    order.items[0].expectedTotalPrice = 18000;
    await expect(service.create('customer-1', order)).rejects.toBeInstanceOf(ConflictException);
  });

  it('does not restore stock after a concurrent cancellation', async () => {
  const tx = {
    order: {
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      findUnique: jest.fn(),
    },
    orderItem: {
      findMany: jest.fn(),
    },
    productVariant: {
      update: jest.fn(),
    },
  };

  const prisma = {
    order: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'order-1',
        customerId: 'customer-1',
        shopId: 'shop-1',
        status: OrderStatus.PENDING,
        paidAt: null,
        items: [{ id: 'item-1' }],
      }),
    },
    paymentTransaction: {
      findFirst: jest.fn().mockResolvedValue(null),
    },
    $transaction: jest.fn((callback) => callback(tx)),
  };

  const service = new OrdersService(
    prisma as unknown as PrismaService,
  );

  await expect(
    service.updateStatus(
      {
        id: 'customer-1',
        phone: '+22360000005',
        role: Role.CLIENT,
      },
      'order-1',
      OrderStatus.CANCELLED,
      'Client cancellation request',
    ),
  ).rejects.toBeInstanceOf(ConflictException);

  expect(tx.order.updateMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { id: 'order-1', status: OrderStatus.PENDING, paidAt: null },
  }));
  expect(tx.orderItem.findMany).not.toHaveBeenCalled();
  expect(tx.productVariant.update).not.toHaveBeenCalled();
});

  it('rejects assigning an unavailable driver before changing the order', async () => {
    const prisma = {
      order: { findUnique: jest.fn().mockResolvedValue({
        id: 'order-1', shopId: 'shop-1', status: OrderStatus.CONFIRMED, driverId: null,
      }) },
      user: { findUnique: jest.fn().mockResolvedValue({
        id: 'driver-1', role: Role.DRIVER, status: UserStatus.ACTIVE, driverAvailable: false,
      }) },
      $transaction: jest.fn(),
    };
    const service = new OrdersService(prisma as unknown as PrismaService);
    await expect(service.assignDriver({
      id: 'admin-1', phone: '+22360000000', role: Role.ADMIN,
      permissions: ['orders.assign_driver'],
    }, 'order-1', 'driver-1')).rejects.toThrow('actif et être disponible');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('records driver assignment in the same transaction as the order update', async () => {
    const tx = {
      order: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue({ id: 'order-1', driverId: 'driver-1' }),
      },
      orderAudit: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      order: { findUnique: jest.fn().mockResolvedValue({
        id: 'order-1', shopId: 'shop-1', status: OrderStatus.CONFIRMED, driverId: null,
      }) },
      user: { findUnique: jest.fn().mockResolvedValue({
        id: 'driver-1', role: Role.DRIVER, status: UserStatus.ACTIVE, driverAvailable: true,
      }) },
      $transaction: jest.fn((callback) => callback(tx)),
    };
    const service = new OrdersService(prisma as unknown as PrismaService);
    await service.assignDriver({
      id: 'admin-1', phone: '+22360000000', role: Role.ADMIN,
      permissions: ['orders.assign_driver'],
    }, 'order-1', 'driver-1');

    expect(tx.order.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'order-1', status: OrderStatus.CONFIRMED, driverId: null },
      data: expect.objectContaining({ driverId: 'driver-1', deliveryOtpHash: null }),
    }));
    expect(tx.orderAudit.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        orderId: 'order-1', actorId: 'admin-1', action: 'DRIVER_ASSIGNED',
        previousDriverId: null, newDriverId: 'driver-1',
      }),
    }));
    expect(tx.order.findUnique).toHaveBeenCalled();
  });


  it('rejects a stale concurrent driver assignment without writing an audit event', async () => {
    const tx = {
      order: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        findUnique: jest.fn(),
      },
      orderAudit: { create: jest.fn() },
    };
    const prisma = {
      order: { findUnique: jest.fn().mockResolvedValue({
        id: 'order-1', shopId: 'shop-1', status: OrderStatus.CONFIRMED,
        driverId: null, paymentMethod: 'MOBILE_MONEY',
      }) },
      user: { findUnique: jest.fn().mockResolvedValue({
        id: 'driver-1', role: Role.DRIVER, status: UserStatus.ACTIVE, driverAvailable: true,
      }) },
      $transaction: jest.fn((callback) => callback(tx)),
    };
    const service = new OrdersService(prisma as unknown as PrismaService);

    await expect(service.assignDriver({
      id: 'admin-1', phone: '+22360000000', role: Role.ADMIN,
      permissions: ['orders.assign_driver'],
    }, 'order-1', 'driver-1')).rejects.toBeInstanceOf(ConflictException);

    expect(tx.order.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'order-1', status: OrderStatus.CONFIRMED, driverId: null },
    }));
    expect(tx.orderAudit.create).not.toHaveBeenCalled();
    expect(tx.order.findUnique).not.toHaveBeenCalled();
  });

});
