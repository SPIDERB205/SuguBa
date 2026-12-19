import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ReportingService {
  constructor(private readonly prisma: PrismaService) {}

  async merchantWallet(shopId: string) {
    const wallet = await this.prisma.merchantWallet.findUnique({ where: { shopId } });
    return wallet ?? { shopId, currency: 'XOF', pendingBalance: '0', availableBalance: '0' };
  }

  async merchantLedger(shopId: string, page = 1, limit = 50) {
    const where = { shopId };
    const [items, total] = await Promise.all([
      this.prisma.ledgerEntry.findMany({
        where, orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit, take: Math.min(limit, 100),
      }),
      this.prisma.ledgerEntry.count({ where }),
    ]);
    return { items, total, page, limit: Math.min(limit, 100) };
  }


  async merchantSalesSummary(shopId: string) {
    const [sales, commission, fees] = await Promise.all([
      this.prisma.order.aggregate({
        where: { shopId, paidAt: { not: null } },
        _sum: { totalAmount: true }, _count: { _all: true },
      }),
      this.prisma.orderCommission.aggregate({
        where: { shopId }, _sum: { grossPlatformCommission: true, netPlatformAmount: true },
      }),
      this.prisma.orderCommission.aggregate({
        where: { shopId }, _sum: { merchantFeeShare: true, platformFeeShare: true },
      }),
    ]);
    return {
      paidOrderCount: sales._count._all,
      paidSalesTotal: sales._sum.totalAmount ?? 0,
      grossPlatformCommission: commission._sum.grossPlatformCommission ?? 0,
      platformNetCommission: commission._sum.netPlatformAmount ?? 0,
      merchantMobileMoneyFees: fees._sum.merchantFeeShare ?? 0,
      platformMobileMoneyFees: fees._sum.platformFeeShare ?? 0,
    };
  }

  async adminFinanceSummary(days = 365) {
    const from = new Date();
    from.setDate(from.getDate() - Math.min(3650, Math.max(1, days)));
    const [earned, held, wallets, byProvider] = await Promise.all([
      this.prisma.ledgerEntry.aggregate({
        where: { account: 'PLATFORM_EARNED', direction: 'CREDIT', createdAt: { gte: from } },
        _sum: { amount: true },
      }),
      this.prisma.ledgerEntry.aggregate({
        where: { account: 'PLATFORM_PENDING', direction: 'CREDIT', createdAt: { gte: from } },
        _sum: { amount: true },
      }),
      this.prisma.merchantWallet.aggregate({
        _sum: { pendingBalance: true, availableBalance: true },
      }),
      this.prisma.paymentTransaction.groupBy({
        by: ['provider'], where: { status: 'PAID', createdAt: { gte: from } },
        _sum: { amount: true }, _count: { _all: true },
      }),
    ]);
    return {
      earnedPlatformCommission: earned._sum.amount ?? 0,
      platformEscrow: held._sum.amount ?? 0,
      merchantPending: wallets._sum.pendingBalance ?? 0,
      merchantAvailable: wallets._sum.availableBalance ?? 0,
      providerVolumes: byProvider,
      periodDays: days,
    };
  }

  async getCommissionRate() {
    const setting = await this.prisma.platformCommissionSetting.upsert({
      where: { id: 'global' }, create: { id: 'global', rateBps: 1500 }, update: {},
    });
    const history = await this.prisma.platformCommissionRateAudit.findMany({
      orderBy: { createdAt: 'desc' }, take: 20,
    });
    return { rateBps: setting.rateBps, updatedAt: setting.updatedAt, history };
  }

  async updateCommissionRate(rateBps: number, changedById: string, reason?: string) {
    if (!Number.isInteger(rateBps) || rateBps < 0 || rateBps > 10000) {
      throw new Error('Le taux doit être un nombre entier compris entre 0 et 10000 points de base.');
    }
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.platformCommissionSetting.upsert({
        where: { id: 'global' }, create: { id: 'global', rateBps: 1500 }, update: {},
      });
      if (current.rateBps !== rateBps) {
        await tx.platformCommissionRateAudit.create({
          data: { previousRateBps: current.rateBps, newRateBps: rateBps, changedById, reason: reason?.trim() || null },
        });
        await tx.platformCommissionSetting.update({
          where: { id: 'global' }, data: { rateBps, updatedById: changedById },
        });
      }
    });
    return this.getCommissionRate();
  }

  async adminFinanceCommissions(page = 1, limit = 20, status?: string) {
    const safePage = Math.max(1, Math.floor(page));
    const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
    const where = status ? { status: status as any } : {};
    const [items, total] = await this.prisma.$transaction([
      this.prisma.orderCommission.findMany({
        where, orderBy: { createdAt: 'desc' }, skip: (safePage - 1) * safeLimit, take: safeLimit,
        select: {
          id: true, orderId: true, shopId: true, commissionRateBps: true, commissionBase: true,
          grossPlatformCommission: true, netPlatformAmount: true, netMerchantAmount: true,
          status: true, createdAt: true, earnedAt: true, shop: { select: { name: true } },
        },
      }),
      this.prisma.orderCommission.count({ where }),
    ]);
    return { items, pagination: { page: safePage, limit: safeLimit, total, totalPages: Math.ceil(total / safeLimit) } };
  }

  async adminFinanceBalances(page = 1, limit = 20, search = '') {
    const safePage = Math.max(1, Math.floor(page));
    const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
    const where = search ? { shop: { name: { contains: search, mode: 'insensitive' as const } } } : {};
    const [items, total] = await this.prisma.$transaction([
      this.prisma.merchantWallet.findMany({
        where, orderBy: { updatedAt: 'desc' }, skip: (safePage - 1) * safeLimit, take: safeLimit,
        select: {
          id: true, shopId: true, currency: true, pendingBalance: true, availableBalance: true,
          debtBalance: true, updatedAt: true,
          shop: { select: { name: true, region: true, neighborhood: true } },
        },
      }),
      this.prisma.merchantWallet.count({ where }),
    ]);
    return { items, pagination: { page: safePage, limit: safeLimit, total, totalPages: Math.ceil(total / safeLimit) } };
  }

  async adminFinanceLedger(page = 1, limit = 20, account?: string) {
    const safePage = Math.max(1, Math.floor(page));
    const safeLimit = Math.min(100, Math.max(1, Math.floor(limit)));
    const where = account ? { account: account as any } : {};
    const [items, total] = await this.prisma.$transaction([
      this.prisma.ledgerEntry.findMany({
        where, orderBy: { createdAt: 'desc' }, skip: (safePage - 1) * safeLimit, take: safeLimit,
        select: {
          id: true, journalId: true, shopId: true, orderId: true, expenseId: true, type: true, account: true,
          direction: true, amount: true, currency: true, idempotencyKey: true, createdAt: true,
          shop: { select: { name: true } },
        },
      }),
      this.prisma.ledgerEntry.count({ where }),
    ]);
    return { items, pagination: { page: safePage, limit: safeLimit, total, totalPages: Math.ceil(total / safeLimit) } };
  }
}
