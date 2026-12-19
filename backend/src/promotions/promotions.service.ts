import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PromotionDiscountType, PromotionScope, PromotionStatus, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RequestUser } from '../common/types/request-user.type';
import { assertShopPermission, PERMISSIONS } from '../lib/permissions';

type PromotionInput = {
  name: string; description?: string; code?: string; discountType: PromotionDiscountType;
  discountValue: number; scope: PromotionScope; shopId?: string; productIds?: string[];
  startsAt: string; endsAt: string; minOrderAmount?: number; maxDiscountAmount?: number | null;
  usageLimit?: number | null; usagePerCustomer?: number | null; status?: PromotionStatus;
};

@Injectable()
export class PromotionsService {
  constructor(private readonly prisma: PrismaService) {}

  private async assertManage(user: RequestUser, scope: PromotionScope, shopId?: string) {
    if (scope === PromotionScope.PLATFORM) {
      if (user.role !== Role.ADMIN) {
        throw new ForbiddenException('Seul un administrateur autorisé peut gérer les campagnes globales.');
      }
      return;
    }
    if (!shopId) throw new BadRequestException('Une boutique est obligatoire pour une promotion marchand.');
    await assertShopPermission(this.prisma, user, shopId, PERMISSIONS.products.change_product);
  }

  async list(user: RequestUser, shopId?: string) {
    if (user.role === Role.ADMIN) {
      return this.prisma.promotion.findMany({ where: shopId ? { shopId } : {}, include: { shop: { select: { id: true, name: true } }, _count: { select: { usages: true } } }, orderBy: { createdAt: 'desc' } });
    }
    const shops = await this.prisma.shop.findMany({ where: { OR: [{ userId: user.id }, { members: { some: { userId: user.id, isActive: true } } }] }, select: { id: true } });
    const ids: string[] = [];
    for (const shop of shops) {
      try { await assertShopPermission(this.prisma, user, shop.id, PERMISSIONS.products.change_product); ids.push(shop.id); } catch (error) { if (!(error instanceof ForbiddenException)) throw error; }
    }
    return this.prisma.promotion.findMany({ where: { shopId: { in: ids } }, include: { shop: { select: { id: true, name: true } }, _count: { select: { usages: true } } }, orderBy: { createdAt: 'desc' } });
  }

  async create(user: RequestUser, input: PromotionInput) {
    await this.assertManage(user, input.scope, input.shopId);
    const startsAt = new Date(input.startsAt), endsAt = new Date(input.endsAt);
    if (!Number.isFinite(+startsAt) || !Number.isFinite(+endsAt) || endsAt <= startsAt) throw new BadRequestException('La période de promotion est invalide.');
    if (!Number.isFinite(input.discountValue) || input.discountValue <= 0 || (input.discountType === PromotionDiscountType.PERCENTAGE && input.discountValue > 100)) throw new BadRequestException('La valeur de réduction est invalide.');
    if (!input.code?.trim()) throw new BadRequestException('Un code promotionnel est obligatoire. Les campagnes automatiques ne sont pas encore prises en charge.');
    if (input.scope === PromotionScope.PLATFORM && input.shopId) throw new BadRequestException('Une promotion globale ne doit pas cibler une boutique.');
    if (input.scope === PromotionScope.SHOP && !input.shopId) throw new BadRequestException('Une boutique est obligatoire.');
    const productIds = [...new Set(input.productIds ?? [])];
    if (productIds.length && input.shopId) {
      const count = await this.prisma.product.count({ where: { id: { in: productIds }, shopId: input.shopId } });
      if (count !== productIds.length) throw new BadRequestException('Tous les produits doivent appartenir à la boutique sélectionnée.');
    }
    return this.prisma.promotion.create({ data: {
      name: input.name.trim(), description: input.description?.trim() || null,
      code: input.code?.trim().toUpperCase() || null, discountType: input.discountType,
      discountValue: input.discountValue, scope: input.scope, shopId: input.scope === PromotionScope.SHOP ? input.shopId : null,
      productIds, startsAt, endsAt, minOrderAmount: input.minOrderAmount ?? 0,
      maxDiscountAmount: input.maxDiscountAmount ?? null, usageLimit: input.usageLimit ?? null,
      usagePerCustomer: input.usagePerCustomer ?? null, status: input.status ?? PromotionStatus.DRAFT, createdById: user.id,
    } });
  }

  async updateStatus(user: RequestUser, id: string, status: PromotionStatus) {
    const promotion = await this.prisma.promotion.findUnique({ where: { id } });
    if (!promotion) throw new NotFoundException('Promotion introuvable.');
    await this.assertManage(user, promotion.scope, promotion.shopId ?? undefined);
    if (status === PromotionStatus.ACTIVE && promotion.endsAt <= new Date()) throw new BadRequestException('Une promotion expirée ne peut pas être activée.');
    return this.prisma.promotion.update({ where: { id }, data: { status } });
  }

  async preview(code: string, shopId: string, subtotal: number, customerId: string) {
    const normalized = code.trim().toUpperCase();
    const promotion = await this.prisma.promotion.findUnique({ where: { code: normalized } });
    if (!promotion || promotion.status !== PromotionStatus.ACTIVE) throw new BadRequestException('Code promotionnel invalide ou inactif.');
    const now = new Date();
    if (promotion.startsAt > now || promotion.endsAt <= now) throw new BadRequestException('Cette promotion n’est pas valable actuellement.');
    if (promotion.scope === PromotionScope.SHOP && promotion.shopId !== shopId) throw new BadRequestException('Ce code ne concerne pas cette boutique.');
    if (subtotal < Number(promotion.minOrderAmount)) throw new BadRequestException('Le montant minimum de commande n’est pas atteint.');
    if (promotion.usageLimit !== null && promotion.usageCount >= promotion.usageLimit) throw new BadRequestException('Le nombre maximal d’utilisations est atteint.');
    if (promotion.usagePerCustomer !== null) {
      const used = await this.prisma.promotionUsage.count({ where: { promotionId: promotion.id, customerId } });
      if (used >= promotion.usagePerCustomer) throw new BadRequestException('Vous avez déjà utilisé cette promotion le nombre maximal de fois.');
    }
    const eligibleSubtotal = subtotal;
    let discount = promotion.discountType === PromotionDiscountType.PERCENTAGE
      ? Math.floor(eligibleSubtotal * Number(promotion.discountValue) / 100)
      : Math.min(eligibleSubtotal, Number(promotion.discountValue));
    if (promotion.maxDiscountAmount !== null) discount = Math.min(discount, Number(promotion.maxDiscountAmount));
    return { promotion, discountAmount: Math.max(0, Math.min(Math.floor(discount), Math.floor(subtotal))) };
  }
}
