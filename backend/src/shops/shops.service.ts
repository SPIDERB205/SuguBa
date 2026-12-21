import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { Prisma, Role, SellerType, UserStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateShopDto } from './dto/create-shop.dto';
import { UpdateShopDto } from './dto/update-shop.dto';
import { RequestUser } from '../common/types/request-user.type';
import { PERMISSIONS, assertShopPermission, hasPermission } from '../lib/permissions';
import { CreateShopMemberDto, UpdateShopMemberDto } from './dto/shop-member.dto';
import { publicShopSelect, publicShopWhere } from '../common/shop-availability';
import { publicProductVariantSelect } from '../common/product-variant.select';
import { NotificationDeliveryService } from '../notifications/notification-delivery.service';

const publicShopWithProductsSelect = {
  ...publicShopSelect,
  products: {
    where: { isPublished: true },
    select: {
      id: true,
      shopId: true,
      categoryId: true,
      name: true,
      slug: true,
      description: true,
      minOrderQty: true,
      isPublished: true,
      createdAt: true,
      updatedAt: true,
      shopCategoryId: true,
      shopCategory: { select: { id: true, name: true } },
      variants: { select: publicProductVariantSelect },
    },
  },
} satisfies Prisma.ShopSelect;

const internalShopWithProductsSelect = {
  id: true,
  userId: true,
  name: true,
  slug: true,
  description: true,
  logoUrl: true,
  isPublished: true,
  publishedAt: true,
  publishedById: true,
  createdAt: true,
  updatedAt: true,
  addressLandmark: true,
  bannerUrl: true,
  commune: true,
  email: true,
  isVerified: true,
  verifiedAt: true,
  verifiedById: true,
  verificationReason: true,
  latitude: true,
  longitude: true,
  neighborhood: true,
  openingHours: true,
  region: true,
  returnPolicy: true,
  sellerType: true,
  shopPhone: true,
  whatsappPhone: true,
  externalNotificationsConsent: true,
  externalNotificationsConsentAt: true,
  lowStockThreshold: true,
  subscription: true,
  products: {
    select: {
      id: true,
      shopId: true,
      categoryId: true,
      name: true,
      slug: true,
      description: true,
      minOrderQty: true,
      isPublished: true,
      createdAt: true,
      updatedAt: true,
      shopCategoryId: true,
      shopCategory: { select: { id: true, name: true } },
      variants: true,
    },
  },
} satisfies Prisma.ShopSelect;

const ownerShopWithProductsSelect = {
  ...internalShopWithProductsSelect,
  payoutPhone: true,
  payoutProvider: true,
  merchantCode: true,
  merchantCodeProvider: true,
} satisfies Prisma.ShopSelect;

function canViewSensitiveShopData(user: RequestUser | undefined, shopOwnerId: string): boolean {
  if (user?.role === Role.ADMIN) {
    return hasPermission(user, PERMISSIONS.wallets.manage_payout);
  }
  return user?.role === Role.MERCHANT && user.id === shopOwnerId;
}

function normalizeBannerUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  const markdownLink = trimmed.match(/^\[(.*?)\]\((https?:\/\/.*?)\)$/i);
  return markdownLink ? markdownLink[2] : trimmed;
}

function normalizeBannerUrls(urls: string[] | undefined, fallback?: string | null): string[] {
  const values = urls ?? (fallback ? [fallback] : []);
  return values.map((url) => normalizeBannerUrl(url)).filter((url): url is string => Boolean(url));
}

