import { createHash } from 'crypto';
import { Injectable, NotFoundException, ForbiddenException, ConflictException, BadRequestException } from '@nestjs/common';
import { Prisma, OrderStatus, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { notifyAdmins, notifyShopMembers } from '../notifications/notifications.service';
import { CreateCheckoutDto, CreateOrderDto } from './dto/create-order.dto';
import { RequestUser } from '../common/types/request-user.type';
import { PERMISSIONS, assertShopPermission, canTransitionOrderStatus, hasPermission } from '../lib/permissions';
import { isShopPublic } from '../common/shop-availability';
import { calculatePriceSegments, validatePriceTiers } from '../common/bulk-pricing';
import { priceTiersSchema } from '../common/validation/schemas';

@Injectable()
export class OrdersService {
  constructor(private readonly prisma: PrismaService) {}

  async getDashboard(user: RequestUser) {
    if (user.role !== Role.ADMIN || !hasPermission(user, PERMISSIONS.orders.view_order)) {
      throw new ForbiddenException('Permission manquante pour consulter les indicateurs des commandes.');
    }

    const since = new Date();
    since.setDate(since.getDate() - 30);
    const where: Prisma.OrderWhereInput = { createdAt: { gte: since } };
    const [totalOrders, paidOrders, paidTotals, grouped] = await Promise.all([
      this.prisma.order.count({ where }),
      this.prisma.order.count({ where: { ...where, paidAt: { not: null } } }),
      this.prisma.order.aggregate({
        where: { ...where, paidAt: { not: null } },
        _sum: { totalAmount: true },
      }),
      this.prisma.order.groupBy({
        by: ['status'],
        where,
        _count: { _all: true },
      }),
    ]);

    const byStatus = Object.fromEntries(grouped.map((entry) => [entry.status, entry._count._all]));
    return {
      periodDays: 30,
      since: since.toISOString(),
      totalOrders,
      paidOrders,
      unpaidOrders: totalOrders - paidOrders,
      paidAmount: Number(paidTotals._sum.totalAmount ?? 0),
      byStatus,
    };
  }

  async list(user: RequestUser, query: { page?: number; limit?: number; status?: string; customerOnly?: boolean; shopId?: string; driverId?: string; from?: string; to?: string; q?: string }) {
    if (((query.customerOnly && !query.shopId) || (!query.shopId && (user.role === Role.ADMIN || user.role === Role.DRIVER))) &&
        !hasPermission(user, PERMISSIONS.orders.view_order)) {
      throw new ForbiddenException('Permission manquante pour consulter les commandes.');
    }
    const page = Number(query.page ?? 1);
    const limit = Number(query.limit ?? 20);
    const where: any = {};

    if (query.shopId) {
      if (user.role === Role.DRIVER) {
        where.shopId = query.shopId;
      } else {
        await assertShopPermission(this.prisma, user, query.shopId, PERMISSIONS.orders.view_order);
        where.shopId = query.shopId;
      }
    }

    // Drivers only see orders explicitly assigned to their account.
    if (user.role === Role.DRIVER) {
      where.driverId = user.id;
    }

    if (query.customerOnly) {
      where.customerId = user.id;
    } else if (!query.shopId && user.role !== Role.ADMIN && user.role !== Role.DRIVER) {
      const shops = await this.prisma.shop.findMany({
        where: {
          OR: [
            { userId: user.id },
            { members: { some: { userId: user.id, isActive: true } } },
          ],
        },
        select: { id: true },
      });
      const accessibleShopIds: string[] = [];
      for (const shop of shops) {
        try {
          await assertShopPermission(this.prisma, user, shop.id, PERMISSIONS.orders.view_order);
          accessibleShopIds.push(shop.id);
        } catch (error) {
          if (!(error instanceof ForbiddenException)) throw error;
        }
      }
      where.OR = [
        ...(hasPermission(user, PERMISSIONS.orders.view_order) ? [{ customerId: user.id }] : []),
        ...(accessibleShopIds.length ? [{ shopId: { in: accessibleShopIds } }] : []),
      ];
    }

    if (query.status) {
      where.status = query.status;
    }
    if (query.driverId) {
      where.driverId = query.driverId;
    }
    if (query.from || query.to) {
      where.createdAt = {
        ...(query.from ? { gte: new Date(`${query.from}T00:00:00.000Z`) } : {}),
        ...(query.to ? { lte: new Date(`${query.to}T23:59:59.999Z`) } : {}),
      };
    }
    if (query.q) {
      where.AND = [{
        OR: [
          { id: { contains: query.q, mode: 'insensitive' } },
          { customer: { name: { contains: query.q, mode: 'insensitive' } } },
          { items: { some: { product: { name: { contains: query.q, mode: 'insensitive' } } } } },
        ],
      }];
    }

    const [items, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        include: { items: true, shop: { select: { id: true, name: true } }, customer: { select: { id: true, name: true } }, driver: { select: { id: true, name: true, phone: true, ...(user.role === Role.ADMIN && hasPermission(user, PERMISSIONS.users.view_user) ? { driverLastLatitude: true, driverLastLongitude: true, driverLocationUpdatedAt: true } : {}) } }, suggestedDriver: { select: { id: true, name: true, phone: true } } },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.order.count({ where }),
    ]);

    return { items, total, page, limit };
  }


  async checkout(customerId: string, dto: CreateCheckoutDto) {
    const requestHash = createHash('sha256').update(JSON.stringify({
      paymentMethod: dto.paymentMethod,
      deliveryAddress: dto.deliveryAddress?.trim() ?? '',
      deliveryNeighborhood: dto.deliveryNeighborhood?.trim() ?? '',
      deliveryLatitude: dto.deliveryLatitude ?? null,
      deliveryLongitude: dto.deliveryLongitude ?? null,
      notes: dto.notes?.trim() ?? '',
      promoCode: dto.promoCode?.trim().toUpperCase() ?? '',
      items: dto.items,
    })).digest('hex');

    const existing = await this.prisma.orderGroup.findUnique({
      where: { idempotencyKey: dto.idempotencyKey },
      include: { orders: { include: { items: true, shop: { select: { id: true, name: true } } } } },
    });
    if (existing) {
      if (existing.customerId !== customerId || existing.requestHash !== requestHash) {
        throw new ConflictException('Cette clé de checkout a déjà été utilisée pour une autre demande.');
      }
      return existing;
    }

    const customer = await this.prisma.user.findUnique({
      where: { id: customerId }, select: { id: true, status: true },
    });
    if (!customer || customer.status !== 'ACTIVE') {
      throw new ForbiddenException('Le client sélectionné n’est pas actif.');
    }
    if (dto.paymentMethod !== 'MOBILE_MONEY' && dto.paymentMethod !== 'CASH_ON_DELIVERY') {
      throw new BadRequestException('Mode de paiement non pris en charge.');
    }

    const requested = new Map<string, { quantity: number; expectedUnitPrice?: number; expectedTotalPrice?: number }>();
    for (const item of dto.items) requested.set(item.variantId, item);
    const variantIds = [...requested.keys()];
    const variants = await this.prisma.productVariant.findMany({
      where: { id: { in: variantIds } }, include: { product: true },
    });
    if (variants.length !== variantIds.length) {
      const missing = variantIds.filter((id) => !variants.some((variant) => variant.id === id));
      throw new NotFoundException(`Variantes introuvables: ${missing.join(', ')}`);
    }

    const shopIds = [...new Set(variants.map((variant) => variant.product.shopId))];
    const shops = await this.prisma.shop.findMany({
      where: { id: { in: shopIds } }, include: { subscription: true },
    });
    const shopMap = new Map(shops.map((shop) => [shop.id, shop]));
    for (const shopId of shopIds) {
      const shop = shopMap.get(shopId);
      if (!shop) throw new NotFoundException('Une boutique du panier est introuvable.');
      if (!isShopPublic(shop)) throw new ForbiddenException(`La boutique ${shop.name} n’est pas publiquement disponible.`);
    }

    const validatedItems = variants.map((variant) => {
      const requestedItem = requested.get(variant.id)!;
      if (!variant.product.isPublished) {
        throw new ForbiddenException(`Le produit ${variant.product.name} n’est pas disponible.`);
      }
      if (requestedItem.quantity < variant.product.minOrderQty) {
        throw new BadRequestException(`La quantité minimale pour ${variant.product.name} est de ${variant.product.minOrderQty}.`);
      }
      const tiersSnapshot = priceTiersSchema.parse(variant.priceTiers);
      const tiers = validatePriceTiers(variant.price, tiersSnapshot);
      const segments = calculatePriceSegments(variant.price, variant.pricingMode, tiers, requestedItem.quantity);
      const lineTotal = segments.reduce((sum, segment) => sum.add(segment.unitPrice.mul(segment.quantity)), new Prisma.Decimal(0));
      if ((requestedItem.expectedUnitPrice !== undefined && segments.some((segment) => !segment.unitPrice.equals(requestedItem.expectedUnitPrice!))) ||
          (requestedItem.expectedTotalPrice !== undefined && !lineTotal.equals(requestedItem.expectedTotalPrice))) {
        throw new ConflictException(`Le prix de ${variant.product.name} a changé. Actualisez votre panier.`);
      }
      if (variant.stockQty < requestedItem.quantity) {
        throw new ConflictException(`Stock insuffisant pour la variante ${variant.id}.`);
      }
      return { variant, quantity: requestedItem.quantity, tiersSnapshot, segments, lineTotal };
    });

    const subtotalByShop = new Map<string, Prisma.Decimal>();
    for (const item of validatedItems) {
      const shopId = item.variant.product.shopId;
      subtotalByShop.set(shopId, (subtotalByShop.get(shopId) ?? new Prisma.Decimal(0)).add(item.lineTotal));
    }
    const subtotal = [...subtotalByShop.values()].reduce((sum, value) => sum.add(value), new Prisma.Decimal(0));

    let promotion: { id: string; code: string | null; discountAmount: number; usageLimit: number | null; eligibleShopId: string | null; eligibleProductIds: string[]; eligibleSubtotal: Prisma.Decimal } | null = null;
    if (dto.promoCode?.trim()) {
      const candidate = await this.prisma.promotion.findUnique({ where: { code: dto.promoCode.trim().toUpperCase() } });
      const now = new Date();
      if (!candidate || candidate.status !== 'ACTIVE' || candidate.startsAt > now || candidate.endsAt <= now) {
        throw new BadRequestException('Code promotionnel invalide ou expiré.');
      }
      if (candidate.scope === 'SHOP' && (!candidate.shopId || !shopIds.includes(candidate.shopId))) {
        throw new BadRequestException('Ce code promotionnel ne concerne aucune boutique du panier.');
      }
      const eligibleItems = validatedItems.filter(({ variant }) =>
        (candidate.scope !== 'SHOP' || variant.product.shopId === candidate.shopId) &&
        (!candidate.productIds.length || candidate.productIds.includes(variant.productId)),
      );
      const eligibleSubtotal = eligibleItems.reduce((sum, item) => sum.add(item.lineTotal), new Prisma.Decimal(0));
      const minimumBase = candidate.scope === 'SHOP' && candidate.shopId
        ? (subtotalByShop.get(candidate.shopId) ?? new Prisma.Decimal(0))
        : subtotal;
      if (minimumBase.lessThan(candidate.minOrderAmount)) throw new BadRequestException('Le montant minimum de commande n’est pas atteint.');
      if (eligibleSubtotal.lte(0)) throw new BadRequestException('Aucun article du panier ne bénéficie de cette promotion.');
      if (candidate.usageLimit !== null && candidate.usageCount >= candidate.usageLimit) {
        throw new BadRequestException('Le nombre maximal d’utilisations est atteint.');
      }
      let discount = candidate.discountType === 'PERCENTAGE'
        ? Math.floor(Number(eligibleSubtotal) * Number(candidate.discountValue) / 100)
        : Math.min(Number(eligibleSubtotal), Number(candidate.discountValue));
      if (candidate.maxDiscountAmount !== null) discount = Math.min(discount, Number(candidate.maxDiscountAmount));
      promotion = {
        id: candidate.id, code: candidate.code,
        discountAmount: Math.max(0, Math.min(Math.floor(discount), Math.floor(Number(eligibleSubtotal)))),
        usageLimit: candidate.usageLimit,
        eligibleShopId: candidate.scope === 'SHOP' ? candidate.shopId : null,
        eligibleProductIds: candidate.productIds,
        eligibleSubtotal,
      };
    }

    const discountByShop = new Map<string, Prisma.Decimal>();
    if (promotion && promotion.discountAmount > 0) {
      const eligibleByShop = new Map<string, Prisma.Decimal>();
      for (const item of validatedItems) {
        const shopId = item.variant.product.shopId;
        const eligible = (!promotion.eligibleShopId || shopId === promotion.eligibleShopId) &&
          (!promotion.eligibleProductIds.length || promotion.eligibleProductIds.includes(item.variant.productId));
        if (eligible) {
          const current = eligibleByShop.get(shopId) ?? new Prisma.Decimal(0);
          eligibleByShop.set(shopId, current.add(item.lineTotal));
        }
      }
      const entries = [...eligibleByShop.entries()];
      const totalEligible = entries.reduce((sum, [, value]) => sum.add(value), new Prisma.Decimal(0));
      const allocations = entries.map(([shopId, value]) => {
        const exact = promotion!.discountAmount * Number(value) / Number(totalEligible);
        const base = Math.floor(exact);
        return { shopId, amount: base, remainder: exact - base };
      });
      let remaining = promotion.discountAmount - allocations.reduce((sum, item) => sum + item.amount, 0);
      allocations.sort((a, b) => b.remainder - a.remainder);
      for (let index = 0; index < remaining; index += 1) allocations[index].amount += 1;
      for (const allocation of allocations) {
        discountByShop.set(allocation.shopId, new Prisma.Decimal(allocation.amount));
      }
    }

    try {
      const group = await this.prisma.$transaction(async (tx) => {
        const createdGroup = await tx.orderGroup.create({
          data: {
            customerId, idempotencyKey: dto.idempotencyKey, requestHash,
            paymentMethod: dto.paymentMethod,
            deliveryAddress: dto.deliveryAddress?.trim() || null,
            deliveryNeighborhood: dto.deliveryNeighborhood?.trim() || null,
            deliveryLatitude: dto.deliveryLatitude ?? null,
            deliveryLongitude: dto.deliveryLongitude ?? null,
            subtotalProducts: subtotal,
            discountAmount: new Prisma.Decimal(promotion?.discountAmount ?? 0),
            totalAmount: subtotal.sub(promotion?.discountAmount ?? 0),
          },
        });

        for (const shopId of shopIds) {
          const shopItems = validatedItems.filter((item) => item.variant.product.shopId === shopId);
          const shopSubtotal = subtotalByShop.get(shopId) ?? new Prisma.Decimal(0);
          const shopDiscount = discountByShop.get(shopId) ?? new Prisma.Decimal(0);
          const order = await tx.order.create({
            data: {
              customerId, orderGroupId: createdGroup.id, shopId,
              paymentMethod: dto.paymentMethod,
              deliveryAddress: dto.deliveryAddress?.trim() || null,
              deliveryNeighborhood: dto.deliveryNeighborhood?.trim() || null,
              deliveryLatitude: dto.deliveryLatitude ?? null,
              deliveryLongitude: dto.deliveryLongitude ?? null,
              notes: dto.notes?.trim() || null,
              subtotalProducts: shopSubtotal, discountAmount: shopDiscount,
              deliveryFee: new Prisma.Decimal(0), totalAmount: shopSubtotal.sub(shopDiscount),
              status: OrderStatus.PENDING,
            },
          });
          for (const { variant, quantity, tiersSnapshot, segments } of shopItems) {
            const stockUpdate = await tx.productVariant.updateMany({
              where: {
                id: variant.id, stockQty: { gte: quantity }, price: variant.price,
                pricingMode: variant.pricingMode, priceTiers: { equals: tiersSnapshot },
              },
              data: { stockQty: { decrement: quantity } },
            });
            if (stockUpdate.count !== 1) {
              throw new ConflictException(`Le stock ou le prix de ${variant.product.name} a changé. Actualisez votre panier.`);
            }
            for (const segment of segments) {
              await tx.orderItem.create({
                data: {
                  orderId: order.id, productId: variant.productId, variantId: variant.id,
                  quantity: segment.quantity, unitPrice: segment.unitPrice,
                  totalPrice: segment.unitPrice.mul(segment.quantity),
                },
              });
            }
          }
        }

        if (promotion) {
          const currentPromotion = await tx.promotion.findUnique({
            where: { id: promotion.id }, select: { usagePerCustomer: true },
          });
          if (currentPromotion?.usagePerCustomer !== null && currentPromotion?.usagePerCustomer !== undefined) {
            const usedByCustomer = await tx.promotionUsage.count({
              where: { promotionId: promotion.id, customerId },
            });
            if (usedByCustomer >= currentPromotion.usagePerCustomer) {
              throw new ConflictException('Vous avez atteint la limite d’utilisation de cette promotion.');
            }
          }
          const reserved = await tx.promotion.updateMany({
            where: {
              id: promotion.id, status: 'ACTIVE',
              ...(promotion.usageLimit === null ? {} : { usageCount: { lt: promotion.usageLimit } }),
            },
            data: { usageCount: { increment: 1 } },
          });
          if (reserved.count !== 1) throw new ConflictException('Cette promotion vient d’atteindre sa limite d’utilisation.');
          await tx.promotionUsage.create({
            data: {
              promotionId: promotion.id, orderGroupId: createdGroup.id,
              customerId, codeSnapshot: promotion.code,
              discountAmount: new Prisma.Decimal(promotion.discountAmount),
            },
          });
        }

        return tx.orderGroup.findUniqueOrThrow({
          where: { id: createdGroup.id },
          include: { orders: { include: { items: true, shop: { select: { id: true, name: true } } } } },
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

      await notifyAdmins(this.prisma, {
        type: 'NEW_ORDER', title: 'Nouveau checkout',
        message: `Un checkout multi-boutiques vient d’être créé (${group.id.slice(0, 8)}).`,
        link: '/orders',
      });
      for (const shopId of shopIds) {
        await notifyShopMembers(this.prisma, shopId, PERMISSIONS.orders.view_order, {
          type: 'NEW_ORDER', title: 'Nouvelle commande',
          message: `Une nouvelle commande vient d’être reçue (${group.id.slice(0, 8)}).`,
          link: '/orders',
        });
      }
      return group;
    } catch (error) {
      const replay = await this.prisma.orderGroup.findUnique({
        where: { idempotencyKey: dto.idempotencyKey },
        include: { orders: { include: { items: true, shop: { select: { id: true, name: true } } } } },
      });
      if (replay) {
        if (replay.customerId === customerId && replay.requestHash === requestHash) return replay;
        throw new ConflictException('Cette clé de checkout a déjà été utilisée pour une autre demande.');
      }
      throw error;
    }
  }

  async create(customerId: string, dto: CreateOrderDto) {
    const customer = await this.prisma.user.findUnique({
      where: { id: customerId },
      select: { id: true, status: true },
    });
    if (!customer || customer.status !== 'ACTIVE') {
      throw new ForbiddenException('Le client sélectionné n’est pas actif.');
    }

    const shop = await this.prisma.shop.findUnique({
      where: { id: dto.shopId },
      include: { subscription: true },
    });

    if (!shop) throw new NotFoundException('Boutique introuvable.');
    if (dto.paymentMethod !== 'MOBILE_MONEY' && dto.paymentMethod !== 'CASH_ON_DELIVERY') {
      throw new BadRequestException('Mode de paiement non pris en charge.');
    }
    if (!isShopPublic(shop)) {
      throw new ForbiddenException('Cette boutique n’est pas publiquement disponible.');
    }

    const requestedQuantities = new Map<string, number>();
    const expectedPrices = new Map<string, number>();
    const expectedTotals = new Map<string, Prisma.Decimal>();
    const itemCounts = new Map<string, number>();
    const expectedTotalCounts = new Map<string, number>();
    for (const item of dto.items) {
      itemCounts.set(item.variantId, (itemCounts.get(item.variantId) ?? 0) + 1);
      requestedQuantities.set(
        item.variantId,
        (requestedQuantities.get(item.variantId) ?? 0) + item.quantity,
      );
      if (item.expectedUnitPrice !== undefined) {
        const previous = expectedPrices.get(item.variantId);
        if (previous !== undefined && previous !== item.expectedUnitPrice) {
          throw new BadRequestException('Les prix attendus pour une même variante doivent être identiques.');
        }
        expectedPrices.set(item.variantId, item.expectedUnitPrice);
      }
      if (item.expectedTotalPrice !== undefined) {
        expectedTotals.set(item.variantId, (expectedTotals.get(item.variantId) ?? new Prisma.Decimal(0)).add(item.expectedTotalPrice));
        expectedTotalCounts.set(item.variantId, (expectedTotalCounts.get(item.variantId) ?? 0) + 1);
      }
    }
    for (const [variantId, count] of expectedTotalCounts) {
      if (count !== itemCounts.get(variantId)) {
        throw new BadRequestException('Le prix attendu doit être fourni pour chaque ligne de la variante.');
      }
    }

    const variantIds = [...requestedQuantities.keys()];
    const variants = await this.prisma.productVariant.findMany({
      where: { id: { in: variantIds } },
      include: { product: true },
    });

    if (variants.length !== variantIds.length) {
      const missing = variantIds.filter((id) => !variants.some((variant) => variant.id === id));
      throw new NotFoundException(`Variantes introuvables: ${missing.join(', ')}`);
    }

    const variantMap = new Map(variants.map((variant) => [variant.id, variant]));
    const itemsWithValidation = variantIds.map((variantId) => {
      const variant = variantMap.get(variantId);
      const quantity = requestedQuantities.get(variantId)!;
      if (!variant) {
        throw new NotFoundException(`Variation ${variantId} introuvable.`);
      }
      if (variant.product.shopId !== shop.id) {
        throw new BadRequestException(`La variation ${variantId} ne correspond pas à cette boutique.`);
      }
      if (!variant.product.isPublished) {
        throw new ForbiddenException(`Le produit de la variante ${variant.id} n’est pas disponible.`);
      }
      if (quantity < variant.product.minOrderQty) {
        throw new BadRequestException(
          `La quantité minimale pour ${variant.product.name} est de ${variant.product.minOrderQty}.`,
        );
      }
      const tiersSnapshot = priceTiersSchema.parse(variant.priceTiers);
      const tiers = validatePriceTiers(variant.price, tiersSnapshot);
      const segments = calculatePriceSegments(variant.price, variant.pricingMode, tiers, quantity);
      const lineTotal = segments.reduce((sum, segment) => sum.add(segment.unitPrice.mul(segment.quantity)), new Prisma.Decimal(0));
      const expectedPrice = expectedPrices.get(variantId);
      const expectedTotal = expectedTotals.get(variantId);
      if ((expectedPrice !== undefined && segments.some((segment) => !segment.unitPrice.equals(expectedPrice))) ||
          (expectedTotal !== undefined && !lineTotal.equals(expectedTotal))) {
        throw new ConflictException(`Le prix de ${variant.product.name} a changé. Actualisez votre panier.`);
      }
      if (variant.stockQty < quantity) {
        throw new ConflictException(`Stock insuffisant pour la variante ${variant.id}.`);
      }
      return {
        variant,
        quantity,
        tiersSnapshot,
        segments,
        lineTotal,
      };
    });

    const total = itemsWithValidation.reduce((sum, { lineTotal }) => {
      return sum.add(lineTotal);
    }, new Prisma.Decimal(0));

    let promotion: { id: string; code: string | null; discountAmount: number; usageLimit: number | null } | null = null;
    if (dto.promoCode?.trim()) {
      const candidate = await this.prisma.promotion.findUnique({ where: { code: dto.promoCode.trim().toUpperCase() } });
      const now = new Date();
      if (!candidate || candidate.status !== 'ACTIVE' || candidate.startsAt > now || candidate.endsAt <= now) {
        throw new BadRequestException('Code promotionnel invalide ou expiré.');
      }
      if (candidate.scope === 'SHOP' && candidate.shopId !== shop.id) throw new BadRequestException('Ce code ne concerne pas cette boutique.');
      if (total.lessThan(candidate.minOrderAmount)) throw new BadRequestException('Le montant minimum de commande n’est pas atteint.');
      if (candidate.usageLimit !== null && candidate.usageCount >= candidate.usageLimit) throw new BadRequestException('Le nombre maximal d’utilisations est atteint.');
      const eligibleSubtotal = candidate.productIds.length
        ? itemsWithValidation.filter(({ variant }) => candidate.productIds.includes(variant.productId)).reduce((sum, item) => sum.add(item.lineTotal), new Prisma.Decimal(0))
        : total;
      if (eligibleSubtotal.lte(0)) throw new BadRequestException('Aucun article de cette commande ne bénéficie de cette promotion.');
      let discount = candidate.discountType === 'PERCENTAGE'
        ? Math.floor(Number(eligibleSubtotal) * Number(candidate.discountValue) / 100)
        : Math.min(Number(eligibleSubtotal), Number(candidate.discountValue));
      if (candidate.maxDiscountAmount !== null) discount = Math.min(discount, Number(candidate.maxDiscountAmount));
      promotion = { id: candidate.id, code: candidate.code, discountAmount: Math.max(0, Math.min(Math.floor(discount), Math.floor(Number(total)))), usageLimit: candidate.usageLimit };
    }

    const createdOrder = await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.create({
        data: {
          customerId,
          shopId: dto.shopId,
          paymentMethod: dto.paymentMethod,
          paymentReference: dto.paymentReference || null,
          deliveryAddress: dto.deliveryAddress?.trim() || null,
          deliveryNeighborhood: dto.deliveryNeighborhood?.trim() || null,
          deliveryLatitude: dto.deliveryLatitude ?? null,
          deliveryLongitude: dto.deliveryLongitude ?? null,
          notes: dto.notes || null,
          subtotalProducts: total,
          discountAmount: new Prisma.Decimal(promotion?.discountAmount ?? 0),
          deliveryFee: new Prisma.Decimal(0),
          totalAmount: total.sub(promotion?.discountAmount ?? 0),
          status: OrderStatus.PENDING,
        },
      });

      for (const { variant, quantity, tiersSnapshot, segments } of itemsWithValidation) {
        // Stock is reserved when the pending order is created; payment settlement
        // must not decrement it a second time. Cancellation/expiry releases it.
        const stockUpdate = await tx.productVariant.updateMany({
          where: {
            id: variant.id,
            stockQty: { gte: quantity },
            price: variant.price,
            pricingMode: variant.pricingMode,
            priceTiers: { equals: tiersSnapshot },
          },
          data: { stockQty: { decrement: quantity } },
        });
        if (stockUpdate.count !== 1) {
          throw new ConflictException(`Le stock ou le prix de ${variant.product.name} a changé. Actualisez votre panier.`);
        }

        for (const segment of segments) {
          await tx.orderItem.create({
            data: {
              orderId: order.id,
              productId: variant.productId,
              variantId: variant.id,
              quantity: segment.quantity,
              unitPrice: segment.unitPrice,
              totalPrice: segment.unitPrice.mul(segment.quantity),
            },
          });
        }
      }

      if (promotion) {
        const customerLimit = await tx.promotion.findUnique({ where: { id: promotion.id }, select: { usagePerCustomer: true } });
        if (customerLimit?.usagePerCustomer !== null && customerLimit?.usagePerCustomer !== undefined) {
          const usedByCustomer = await tx.promotionUsage.count({ where: { promotionId: promotion.id, customerId } });
          if (usedByCustomer >= customerLimit.usagePerCustomer) {
            throw new ConflictException('Vous avez atteint la limite d’utilisation de cette promotion.');
          }
        }
        const reserved = await tx.promotion.updateMany({
          where: {
            id: promotion.id,
            status: 'ACTIVE',
            ...(promotion.usageLimit === null ? {} : { usageCount: { lt: promotion.usageLimit } }),
          },
          data: { usageCount: { increment: 1 } },
        });
        if (reserved.count !== 1) throw new ConflictException('Cette promotion vient d’atteindre sa limite d’utilisation. Réessayez sans code.');
        await tx.promotionUsage.create({ data: { promotionId: promotion.id, orderId: order.id, customerId, codeSnapshot: promotion.code, discountAmount: new Prisma.Decimal(promotion.discountAmount) } });
      }
      return { ...order, totalAmount: Number(order.totalAmount) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    await notifyAdmins(this.prisma, {
      type: 'NEW_ORDER',
      title: 'Nouvelle commande',
      message: `Une nouvelle commande vient d’être créée (${createdOrder.id.slice(0, 8)}).`,
      link: '/orders',
    });
    await notifyShopMembers(this.prisma, dto.shopId, PERMISSIONS.orders.view_order, { type: 'NEW_ORDER', title: 'Nouvelle commande', message: `Une nouvelle commande vient d’être reçue (${createdOrder.id.slice(0, 8)}).`, link: '/orders' });
    return createdOrder;
  }

  async findOne(user: RequestUser, orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: { include: { product: { select: { name: true } }, variant: { select: { size: true, color: true, sku: true } } } },
        customer: { select: { name: true } },
        shop: { select: { name: true } },
        driver: { select: { id: true, name: true, phone: true } },
        suggestedDriver: { select: { id: true, name: true, phone: true } },
        audits: { orderBy: { createdAt: 'desc' }, take: 100, include: { actor: { select: { id: true, name: true, role: true } } } },
        cashCollection: { select: { status: true, remittedAt: true, remittedAmount: true } },
        codRefunds: { orderBy: { confirmedAt: 'desc' }, take: 50, include: { recordedBy: { select: { id: true, name: true } } } },
        payments: {
          orderBy: { createdAt: 'desc' },
          take: 5,
          select: { id: true, provider: true, status: true, amount: true, currency: true, providerReference: true, paidAt: true, createdAt: true },
        },
        claims: {
          orderBy: { createdAt: 'desc' },
          select: { id: true, subject: true, category: true, priority: true, status: true, createdAt: true },
        },
      },
    });

    if (!order) throw new NotFoundException('Commande introuvable.');
    if (user.role === Role.DRIVER) {
      if (order.driverId !== user.id || !hasPermission(user, PERMISSIONS.orders.view_order)) {
        throw new ForbiddenException('Cette commande ne vous est pas affectée.');
      }
    } else if (!(order.customerId === user.id && hasPermission(user, PERMISSIONS.orders.view_order))) {
      await assertShopPermission(this.prisma, user, order.shopId, PERMISSIONS.orders.view_order);
    }

    return order;
  }

  /**
   * Hybrid dispatch: compute a recommendation, never assign a driver automatically.
   * GPS positions older than 30 minutes are ignored. Distance is a straight-line
   * estimate until SuguBa integrates a road-routing provider.
   */
  async suggestDriverForOrder(orderId: string, actorId?: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { id: true, status: true, driverId: true, deliveryLatitude: true, deliveryLongitude: true },
    });
    if (!order || order.status !== OrderStatus.CONFIRMED || order.driverId) return null;

    const candidates = await this.prisma.user.findMany({
      where: { role: Role.DRIVER, status: 'ACTIVE', driverAvailable: true },
      select: {
        id: true, name: true, driverLastLatitude: true, driverLastLongitude: true,
        driverLocationUpdatedAt: true,
        _count: { select: { assignedDeliveries: { where: { status: { in: [OrderStatus.CONFIRMED, OrderStatus.DELIVERING] } } } } },
      },
    });

    const now = Date.now();
    const ranked = candidates
      .map((driver) => {
        const workload = driver._count.assignedDeliveries;
        if (workload >= 3) return null;
        const locationAge = driver.driverLocationUpdatedAt ? now - driver.driverLocationUpdatedAt.getTime() : Number.POSITIVE_INFINITY;
        const hasFreshLocation = locationAge >= 0 && locationAge <= 30 * 60 * 1000 &&
          driver.driverLastLatitude !== null && driver.driverLastLongitude !== null &&
          order.deliveryLatitude !== null && order.deliveryLongitude !== null;
        let distanceKm: number | null = null;
        if (hasFreshLocation) {
          const radians = (value: number) => value * Math.PI / 180;
          const dLat = radians(order.deliveryLatitude! - driver.driverLastLatitude!);
          const dLon = radians(order.deliveryLongitude! - driver.driverLastLongitude!);
          const a = Math.sin(dLat / 2) ** 2 +
            Math.cos(radians(driver.driverLastLatitude!)) * Math.cos(radians(order.deliveryLatitude!)) *
            Math.sin(dLon / 2) ** 2;
          distanceKm = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        }
        // Fresh GPS proximity is the primary signal; active workload breaks ties.
        const score = (distanceKm === null ? 100 : distanceKm) + workload * 8;
        return { driver, workload, distanceKm, score };
      })
      .filter((candidate): candidate is NonNullable<typeof candidate> => candidate !== null)
      .sort((a, b) => a.score - b.score);

    const best = ranked[0];
    if (!best) {
      await this.prisma.order.updateMany({
        where: { id: orderId, status: OrderStatus.CONFIRMED, driverId: null },
        data: {
          suggestedDriverId: null,
          driverSuggestionReason: 'Aucun livreur actif et disponible avec une charge compatible. Une affectation manuelle est nécessaire.',
          driverSuggestedAt: new Date(),
        },
      });
      return null;
    }
    const reason = best.distanceKm === null
      ? `Charge la plus faible : ${best.workload} livraison(s) active(s). Position GPS récente indisponible.`
      : `Position GPS récente : environ ${best.distanceKm.toFixed(1)} km ; ${best.workload} livraison(s) active(s).`;

    const saved = await this.prisma.order.updateMany({
      where: { id: orderId, status: OrderStatus.CONFIRMED, driverId: null },
      data: { suggestedDriverId: best.driver.id, driverSuggestionReason: reason, driverSuggestedAt: new Date() },
    });
    if (saved.count !== 1) return null;
    if (actorId) {
      await this.prisma.orderAudit.create({
        data: {
          orderId, actorId, action: 'DRIVER_SUGGESTED',
          newDriverId: best.driver.id,
          details: { reason, workload: best.workload, distanceKm: best.distanceKm, scoring: 'fresh_gps_then_workload' },
        },
      });
    }
    return { driverId: best.driver.id, driverName: best.driver.name, reason };
  }

  async assignDriver(user: RequestUser, orderId: string, driverId: string | null) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: { id: true, shopId: true, status: true, driverId: true, paymentMethod: true, totalAmount: true },
    });
    if (!order) throw new NotFoundException('Commande introuvable.');
    await assertShopPermission(this.prisma, user, order.shopId, PERMISSIONS.orders.assign_driver);

    if (([OrderStatus.DELIVERED, OrderStatus.CANCELLED, OrderStatus.PARTIALLY_REFUNDED, OrderStatus.REFUNDED] as OrderStatus[]).includes(order.status)) {
      throw new ConflictException('Une commande terminée ou annulée ne peut pas être réaffectée.');
    }
    if (driverId && order.status !== OrderStatus.CONFIRMED && order.status !== OrderStatus.DELIVERING) {
      throw new ConflictException('Un livreur ne peut être affecté qu’à une commande confirmée ou en cours de livraison.');
    }
    if (driverId) {
      const driver = await this.prisma.user.findUnique({
        where: { id: driverId },
        select: { id: true, role: true, status: true, driverAvailable: true },
      });
      if (!driver || driver.role !== Role.DRIVER || driver.status !== 'ACTIVE' || !driver.driverAvailable) {
        throw new BadRequestException('Le livreur doit avoir un compte actif et être disponible.');
      }
    }
    return this.prisma.$transaction(async (tx) => {
      if (order.paymentMethod === 'CASH_ON_DELIVERY' && order.driverId !== driverId) {
        const existingCollection = await tx.cashCollection.findUnique({ where: { orderId } });
        if (existingCollection && !['PENDING', 'CANCELLED'].includes(existingCollection.status)) {
          throw new ConflictException('Une collecte COD déjà déclarée ne peut pas être réaffectée. Traitez d’abord cette collecte.');
        }
      }
      const updated = await tx.order.updateMany({
        where: { id: orderId, status: order.status, driverId: order.driverId },
        data: {
          driverId,
          suggestedDriverId: null,
          driverSuggestionReason: null,
          driverSuggestedAt: null,
          // A reassignment invalidates any code previously shared with the former driver.
          deliveryOtpHash: null,
          deliveryOtpExpiresAt: null,
          deliveryOtpRequestedAt: null,
          deliveryOtpAttempts: 0,
          deliveryOtpVerifiedAt: null,
        },
      });
      if (updated.count !== 1) throw new ConflictException('La commande a changé. Rechargez puis réessayez.');
      if (order.paymentMethod === 'CASH_ON_DELIVERY' && !driverId) {
        await tx.cashCollection.updateMany({
          where: { orderId, status: 'PENDING' },
          data: { status: 'CANCELLED' },
        });
      }
      if (order.paymentMethod === 'CASH_ON_DELIVERY' && driverId) {
        await tx.cashCollection.upsert({
          where: { orderId },
          create: {
            orderId,
            driverId,
            expectedAmount: order.totalAmount,
            currency: 'XOF',
            status: 'PENDING',
            idempotencyKey: `cod-order:${orderId}`,
          },
          update: {
            driverId,
            expectedAmount: order.totalAmount,
            status: 'PENDING',
            collectedAmount: null,
            remittedAmount: null,
            driverNote: null,
            discrepancyReason: null,
            declaredAt: null,
            verifiedAt: null,
            verifiedById: null,
            remittedAt: null,
            receivedById: null,
          },
        });
      }
      if (order.driverId !== driverId) {
        await tx.orderAudit.create({
          data: {
            orderId,
            actorId: user.id,
            action: driverId ? (order.driverId ? 'DRIVER_REASSIGNED' : 'DRIVER_ASSIGNED') : 'DRIVER_UNASSIGNED',
            previousDriverId: order.driverId,
            newDriverId: driverId,
            details: { status: order.status },
          },
        });
      }
      return tx.order.findUnique({ where: { id: orderId }, include: { driver: { select: { id: true, name: true, phone: true } }, suggestedDriver: { select: { id: true, name: true, phone: true } } } });
    });
  }
  async exportCsv(user: RequestUser, shopId?: string) {
    if (shopId) {
      await assertShopPermission(this.prisma, user, shopId, PERMISSIONS.orders.view_order);
    } else if (user.role !== Role.ADMIN || !hasPermission(user, PERMISSIONS.orders.view_order)) {
      throw new ForbiddenException('Une boutique autorisée est requise pour exporter.');
    }
    const prisma = this.prisma;
    const where: Prisma.OrderWhereInput = shopId ? { shopId } : {};
    const escape = (value: string | number) => {
      let text = String(value);
      if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
      return `"${text.replace(/"/g, '""')}"`;
    };
    async function* rows() {
      yield '\uFEFFIdentifiant,Date UTC,Boutique,Client,Statut,Paiement,Total FCFA\r\n';
      let cursor: string | undefined;
      while (true) {
        const orders = await prisma.order.findMany({
          where,
          select: { id: true, createdAt: true, status: true, paymentMethod: true, totalAmount: true, shop: { select: { name: true } }, customer: { select: { name: true } } },
          orderBy: { id: 'asc' }, take: 200,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        });
        for (const order of orders) {
          yield [order.id, order.createdAt.toISOString(), order.shop.name, order.customer.name, order.status, order.paymentMethod, order.totalAmount.toString()].map(escape).join(',') + '\r\n';
        }
        if (orders.length < 200) break;
        cursor = orders[orders.length - 1].id;
      }
    }
    return rows();
  }

  async getOrderForTransition(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { shop: { select: { userId: true } } },
    });

    if (!order) {
      throw new NotFoundException('Commande introuvable.');
    }

    return order;
  }

  async updateStatus(user: RequestUser, orderId: string, status: OrderStatus, reason?: string) {
    if (status === OrderStatus.DELIVERED) {
      throw new BadRequestException('La livraison doit être confirmée via DeliveryService et son contrôle OTP/autorisation.');
    }
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });

    if (!order) throw new NotFoundException('Commande introuvable.');
    if (!order.paidAt && order.paymentMethod !== 'CASH_ON_DELIVERY' && status !== OrderStatus.CANCELLED) {
      throw new BadRequestException('La commande doit être payée avant sa confirmation ou sa livraison.');
    }
    let allowed: boolean;
    if (order.customerId === user.id && status === OrderStatus.CANCELLED && hasPermission(user, PERMISSIONS.orders.cancel_order)) {
      allowed = canTransitionOrderStatus({ ...user, role: Role.CLIENT }, order.status, status);
    } else if (user.role === Role.DRIVER) {
      if (order.driverId !== user.id || !hasPermission(user, PERMISSIONS.orders.change_order_status)) {
        throw new ForbiddenException('Cette commande ne vous est pas affectée.');
      }
      if (status !== OrderStatus.DELIVERING || order.status !== OrderStatus.CONFIRMED) {
        throw new BadRequestException('Le livreur peut démarrer uniquement une commande confirmée qui lui est affectée. La confirmation de livraison reste sécurisée séparément.');
      }
      allowed = true;
    } else {
      const permission = status === OrderStatus.CANCELLED
        ? PERMISSIONS.orders.cancel_order
        : PERMISSIONS.orders.change_order_status;
      await assertShopPermission(this.prisma, user, order.shopId, permission);
      allowed = canTransitionOrderStatus(user, order.status, status, { shopAccess: true });
    }
    if (!allowed) {
      throw new ForbiddenException('Transition de statut non autorisée pour ce rôle.');
    }

    if (status === OrderStatus.CANCELLED) {
      if (!reason || reason.trim().length < 5) {
        throw new BadRequestException('Un motif d’annulation d’au moins 5 caractères est obligatoire.');
      }
      if (order.paidAt) {
        throw new BadRequestException('Cette commande est déjà payée. Utilisez le processus de remboursement.');
      }
      const paymentInProgress = await this.prisma.paymentTransaction.findFirst({
        where: { orderId, status: { in: ['PENDING', 'PROCESSING'] } },
        select: { id: true },
      });
      if (paymentInProgress) {
        throw new ConflictException('Un paiement Mobile Money est en cours. Attendez sa confirmation ou son annulation fournisseur.');
      }
      const cancelledOrder = await this.prisma.$transaction(async (tx) => {
        const transition = await tx.order.updateMany({
          where: {
            id: orderId,
            status: order.status,
            paidAt: null,
          },
          data: { status: OrderStatus.CANCELLED, processedById: user.id, cancellationReason: reason.trim() },
        });
        if (transition.count !== 1) {
          throw new ConflictException('Le statut de la commande a changé. Rechargez puis réessayez.');
        }

        await tx.orderAudit.create({
          data: {
            orderId, actorId: user.id, action: 'STATUS_CHANGED',
            fromStatus: order.status, toStatus: OrderStatus.CANCELLED,
            reason: reason.trim(),
          },
        });

        const items = await tx.orderItem.findMany({ where: { orderId } });
        for (const item of items) {
          await tx.productVariant.update({
            where: { id: item.variantId },
            data: { stockQty: { increment: item.quantity } },
          });
        }

        // A cancelled, unpaid COD order must not leave an actionable driver cash collection behind.
        await tx.cashCollection.updateMany({
          where: { orderId, status: 'PENDING' },
          data: { status: 'CANCELLED' },
        });

        return tx.order.findUnique({
          where: { id: orderId },
          include: { items: true },
        });
      });
      await notifyShopMembers(this.prisma, order.shopId, PERMISSIONS.orders.cancel_order, { type: 'ORDER_CANCELLED', title: 'Commande annulée', message: `La commande ${order.id.slice(0, 8)} a été annulée.`, link: '/orders' });
      return cancelledOrder;
    }

    if (order.status === OrderStatus.CANCELLED) {
      throw new BadRequestException('Une commande annulée ne peut pas être réactivée.');
    }

    const updatedOrder = await this.prisma.$transaction(async (tx) => {
      const transition = await tx.order.updateMany({
        where: { id: orderId, status: order.status },
        data: { status, processedById: user.id },
      });
      if (transition.count !== 1) {
        throw new ConflictException('Le statut de la commande a changé. Rechargez puis réessayez.');
      }
      await tx.orderAudit.create({
        data: {
          orderId, actorId: user.id, action: 'STATUS_CHANGED',
          fromStatus: order.status, toStatus: status,
        },
      });
      return tx.order.findUnique({ where: { id: orderId }, include: { items: true } });
    });
    if (status === OrderStatus.CONFIRMED) {
      try {
        await this.suggestDriverForOrder(orderId, user.id);
      } catch {
        // A recommendation failure must never roll back or misreport a committed confirmation.
        try {
          await notifyAdmins(this.prisma, {
            type: 'DRIVER_SUGGESTION_FAILED',
            title: 'Proposition de livreur indisponible',
            message: `La commande ${order.id.slice(0, 8)} est confirmée, mais la proposition automatique a échoué. Affectez un livreur manuellement.`,
            link: '/orders',
          });
        } catch {
          // Manual assignment remains available even if notification delivery also fails.
        }
      }
    }
    const labels: Partial<Record<OrderStatus, string>> = { [OrderStatus.PENDING]: 'en attente', [OrderStatus.CONFIRMED]: 'confirmée', [OrderStatus.DELIVERING]: 'en livraison', [OrderStatus.DELIVERED]: 'livrée', [OrderStatus.CANCELLED]: 'annulée', [OrderStatus.PARTIALLY_REFUNDED]: 'partiellement remboursée', [OrderStatus.REFUNDED]: 'remboursée' };
    await notifyShopMembers(this.prisma, order.shopId, PERMISSIONS.orders.change_order_status, { type: 'ORDER_STATUS_CHANGED', title: 'Mise à jour de commande', message: `La commande ${order.id.slice(0, 8)} est maintenant ${labels[status]}.`, link: '/orders' });
    return updatedOrder;
  }
}