@Injectable()
export class ShopsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationDelivery: NotificationDeliveryService,
  ) {}

  async list(
    query: {
      page?: number;
      limit?: number;
      q?: string;
      region?: string;
      neighborhood?: string;
      sellerType?: SellerType;
      isVerified?: boolean;
      onlyPublished?: boolean;
    },
    user?: RequestUser,
  ) {
    const page = Number(query.page ?? 1);
    const limit = Number(query.limit ?? 20);
    const search = query.q?.trim();
    const isAdmin = user?.role === Role.ADMIN;
    if (isAdmin && query.onlyPublished === false && !hasPermission(user, PERMISSIONS.shops.view_shop)) {
      throw new ForbiddenException('Permission manquante pour consulter les boutiques.');
    }

    const where: Prisma.ShopWhereInput = publicShopWhere();

    if (query.onlyPublished === false) {
      delete where.isPublished;
      delete where.isVerified;
      delete where.subscription;
      delete where.OR;
    }

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
        { region: { contains: search, mode: 'insensitive' } },
        { neighborhood: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (query.region) {
      where.region = { contains: query.region, mode: 'insensitive' };
    }

    if (query.neighborhood) {
      where.neighborhood = { contains: query.neighborhood, mode: 'insensitive' };
    }

    if (query.sellerType) {
      where.sellerType = query.sellerType;
    }

    if (typeof query.isVerified === 'boolean') {
      where.isVerified = query.isVerified;
    }

    if (!isAdmin && user?.id && query.onlyPublished === false) {
      where.AND = [
        {
          OR: [
            { userId: user.id },
            { members: { some: { userId: user.id, isActive: true } } },
          ],
        },
      ];
    }

    let ownerShopIds: Set<string> | undefined;
    if (query.onlyPublished === false && !isAdmin) {
      const candidates = user?.id
        ? await this.prisma.shop.findMany({ where, select: { id: true, userId: true } })
        : [];
      const permittedShopIds: string[] = [];
      ownerShopIds = new Set<string>();
      for (const shop of candidates) {
        try {
          await assertShopPermission(this.prisma, user, shop.id, PERMISSIONS.shops.view_shop);
          permittedShopIds.push(shop.id);
          if (user?.role === Role.MERCHANT && shop.userId === user.id) ownerShopIds.add(shop.id);
        } catch (error) {
          if (!(error instanceof ForbiddenException)) throw error;
        }
      }
      where.id = { in: permittedShopIds };
    }

    const internal = query.onlyPublished === false;
    const [items, total] = await Promise.all([
      this.prisma.shop.findMany({
        where,
        select: internal
          ? isAdmin && hasPermission(user, PERMISSIONS.wallets.manage_payout)
            ? ownerShopWithProductsSelect
            : internalShopWithProductsSelect
          : publicShopWithProductsSelect,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.shop.count({ where }),
    ]);

    if (internal && ownerShopIds?.size) {
      const ownerIdsOnPage = items
        .filter((shop) => ownerShopIds.has(shop.id))
        .map((shop) => shop.id);
      if (ownerIdsOnPage.length) {
        const ownerShops = await this.prisma.shop.findMany({
          where: { id: { in: ownerIdsOnPage } },
          select: ownerShopWithProductsSelect,
        });
        const ownerShopById = new Map(ownerShops.map((shop) => [shop.id, shop]));
        for (let index = 0; index < items.length; index += 1) {
          items[index] = ownerShopById.get(items[index].id) ?? items[index];
        }
      }
    }

    return {
      items,
      total,
      page,
      limit,
    };
  }

  async findByUserId(userId: string) {
    const shop = await this.prisma.shop.findFirst({
      where: { userId },
      select: ownerShopWithProductsSelect,
    });

    if (!shop) {
      throw new NotFoundException('Aucune boutique trouvée pour cet utilisateur.');
    }

    return shop;
  }

  async findById(user: RequestUser, id: string) {
    const publicShop = await this.prisma.shop.findFirst({
      where: { id, ...publicShopWhere() },
      select: { ...publicShopWithProductsSelect, userId: true },
    });

    if (publicShop) {
      const isOwnerOrAdmin = canViewSensitiveShopData(user, publicShop.userId);
      if (!isOwnerOrAdmin) {
        const { userId: _userId, ...publicDetails } = publicShop;
        return publicDetails;
      }
      await assertShopPermission(this.prisma, user, id, PERMISSIONS.shops.view_shop);
      return this.prisma.shop.findUniqueOrThrow({
        where: { id },
        select: ownerShopWithProductsSelect,
      });
    }

    const shop = await this.prisma.shop.findUnique({
      where: { id },
      select: { id: true, userId: true },
    });
    if (!shop) {
      throw new NotFoundException('Boutique introuvable.');
    }

    await assertShopPermission(this.prisma, user, id, PERMISSIONS.shops.view_shop);

    return this.prisma.shop.findUniqueOrThrow({
      where: { id },
      select: canViewSensitiveShopData(user, shop.userId)
        ? ownerShopWithProductsSelect
        : internalShopWithProductsSelect,
    });
  }

  async stockAlerts(user: RequestUser, shopId: string, page: number, limit: number) {
    await assertShopPermission(this.prisma, user, shopId, PERMISSIONS.products.view_product);
    const shop = await this.prisma.shop.findUnique({ where: { id: shopId }, select: { lowStockThreshold: true } });
    if (!shop) throw new NotFoundException('Boutique introuvable.');
    const where: Prisma.ProductVariantWhereInput = {
      product: { shopId },
      stockQty: { lte: shop.lowStockThreshold },
    };
    const [items, total] = await Promise.all([
      this.prisma.productVariant.findMany({
        where,
        select: { id: true, productId: true, size: true, color: true, sku: true, stockQty: true, product: { select: { name: true } } },
        orderBy: [{ stockQty: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.productVariant.count({ where }),
    ]);
    return { threshold: shop.lowStockThreshold, items, total, page, limit };
  }

  async managementProfile(user: RequestUser, shopId: string) {
    await assertShopPermission(this.prisma, user, shopId, PERMISSIONS.shops.change_shop);
    return this.prisma.shop.findUniqueOrThrow({
      where: { id: shopId },
      select: {
        id: true, name: true, description: true, region: true, neighborhood: true,
        shopPhone: true, whatsappPhone: true, openingHours: true, returnPolicy: true,
        bannerUrl: true, bannerUrls: true, weeklyHours: true,
        deliveryFee: true, lowStockThreshold: true,
      },
    });
  }

  async updateNotificationConsent(user: RequestUser, shopId: string, enabled: boolean) {
    return this.updateNotificationPreferences(user, shopId, enabled);
  }

  async updateNotificationPreferences(user: RequestUser, shopId: string, enabled: boolean) {
    if (typeof enabled !== 'boolean') {
      throw new BadRequestException('La valeur du consentement doit être un booléen.');
    }

    const onboardingUser = user as RequestUser & {
      onboarding?: boolean;
      onboardingShopId?: string;
    };
    if (onboardingUser.onboarding) {
      if (user.role !== Role.MERCHANT || onboardingUser.onboardingShopId !== shopId) {
        throw new ForbiddenException('Accès limité à votre dossier marchand.');
      }
    } else {
      const shop = await this.prisma.shop.findUnique({
        where: { id: shopId },
        select: { userId: true },
      });
      if (!shop) throw new NotFoundException('Boutique introuvable.');
      if (user.role === Role.MERCHANT && shop.userId !== user.id) {
        throw new ForbiddenException('Seul le propriétaire peut modifier ce consentement.');
      }
      await assertShopPermission(this.prisma, user, shopId, PERMISSIONS.shops.change_shop);
    }

    return this.prisma.shop.update({
      where: { id: shopId },
      data: {
        externalNotificationsConsent: enabled,
        externalNotificationsConsentAt: enabled ? new Date() : null,
      },
      select: {
        id: true,
        externalNotificationsConsent: true,
        externalNotificationsConsentAt: true,
      },
    });
  }

  async sendTestEmail(shopId: string): Promise<{ email: string; accepted: boolean; providerMessageId?: string }> {
    const shop = await this.prisma.shop.findUnique({
      where: { id: shopId },
      select: { name: true, email: true, externalNotificationsConsent: true },
    });
    if (!shop) throw new NotFoundException('Boutique introuvable.');
    if (!shop.email) throw new BadRequestException('Aucune adresse e-mail n’est renseignée pour cette boutique.');
    if (!shop.externalNotificationsConsent) {
      throw new ForbiddenException('Le marchand n’a pas donné son consentement aux notifications externes.');
    }
    const settings = await this.prisma.platformNotificationSettings.findUnique({
      where: { id: 'default' },
      select: { emailEnabled: true },
    });
    if (!settings?.emailEnabled) {
      throw new BadRequestException('Les notifications e-mail sont désactivées dans les paramètres de la plateforme.');
    }
    const result = await this.notificationDelivery.sendTestEmail(shop.email, shop.name);
    return { email: shop.email, accepted: result.accepted, providerMessageId: result.id };
  }

  async create(userId: string, dto: CreateShopDto) {
    const owner = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, status: true, email: true },
    });
    if (!owner || owner.role !== Role.MERCHANT || owner.status !== UserStatus.ACTIVE) {
      throw new BadRequestException('Le propriétaire doit être un marchand actif.');
    }

    const existing = await this.prisma.shop.findFirst({ where: { userId } });
    if (existing) {
      throw new ConflictException('Vous avez déjà une boutique.');
    }

    const slug = dto.slug?.trim() || this.generateSlug(dto.name);
    const slugTaken = await this.prisma.shop.findUnique({ where: { slug } });
    if (slugTaken) {
      throw new ConflictException('Ce slug est déjà utilisé.');
    }

    return this.prisma.$transaction(async (tx) => {
      const shop = await tx.shop.create({
        data: {
          userId,
          name: dto.name,
          slug,
          description: dto.description ?? null,
          logoUrl: dto.logoUrl ?? null,
          bannerUrl: dto.bannerUrl ?? dto.bannerUrls?.[0] ?? null,
          bannerUrls: dto.bannerUrls ?? (dto.bannerUrl ? [dto.bannerUrl] : []),
          weeklyHours: dto.weeklyHours as unknown as Prisma.InputJsonValue | undefined,
          sellerType: dto.sellerType ?? SellerType.RETAIL_SHOP,
          region: dto.region,
          commune: dto.commune ?? null,
          neighborhood: dto.neighborhood,
          addressLandmark: dto.addressLandmark ?? null,
          latitude: dto.latitude ?? null,
          longitude: dto.longitude ?? null,
          shopPhone: dto.shopPhone,
          whatsappPhone: dto.whatsappPhone ?? null,
          email: dto.email?.trim() || owner.email,
          // A newly created shop is always private and unverified.
          isPublished: false,
          isVerified: false,
          openingHours: dto.openingHours ?? null,
          returnPolicy: dto.returnPolicy ?? null,
          deliveryFee: dto.deliveryFee ?? 0,
          payoutProvider: dto.payoutProvider ?? null,
          payoutPhone: dto.payoutPhone ?? null,
          merchantCode: dto.merchantCode?.trim() || null,
          merchantCodeProvider: dto.merchantCodeProvider?.trim() || null,
        },
      });
      return tx.shop.findUniqueOrThrow({
        where: { id: shop.id },
        include: { subscription: true },
      });
    });
  }

  async update(currentUser: RequestUser, shopId: string, dto: UpdateShopDto) {
    const shop = await this.prisma.shop.findUnique({ where: { id: shopId } });
    if (!shop) {
      throw new NotFoundException('Boutique introuvable.');
    }

    const isAdmin = currentUser.role === Role.ADMIN;
    await assertShopPermission(this.prisma, currentUser, shopId, PERMISSIONS.shops.change_shop);

    const hasFinancialChanges = [
      dto.payoutPhone,
      dto.payoutProvider,
      dto.merchantCode,
      dto.merchantCodeProvider,
    ].some((value) => value !== undefined);
    const canManageFinancialData = isAdmin
      ? hasPermission(currentUser, PERMISSIONS.wallets.manage_payout)
      : currentUser.role === Role.MERCHANT && shop.userId === currentUser.id;
    if (hasFinancialChanges && !canManageFinancialData) {
      throw new ForbiddenException('Seul le propriétaire ou un administrateur autorisé peut modifier les données financières.');
    }

    const canModerateShop = isAdmin && hasPermission(currentUser, PERMISSIONS.shops.verify_shop);
    if ((dto.isVerified !== undefined || dto.isPublished !== undefined) && !canModerateShop) {
      throw new ForbiddenException('Seul un administrateur autorisé peut vérifier ou publier une boutique.');
    }

    const nextVerified = dto.isVerified ?? shop.isVerified;
    const nextPublished = dto.isPublished ?? shop.isPublished;
    if (nextPublished && !nextVerified) {
      throw new BadRequestException('Une boutique doit être vérifiée avant sa publication.');
    }

    if (dto.slug) {
      const slugExists = await this.prisma.shop.findUnique({ where: { slug: dto.slug } });
      if (slugExists && slugExists.id !== shop.id) {
        throw new ConflictException('Ce slug est déjà utilisé.');
      }
    }

    const data: Prisma.ShopUpdateInput = {
      name: dto.name,
      slug: dto.slug,
      description: dto.description,
      logoUrl: dto.logoUrl,
      bannerUrl: dto.bannerUrls !== undefined ? (dto.bannerUrls[0] ?? null) : dto.bannerUrl,
      bannerUrls: dto.bannerUrls,
      weeklyHours: dto.weeklyHours as unknown as Prisma.InputJsonValue | undefined,
      sellerType: dto.sellerType,
      region: dto.region,
      commune: dto.commune,
      neighborhood: dto.neighborhood,
      addressLandmark: dto.addressLandmark,
      latitude: dto.latitude,
      longitude: dto.longitude,
      shopPhone: dto.shopPhone,
      whatsappPhone: dto.whatsappPhone,
      email: dto.email,
      isVerified: dto.isVerified,
      verifiedAt: dto.isVerified === true ? (shop.verifiedAt ?? new Date()) : dto.isVerified === false ? null : undefined,
      verifiedById: dto.isVerified === true ? currentUser.id : dto.isVerified === false ? null : undefined,
      verificationReason: dto.isVerified === true ? null : dto.isVerified === false ? 'Vérification retirée par un administrateur.' : undefined,
      isPublished: dto.isVerified === false ? false : dto.isPublished,
      publishedAt: dto.isPublished === true ? (shop.publishedAt ?? new Date()) : dto.isPublished === false || dto.isVerified === false ? null : undefined,
      publishedById: dto.isPublished === true ? currentUser.id : dto.isPublished === false || dto.isVerified === false ? null : undefined,
      openingHours: dto.openingHours,
      returnPolicy: dto.returnPolicy,
      deliveryFee: dto.deliveryFee,
      payoutProvider: dto.payoutProvider,
      payoutPhone: dto.payoutPhone,
      merchantCode: dto.merchantCode === undefined ? undefined : dto.merchantCode.trim() || null,
      merchantCodeProvider: dto.merchantCodeProvider === undefined ? undefined : dto.merchantCodeProvider.trim() || null,
      lowStockThreshold: dto.lowStockThreshold,
    };

    const updatedShop = await this.prisma.shop.update({
      where: { id: shopId },
      data,
      include: { subscription: true },
    });

    const ownerNotifications: Array<{ type: string; title: string; message: string }> = [];
    if (updatedShop.isVerified !== shop.isVerified) {
      ownerNotifications.push(updatedShop.isVerified
        ? {
            type: 'SHOP_VERIFIED',
            title: 'Boutique vérifiée',
            message: `La boutique « ${shop.name} » a été vérifiée.`,
          }
        : {
            type: 'SHOP_VERIFICATION_REVOKED',
            title: 'Vérification retirée',
            message: `La vérification de la boutique « ${shop.name} » a été retirée.`,
          });
    }
    if (updatedShop.isPublished !== shop.isPublished) {
      ownerNotifications.push(updatedShop.isPublished
        ? {
            type: 'SHOP_PUBLISHED',
            title: 'Boutique publiée',
            message: `La boutique « ${shop.name} » est maintenant publiée.`,
          }
        : {
            type: 'SHOP_UNPUBLISHED',
            title: 'Publication retirée',
            message: `La boutique « ${shop.name} » n’est plus publiée.`,
          });
    }
    await Promise.all(ownerNotifications.map((notification) =>
      this.prisma.notification.create({
        data: { userId: shop.userId, ...notification, link: '/?view=merchant-space' },
      }),
    ));

    if (canManageFinancialData) {
      return updatedShop;
    }

    const {
      payoutPhone: _payoutPhone,
      payoutProvider: _payoutProvider,
      merchantCode: _merchantCode,
      merchantCodeProvider: _merchantCodeProvider,
      ...shopWithoutFinancialData
    } = updatedShop;
    return shopWithoutFinancialData;
  }

  async deactivate(shopId: string) {
    const shop = await this.prisma.shop.findUnique({ where: { id: shopId } });
    if (!shop) throw new NotFoundException('Boutique introuvable.');

    const deactivatedShop = await this.prisma.shop.update({
      where: { id: shopId },
      data: {
        isPublished: false,
        publishedAt: null,
        publishedById: null,
        isVerified: false,
        verifiedAt: null,
        verifiedById: null,
        verificationReason: 'Boutique désactivée par un administrateur.',
      },
      select: { id: true, isPublished: true, isVerified: true },
    });
    await this.prisma.notification.create({
      data: {
        userId: shop.userId,
        type: 'SHOP_DEACTIVATED',
        title: 'Boutique désactivée',
        message: `La boutique « ${shop.name} » a été désactivée par l’administration.`,
        link: '/?view=merchant-space',
      },
    });
    return deactivatedShop;
  }


  async listDocuments(user: RequestUser, shopId: string) {
    if ((user as RequestUser & { onboarding?: boolean; onboardingShopId?: string }).onboarding) {
      const scoped = user as RequestUser & { onboardingShopId?: string };
      if (scoped.onboardingShopId !== shopId) throw new ForbiddenException('Accès limité à votre dossier marchand.');
    } else {
      await assertShopPermission(this.prisma, user, shopId, PERMISSIONS.shops.view_shop);
    }
    return this.prisma.shopDocument.findMany({
      where: { shopId },
      select: {
        id: true, shopId: true, type: true, status: true, originalName: true,
        mimeType: true, size: true, createdAt: true, reviewedAt: true, reviewNote: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async addDocument(user: RequestUser, shopId: string, file: {
    originalname: string; filename: string; mimetype: string; size: number;
  }, type: string) {
    if ((user as RequestUser & { onboarding?: boolean; onboardingShopId?: string }).onboarding) {
      const scoped = user as RequestUser & { onboardingShopId?: string };
      if (scoped.onboardingShopId !== shopId) throw new ForbiddenException('Accès limité à votre dossier marchand.');
    } else {
      await assertShopPermission(this.prisma, user, shopId, PERMISSIONS.shops.change_shop);
    }
    const allowed = ['BUSINESS_REGISTRATION', 'TAX_CERTIFICATE', 'OWNER_IDENTITY', 'PROOF_OF_ADDRESS', 'OTHER'];
    if (!allowed.includes(type)) throw new BadRequestException('Type de document invalide.');
    return this.prisma.shopDocument.create({
      data: {
        shopId, type: type as any, originalName: file.originalname,
        storedName: file.filename, mimeType: file.mimetype, size: file.size,
        uploadedById: user.id,
      },
      select: {
        id: true, shopId: true, type: true, status: true, originalName: true,
        mimeType: true, size: true, createdAt: true,
      },
    });
  }

  async getDocumentFile(user: RequestUser, shopId: string, documentId: string) {
    if ((user as RequestUser & { onboarding?: boolean; onboardingShopId?: string }).onboarding) {
      const scoped = user as RequestUser & { onboardingShopId?: string };
      if (scoped.onboardingShopId !== shopId) throw new ForbiddenException('Accès limité à votre dossier marchand.');
    } else {
      await assertShopPermission(this.prisma, user, shopId, PERMISSIONS.shops.view_shop);
    }
    const document = await this.prisma.shopDocument.findFirst({ where: { id: documentId, shopId } });
    if (!document) throw new NotFoundException('Document introuvable.');
    return document;
  }

  async reviewDocument(user: RequestUser, shopId: string, documentId: string, status: 'APPROVED' | 'REJECTED', note?: string) {
    if (user.role !== Role.ADMIN || !hasPermission(user, PERMISSIONS.shops.verify_shop)) {
      throw new ForbiddenException('Seul un administrateur autorisé peut examiner les documents.');
    }
    if (status === 'REJECTED' && !note?.trim()) {
      throw new BadRequestException('Un motif est obligatoire pour refuser un document.');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const document = await tx.shopDocument.findFirst({ where: { id: documentId, shopId } });
      if (!document) throw new NotFoundException('Document introuvable.');

      const reviewed = await tx.shopDocument.update({
        where: { id: documentId },
        data: { status, reviewedAt: new Date(), reviewedById: user.id, reviewNote: note?.trim() || null },
        select: { id: true, type: true, status: true, reviewedAt: true, reviewNote: true },
      });

      const shopOwner = await tx.shop.findUnique({
        where: { id: shopId },
        select: { id: true, userId: true, name: true, email: true, whatsappPhone: true, externalNotificationsConsent: true },
      });
      if (!shopOwner) throw new NotFoundException('Boutique introuvable.');

      const title = status === 'APPROVED' ? 'Document validé' : 'Document à remplacer';
      const message = status === 'APPROVED'
        ? 'Votre document « ' + document.type + ' » pour ' + shopOwner.name + ' a été validé.'
        : 'Votre document « ' + document.type + ' » pour ' + shopOwner.name + ' a été refusé. Motif : ' + note!.trim();

      await tx.notification.create({
        data: {
          userId: shopOwner.userId,
          type: status === 'APPROVED' ? 'MERCHANT_DOCUMENT_APPROVED' : 'MERCHANT_DOCUMENT_REJECTED',
          title,
          message,
          link: '/?view=merchant-space',
        },
      });

      const requiredTypes = ['BUSINESS_REGISTRATION', 'OWNER_IDENTITY', 'PROOF_OF_ADDRESS'];
      const latestDocuments = await tx.shopDocument.findMany({
        where: { shopId, type: { in: requiredTypes as any } },
        select: { type: true, status: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      });
      const latestStatusByType = new Map<string, string>();
      for (const item of latestDocuments) {
        if (!latestStatusByType.has(item.type)) latestStatusByType.set(item.type, item.status);
      }
      const allRequiredApproved = requiredTypes.every((type) => latestStatusByType.get(type) === 'APPROVED');
      let accountActivated = false;
      let activationMessage: string | null = null;

      if (allRequiredApproved) {
        const owner = await tx.user.findUnique({ where: { id: shopOwner.userId }, select: { role: true, status: true } });
        if (owner?.role === Role.MERCHANT && owner.status === UserStatus.PENDING) {
          await tx.shop.update({
            where: { id: shopId },
            data: {
              isVerified: true,
              verifiedAt: new Date(),
              verifiedById: user.id,
              verificationReason: null,
            },
          });
          await tx.user.update({ where: { id: shopOwner.userId }, data: { status: UserStatus.ACTIVE } });
          activationMessage = 'Félicitations ! Le dossier de ' + shopOwner.name + ' est vérifié et votre compte marchand est maintenant actif. La publication de la boutique reste une étape distincte.';
          await tx.notification.create({
            data: {
              userId: shopOwner.userId,
              type: 'MERCHANT_ACCOUNT_ACTIVATED',
              title: 'Votre compte marchand est activé',
              message: activationMessage,
              link: '/?view=merchant-space',
            },
          });
          accountActivated = true;
        }
      }

      return {
        reviewed,
        allRequiredApproved,
        accountActivated,
        merchantContact: {
          name: shopOwner.name,
          email: shopOwner.email,
          whatsappPhone: shopOwner.whatsappPhone,
          externalNotificationsConsent: shopOwner.externalNotificationsConsent,
        },
        externalEvents: [
          { title, message },
          ...(activationMessage ? [{ title: 'Votre compte marchand est activé', message: activationMessage }] : []),
        ],
      };
    });

    for (const event of result.externalEvents) {
      await this.notificationDelivery.sendMerchantUpdate(result.merchantContact, event);
    }

    return {
      ...result.reviewed,
      allRequiredApproved: result.allRequiredApproved,
      accountActivated: result.accountActivated,
    };
  }

  async listMembers(currentUser: RequestUser, shopId: string) {
    await this.assertOwnerOrAdmin(currentUser, shopId);

    return this.prisma.shopMember.findMany({
      where: { shopId },
      select: {
        id: true,
        shopId: true,
        userId: true,
        role: true,
        customPermissions: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
        user: {
          select: { id: true, name: true, phone: true, photoUrl: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async addMember(currentUser: RequestUser, shopId: string, dto: CreateShopMemberDto) {
    await this.assertOwnerOrAdmin(currentUser, shopId);

    return this.prisma.$transaction(async (tx) => {
      let memberUser = dto.userId
        ? await tx.user.findUnique({ where: { id: dto.userId } })
        : await tx.user.findUnique({ where: { phone: dto.phone! } });

      if (dto.userId && memberUser && dto.phone && memberUser.phone !== dto.phone) {
        throw new BadRequestException('Le téléphone ne correspond pas à l’utilisateur sélectionné.');
      }

      if (!memberUser) {
        if (!dto.phone) {
          throw new NotFoundException('Utilisateur introuvable.');
        }
        memberUser = await tx.user.create({
          data: {
            phone: dto.phone,
            name: dto.name?.trim() || dto.phone,
            role: Role.CLIENT,
            status: UserStatus.PENDING,
            isMock: false,
          },
        });
      }

      const shop = await tx.shop.findUnique({
        where: { id: shopId },
        select: {
          userId: true,
          subscription: { select: { maxAgents: true } },
        },
      });
      if (shop?.userId === memberUser.id) {
        throw new BadRequestException('Le propriétaire ne peut pas être ajouté comme agent.');
      }

      const existingMember = await tx.shopMember.findUnique({
        where: { shopId_userId: { shopId, userId: memberUser.id } },
      });

      if (shop?.subscription && !existingMember?.isActive) {
        const activeAgentCount = await tx.shopMember.count({
          where: { shopId, isActive: true },
        });
        if (activeAgentCount >= shop.subscription.maxAgents) {
          throw new ConflictException({
            code: 'AGENT_LIMIT_REACHED',
            message: 'La limite d’agents de votre abonnement est atteinte.',
          });
        }
      }

      return tx.shopMember.upsert({
        where: { shopId_userId: { shopId, userId: memberUser.id } },
        create: {
          shopId,
          userId: memberUser.id,
          role: dto.role,
          customPermissions: dto.customPermissions,
          isActive: true,
          invitedById: currentUser.id,
        },
        update: {
          role: dto.role,
          customPermissions: dto.customPermissions,
          isActive: true,
          invitedById: currentUser.id,
        },
        include: {
          user: { select: { id: true, name: true, phone: true, photoUrl: true } },
        },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async updateMember(
    currentUser: RequestUser,
    shopId: string,
    memberId: string,
    dto: UpdateShopMemberDto,
  ) {
    await this.assertOwnerOrAdmin(currentUser, shopId);

    return this.prisma.$transaction(async (tx) => {
      const member = await tx.shopMember.findFirst({ where: { id: memberId, shopId } });
      if (!member) {
        throw new NotFoundException('Agent introuvable dans cette boutique.');
      }

      if (dto.isActive === true && !member.isActive) {
        const shop = await tx.shop.findUnique({
          where: { id: shopId },
          select: { subscription: { select: { maxAgents: true } } },
        });
        if (shop?.subscription) {
          const activeAgentCount = await tx.shopMember.count({
            where: { shopId, isActive: true },
          });
          if (activeAgentCount >= shop.subscription.maxAgents) {
            throw new ConflictException({
              code: 'AGENT_LIMIT_REACHED',
              message: 'La limite d’agents de votre abonnement est atteinte.',
            });
          }
        }
      }

      return tx.shopMember.update({
        where: { id: member.id },
        data: dto,
        include: {
          user: { select: { id: true, name: true, phone: true, photoUrl: true } },
        },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async removeMember(currentUser: RequestUser, shopId: string, memberId: string) {
    await this.assertOwnerOrAdmin(currentUser, shopId);
    const member = await this.prisma.shopMember.findFirst({ where: { id: memberId, shopId } });
    if (!member) {
      throw new NotFoundException('Agent introuvable dans cette boutique.');
    }

    return this.prisma.shopMember.update({
      where: { id: member.id },
      data: { isActive: false },
    });
  }

  private async assertOwnerOrAdmin(currentUser: RequestUser, shopId: string): Promise<void> {
    const shop = await this.prisma.shop.findUnique({
      where: { id: shopId },
      select: { userId: true },
    });
    if (!shop) {
      throw new NotFoundException('Boutique introuvable.');
    }
    if (!currentUser.isSuperAdmin && shop.userId !== currentUser.id) {
      throw new ForbiddenException('Seul le propriétaire ou le superadmin peut gérer les agents.');
    }
  }

  private generateSlug(name: string): string {
    return name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'boutique';
  }
}
