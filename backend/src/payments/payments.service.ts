import {
  BadRequestException, ConflictException, Inject, Injectable, Optional,
  NotFoundException, ServiceUnavailableException,
} from '@nestjs/common';
import {
  LedgerAccount, LedgerDirection, LedgerEntryType, OrderStatus,
  PaymentProvider, PaymentTransactionStatus, Prisma,
} from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { OrdersService } from '../orders/orders.service';
import { notifyShopMembers } from '../notifications/notifications.service';
import { PERMISSIONS } from '../lib/permissions';
import { calculateCommission } from '../commissions/commission-calculator.service';
import { PAYMENT_ADAPTERS, PaymentProviderAdapter } from './payment-provider.port';

@Injectable()
export class PaymentsService {
  private readonly adapters: Map<PaymentProvider, PaymentProviderAdapter>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly ordersService: OrdersService,
    @Inject(PAYMENT_ADAPTERS) adapters: PaymentProviderAdapter[],
    @Optional() private readonly ordersService?: OrdersService,
  ) {
    this.adapters = new Map(adapters.map((adapter) => [adapter.provider, adapter]));
  }

  async initiate(orderId: string, provider: PaymentProvider, phone: string, idempotencyKey: string) {
    const adapter = this.adapters.get(provider);
    if (!adapter) throw new ServiceUnavailableException(`Le connecteur ${provider} n'est pas configuré.`);

    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Commande introuvable.');
    if (order.status !== OrderStatus.PENDING) throw new ConflictException('Cette commande ne peut plus être payée.');
    if (order.paymentMethod !== 'MOBILE_MONEY') {
      throw new BadRequestException('Seul Mobile Money est autorisé pour les nouvelles commandes.');
    }

    const amount = Number(order.totalAmount.toFixed(0));
    const transaction = await this.prisma.paymentTransaction.upsert({
      where: { idempotencyKey },
      create: {
        orderId, provider, amount: new Prisma.Decimal(amount),
        phone, idempotencyKey, currency: 'XOF',
      },
      update: {},
    });
    if (
      transaction.orderId !== orderId ||
      transaction.provider !== provider ||
      transaction.phone !== phone ||
      Number(transaction.amount.toFixed(0)) !== amount
    ) {
      throw new ConflictException('Clé idempotente déjà utilisée pour une demande de paiement différente.');
    }
    if (transaction.checkoutUrl) return transaction;

    const checkout = await adapter.initiate({
      transactionId: transaction.id, orderId, amount, currency: 'XOF', phone,
      callbackUrl: process.env.PAYMENT_WEBHOOK_BASE_URL ?? '',
    });
    return this.prisma.paymentTransaction.update({
      where: { id: transaction.id },
      data: { status: PaymentTransactionStatus.PROCESSING, providerReference: checkout.providerReference, checkoutUrl: checkout.checkoutUrl },
    });
  }

  async initiateOrderGroup(
    orderGroupId: string,
    customerId: string,
    provider: PaymentProvider,
    phone: string,
    idempotencyKey: string,
  ) {
    const adapter = this.adapters.get(provider);
    if (!adapter) throw new ServiceUnavailableException(`Le connecteur ${provider} n'est pas configuré.`);
    const normalizedPhone = phone.replace(/[\s()+-]/g, '');
    if (!/^\d{8,15}$/.test(normalizedPhone)) throw new BadRequestException('Numéro Mobile Money invalide.');
    if (!/^[A-Za-z0-9._:-]{12,120}$/.test(idempotencyKey)) throw new BadRequestException('Clé idempotente invalide.');

    const group = await this.prisma.orderGroup.findUnique({
      where: { id: orderGroupId },
      include: { orders: { orderBy: { id: 'asc' } } },
    });
    if (!group) throw new NotFoundException('Commande groupée introuvable.');
    if (group.customerId !== customerId) throw new NotFoundException('Commande groupée introuvable.');
    if (group.paymentMethod !== 'MOBILE_MONEY' || group.status !== 'PENDING') {
      throw new ConflictException('Cette commande groupée ne peut plus être payée.');
    }
    if (!group.orders.length || group.orders.some(order => order.status !== OrderStatus.PENDING || order.paymentMethod !== 'MOBILE_MONEY')) {
      throw new ConflictException('Toutes les commandes boutique doivent être en attente de paiement Mobile Money.');
    }

    const allocationTotal = group.orders.reduce((sum, order) => sum.add(order.totalAmount), new Prisma.Decimal(0));
    if (allocationTotal.lte(0) || !allocationTotal.equals(group.totalAmount)) {
      throw new ConflictException('Le total des commandes boutiques ne correspond pas au total du checkout.');
    }
    const amount = Number(group.totalAmount.toFixed(0));
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new BadRequestException('Montant du paiement invalide.');

    const transaction = await this.prisma.$transaction(async tx => {
      const existing = await tx.paymentTransaction.findUnique({ where: { idempotencyKey } });
      if (existing) {
        if (existing.orderGroupId !== group.id || existing.orderId !== null ||
            existing.provider !== provider || existing.phone !== normalizedPhone ||
            !existing.amount.equals(new Prisma.Decimal(amount))) {
          throw new ConflictException('Clé idempotente déjà utilisée pour une autre demande de paiement.');
        }
        return tx.paymentTransaction.findUniqueOrThrow({
          where: { id: existing.id }, include: { allocations: true },
        });
      }
      const otherActive = await tx.paymentTransaction.findFirst({
        where: {
          orderGroupId: group.id,
          status: { in: [PaymentTransactionStatus.PENDING, PaymentTransactionStatus.PROCESSING, PaymentTransactionStatus.PAID] },
        },
      });
      if (otherActive) throw new ConflictException('Un paiement existe déjà pour cette commande groupée.');
      const created = await tx.paymentTransaction.create({
        data: {
          orderGroupId: group.id, provider, amount: new Prisma.Decimal(amount),
          phone: normalizedPhone, idempotencyKey, currency: 'XOF',
          allocations: {
            create: group.orders.map(order => ({
              orderId: order.id, amount: new Prisma.Decimal(order.totalAmount), currency: 'XOF',
            })),
          },
        },
      });
      return tx.paymentTransaction.findUniqueOrThrow({
        where: { id: created.id }, include: { allocations: true },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (transaction.status === PaymentTransactionStatus.PAID || transaction.checkoutUrl) return transaction;
    const checkout = await adapter.initiate({
      transactionId: transaction.id, orderGroupId: group.id, amount,
      currency: 'XOF', phone: normalizedPhone,
      callbackUrl: process.env.PAYMENT_WEBHOOK_BASE_URL ?? '',
    });
    return this.prisma.paymentTransaction.update({
      where: { id: transaction.id },
      data: {
        status: PaymentTransactionStatus.PROCESSING,
        providerReference: checkout.providerReference,
        checkoutUrl: checkout.checkoutUrl,
      },
      include: { allocations: true },
    });
  }

  /** Call only after the provider-specific adapter has authenticated the raw webhook. */
  async settleVerifiedEvent(provider: PaymentProvider, event: {
    deduplicationKey: string; externalTransactionId: string; providerReference?: string;
    transactionId: string; amount: number; mobileMoneyFee: number; currency: 'XOF'; paid: boolean;
  }) {
    if (!Number.isSafeInteger(event.amount) || !Number.isSafeInteger(event.mobileMoneyFee) || event.amount < 0 || event.mobileMoneyFee < 0) {
      throw new BadRequestException('Montants du webhook invalides.');
    }
    if (!event.externalTransactionId || !event.deduplicationKey || event.mobileMoneyFee > event.amount) {
      throw new BadRequestException('Identifiants ou frais du webhook invalides.');
    }
    const payloadHash = createHash('sha256').update(JSON.stringify(event)).digest('hex');
    const alreadySeen = await this.prisma.paymentWebhookEvent.findUnique({
      where: { provider_deduplicationKey: { provider, deduplicationKey: event.deduplicationKey } },
    });
    if (alreadySeen) {
      if (alreadySeen.payloadHash !== payloadHash) {
        throw new ConflictException('Identifiant de webhook déjà utilisé avec un contenu différent.');
      }
      return { accepted: true, duplicate: true };
    }

    if (!event.paid) {
      return this.prisma.$transaction(async (tx) => {
        const payment = await tx.paymentTransaction.findUnique({ where: { id: event.transactionId } });
        if (!payment || payment.provider !== provider) throw new NotFoundException('Transaction de paiement introuvable.');
        if (Number(payment.amount.toFixed(0)) !== event.amount || event.currency !== 'XOF') {
          throw new BadRequestException('Le montant ou la devise du webhook ne correspond pas à la transaction.');
        }
        await tx.paymentWebhookEvent.create({
          data: { provider, deduplicationKey: event.deduplicationKey, paymentTransactionId: payment.id, payloadHash },
        });
        await tx.paymentTransaction.updateMany({
          where: { id: payment.id, status: { in: [PaymentTransactionStatus.PENDING, PaymentTransactionStatus.PROCESSING] } },
          data: { status: PaymentTransactionStatus.FAILED, externalTransactionId: event.externalTransactionId },
        });
        await tx.paymentWebhookEvent.update({
          where: { provider_deduplicationKey: { provider, deduplicationKey: event.deduplicationKey } },
          data: { status: 'PROCESSED', processedAt: new Date() },
        });
        return { accepted: true, paid: false };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    }

    const settlement = await this.prisma.$transaction(async (tx) => {
      const payment = await tx.paymentTransaction.findUnique({
        where: { id: event.transactionId },
        include: { order: true, orderGroup: true, allocations: { include: { order: true }, orderBy: { orderId: 'asc' } } },
      });
      if (!payment || payment.provider !== provider) throw new NotFoundException('Transaction de paiement introuvable.');
      if (Number(payment.amount.toFixed(0)) !== event.amount || event.currency !== 'XOF') {
        throw new BadRequestException('Le montant ou la devise du webhook ne correspond pas à la transaction.');
      }

      await tx.paymentWebhookEvent.create({
        data: {
          provider, deduplicationKey: event.deduplicationKey,
          paymentTransactionId: payment.id, payloadHash,
        },
      });

      const changed = await tx.paymentTransaction.updateMany({
        where: { id: payment.id, status: { in: [PaymentTransactionStatus.PENDING, PaymentTransactionStatus.PROCESSING] } },
        data: {
          status: PaymentTransactionStatus.PAID,
          externalTransactionId: event.externalTransactionId,
          providerReference: event.providerReference ?? payment.providerReference,
          mobileMoneyFee: new Prisma.Decimal(event.mobileMoneyFee),
          paidAt: new Date(),
        },
      });
      if (changed.count === 0) {
        await tx.paymentWebhookEvent.update({
          where: { provider_deduplicationKey: { provider, deduplicationKey: event.deduplicationKey } },
          data: { status: 'PROCESSED', processedAt: new Date() },
        });
        return { accepted: true, duplicate: true };
      }

      const order = payment.order;
      if (!order) {
        const group = payment.orderGroup;
        const allocations = payment.allocations;
        if (!group || payment.orderGroupId !== group.id || payment.orderId !== null) {
          throw new BadRequestException('La transaction ne référence ni commande individuelle ni checkout valide.');
        }
        if (group.status !== 'PENDING' || !allocations.length) {
          throw new ConflictException('Le checkout groupé n’est plus payable ou ne possède aucune allocation.');
        }
        const allocatedTotal = allocations.reduce((sum, allocation) => sum.add(allocation.amount), new Prisma.Decimal(0));
        if (!allocatedTotal.equals(payment.amount) || !allocatedTotal.equals(group.totalAmount) ||
            allocations.some(allocation => allocation.order.orderGroupId !== group.id ||
              allocation.order.status !== OrderStatus.PENDING ||
              !allocation.amount.equals(allocation.order.totalAmount) ||
              allocation.currency !== 'XOF' || allocation.order.paymentMethod !== 'MOBILE_MONEY')) {
          throw new ConflictException('Les allocations ne correspondent pas exactement aux commandes du checkout.');
        }
        if (allocations.length !== await tx.order.count({ where: { orderGroupId: group.id } })) {
          throw new ConflictException('Une ou plusieurs commandes du checkout ne sont pas allouées.');
        }

        // Allocate the provider fee proportionally, using largest remainders so
        // the sum of per-order fees always equals the exact provider fee.
        const feeParts = allocations.map(allocation => {
          const exact = event.mobileMoneyFee * Number(allocation.amount) / event.amount;
          const base = Math.floor(exact);
          return { orderId: allocation.orderId, amount: base, remainder: exact - base };
        });
        let feeRemainder = event.mobileMoneyFee - feeParts.reduce((sum, part) => sum + part.amount, 0);
        feeParts.sort((a, b) => b.remainder - a.remainder || a.orderId.localeCompare(b.orderId));
        for (let index = 0; index < feeRemainder; index += 1) feeParts[index].amount += 1;
        const feeByOrder = new Map(feeParts.map(part => [part.orderId, part.amount]));

        const commissionSetting = await tx.platformCommissionSetting.findUnique({ where: { id: 'global' } });
        const commissionRateBps = commissionSetting?.rateBps ?? 1500;
        const journalId = randomUUID();
        const commissions: Array<{ orderId: string; commission: ReturnType<typeof calculateCommission> }> = [];
        for (const allocation of allocations) {
          const child = allocation.order;
          const childFee = feeByOrder.get(child.id) ?? 0;
          const calc = calculateCommission({
            subtotalProducts: Number(child.subtotalProducts.toFixed(0)),
            discountAmount: Number(child.discountAmount.toFixed(0)),
            deliveryFee: Number(child.deliveryFee.toFixed(0)),
            mobileMoneyFee: childFee,
            commissionRateBps,
          });
          if (calc.totalPayment !== Number(allocation.amount.toFixed(0))) {
            throw new ConflictException(`Le montant alloué à la commande ${child.id} ne correspond pas à son total.`);
          }

          const wallet = await tx.merchantWallet.upsert({
            where: { shopId: child.shopId }, create: { shopId: child.shopId }, update: {},
          });
          await tx.orderCommission.create({
            data: {
              orderId: child.id, shopId: child.shopId, commissionRateBps,
              subtotalProducts: child.subtotalProducts, discountAmount: child.discountAmount,
              commissionBase: new Prisma.Decimal(calc.commissionBase), deliveryFee: child.deliveryFee,
              grossPlatformCommission: new Prisma.Decimal(calc.grossPlatformCommission),
              grossMerchantProducts: new Prisma.Decimal(calc.grossMerchantProducts),
              mobileMoneyFee: new Prisma.Decimal(childFee),
              platformFeeShare: new Prisma.Decimal(calc.platformFeeShare),
              merchantFeeShare: new Prisma.Decimal(calc.merchantFeeShare),
              netPlatformAmount: new Prisma.Decimal(calc.netPlatformAmount),
              netMerchantAmount: new Prisma.Decimal(calc.netMerchantAmount),
              heldAt: new Date(),
            },
          });
          await tx.merchantWallet.update({
            where: { id: wallet.id },
            data: { pendingBalance: { increment: new Prisma.Decimal(calc.netMerchantAmount) } },
          });

          const entries = [
            { account: LedgerAccount.MOBILE_MONEY_CLEARING, direction: LedgerDirection.DEBIT, amount: Number(allocation.amount) - childFee, suffix: 'clearing' },
            { account: LedgerAccount.PLATFORM_PENDING, direction: LedgerDirection.CREDIT, amount: calc.netPlatformAmount, suffix: 'platform-pending' },
            { account: LedgerAccount.MERCHANT_PENDING, direction: LedgerDirection.CREDIT, amount: calc.netMerchantAmount, suffix: 'merchant-pending' },
          ];
          for (const entry of entries) {
            if (!entry.amount) continue;
            await tx.ledgerEntry.create({
              data: {
                journalId, shopId: child.shopId, walletId: wallet.id, orderId: child.id,
                paymentTransactionId: payment.id, type: LedgerEntryType.PAYMENT_SETTLEMENT,
                account: entry.account, direction: entry.direction,
                amount: new Prisma.Decimal(entry.amount),
                idempotencyKey: `payment:${payment.id}:order:${child.id}:${entry.suffix}`,
              },
            });
          }
          await tx.order.update({
            where: { id: child.id },
            data: { paidAt: new Date(), paymentReference: event.externalTransactionId, status: OrderStatus.CONFIRMED },
          });
          commissions.push({ orderId: child.id, commission: calc });
        }
        await tx.orderGroup.update({ where: { id: group.id }, data: { status: 'COMPLETED' } });
        await tx.paymentWebhookEvent.update({
          where: { provider_deduplicationKey: { provider, deduplicationKey: event.deduplicationKey } },
          data: { status: 'PROCESSED', processedAt: new Date() },
        });
        return { accepted: true, paid: true, orderGroupId: group.id, commissions };
      }
      if (order.status !== OrderStatus.PENDING) throw new ConflictException('La commande n’est plus en attente de paiement.');

      const commissionSetting = await tx.platformCommissionSetting.findUnique({ where: { id: 'global' } });
      const commissionRateBps = commissionSetting?.rateBps ?? 1500;
      const calc = calculateCommission({
        subtotalProducts: Number(order.subtotalProducts.toFixed(0)),
        discountAmount: Number(order.discountAmount.toFixed(0)),
        deliveryFee: Number(order.deliveryFee.toFixed(0)),
        mobileMoneyFee: event.mobileMoneyFee,
        commissionRateBps,
      });
      if (calc.totalPayment !== event.amount) throw new BadRequestException('Le total payé ne correspond pas au total de la commande.');

      const wallet = await tx.merchantWallet.upsert({
        where: { shopId: order.shopId },
        create: { shopId: order.shopId },
        update: {},
      });

      await tx.orderCommission.create({
        data: {
          orderId: order.id, shopId: order.shopId,
          commissionRateBps,
          subtotalProducts: order.subtotalProducts,
          discountAmount: order.discountAmount,
          commissionBase: new Prisma.Decimal(calc.commissionBase),
          deliveryFee: order.deliveryFee,
          grossPlatformCommission: new Prisma.Decimal(calc.grossPlatformCommission),
          grossMerchantProducts: new Prisma.Decimal(calc.grossMerchantProducts),
          mobileMoneyFee: new Prisma.Decimal(event.mobileMoneyFee),
          platformFeeShare: new Prisma.Decimal(calc.platformFeeShare),
          merchantFeeShare: new Prisma.Decimal(calc.merchantFeeShare),
          netPlatformAmount: new Prisma.Decimal(calc.netPlatformAmount),
          netMerchantAmount: new Prisma.Decimal(calc.netMerchantAmount),
          heldAt: new Date(),
        },
      });

      await tx.merchantWallet.update({
        where: { id: wallet.id },
        data: { pendingBalance: { increment: new Prisma.Decimal(calc.netMerchantAmount) } },
      });

      const journalId = randomUUID();
      const fee = event.mobileMoneyFee;
      const merchantNet = calc.netMerchantAmount;
      const platformNet = calc.netPlatformAmount;
      const entries = [
        { account: LedgerAccount.MOBILE_MONEY_CLEARING, direction: LedgerDirection.DEBIT, amount: event.amount - fee, suffix: 'clearing' },
        { account: LedgerAccount.PLATFORM_PENDING, direction: LedgerDirection.CREDIT, amount: platformNet, suffix: 'platform-pending' },
        { account: LedgerAccount.MERCHANT_PENDING, direction: LedgerDirection.CREDIT, amount: merchantNet, suffix: 'merchant-pending' },
      ];
      for (const entry of entries) {
        if (!entry.amount) continue;
        await tx.ledgerEntry.create({
          data: {
            journalId, shopId: order.shopId, walletId: wallet.id, orderId: order.id,
            paymentTransactionId: payment.id, type: LedgerEntryType.PAYMENT_SETTLEMENT,
            account: entry.account, direction: entry.direction,
            amount: new Prisma.Decimal(entry.amount),
            idempotencyKey: `payment:${payment.id}:${entry.suffix}`,
          },
        });
      }

      await tx.order.update({
        where: { id: order.id },
        data: { paidAt: new Date(), status: OrderStatus.CONFIRMED },
      });
      await tx.paymentWebhookEvent.update({
        where: { provider_deduplicationKey: { provider, deduplicationKey: event.deduplicationKey } },
        data: { status: 'PROCESSED', processedAt: new Date() },
      });
      return { accepted: true, paid: true, commission: calc };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (settlement.paid) {
      const paymentRecord = await this.prisma.paymentTransaction.findUnique({
        where: { id: event.transactionId }, select: { orderId: true, orderGroupId: true },
      });
      if (paymentRecord?.orderId) {
        const paidOrder = await this.prisma.order.findUnique({
          where: { id: paymentRecord.orderId }, select: { id: true, shopId: true },
        });
        try { await this.ordersService?.suggestDriverForOrder(paymentRecord.orderId); } catch { /* Payment settlement is already committed; manual assignment remains available. */ }
        if (paidOrder) await notifyShopMembers(this.prisma, paidOrder.shopId, PERMISSIONS.wallets.view_transactions, {
          type: 'PAYMENT_CONFIRMED', title: 'Paiement confirmé',
          message: `Le paiement de la commande ${paidOrder.id.slice(0, 8)} a été confirmé.`, link: '/orders',
        });
      } else if (paymentRecord?.orderGroupId) {
        const children = await this.prisma.order.findMany({
          where: { orderGroupId: paymentRecord.orderGroupId }, select: { id: true, shopId: true },
        });
        for (const child of children) {
          try { await this.ordersService?.suggestDriverForOrder(child.id); } catch { /* Keep the committed payment successful; admins can assign manually. */ }
        }
        for (const child of children) await notifyShopMembers(this.prisma, child.shopId, PERMISSIONS.wallets.view_transactions, {
          type: 'PAYMENT_CONFIRMED', title: 'Paiement confirmé',
          message: `Le paiement de la commande ${child.id.slice(0, 8)} a été confirmé.`, link: '/orders',
        });
      }
    }
    return settlement;
  }

  async listAdminTransactions(input: {
    page?: number; limit?: number; status?: PaymentTransactionStatus;
    provider?: PaymentProvider; from?: Date; to?: Date; search?: string;
  }) {
    const page = Math.max(1, Math.floor(input.page ?? 1));
    const limit = Math.min(100, Math.max(1, Math.floor(input.limit ?? 20)));
    const where: Prisma.PaymentTransactionWhereInput = {
      ...(input.status ? { status: input.status } : {}),
      ...(input.provider ? { provider: input.provider } : {}),
      ...(input.from || input.to ? { createdAt: {
        ...(input.from ? { gte: input.from } : {}),
        ...(input.to ? { lte: input.to } : {}),
      } } : {}),
      ...(input.search ? { OR: [
        { id: { contains: input.search, mode: 'insensitive' } },
        { phone: { contains: input.search, mode: 'insensitive' } },
        { providerReference: { contains: input.search, mode: 'insensitive' } },
        { externalTransactionId: { contains: input.search, mode: 'insensitive' } },
        { order: { id: { contains: input.search, mode: 'insensitive' } } },
        { order: { customer: { name: { contains: input.search, mode: 'insensitive' } } } },
        { order: { shop: { name: { contains: input.search, mode: 'insensitive' } } } },
      ] } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.paymentTransaction.findMany({
        where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit,
        select: {
          id: true, orderId: true, provider: true, status: true, amount: true,
          mobileMoneyFee: true, currency: true, phone: true, providerReference: true,
          externalTransactionId: true, paidAt: true, createdAt: true, updatedAt: true,
          order: { select: {
            id: true, status: true, totalAmount: true,
            customer: { select: { id: true, name: true, phone: true } },
            shop: { select: { id: true, name: true } },
          } },
        },
      }),
      this.prisma.paymentTransaction.count({ where }),
    ]);
    return { items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }

  async getAdminDashboard(days = 30) {
    const safeDays = Math.min(365, Math.max(1, Math.floor(days)));
    const from = new Date();
    from.setDate(from.getDate() - safeDays);
    const where = { createdAt: { gte: from } };
    const [total, paid, pending, processing, failed, cancelled, paidAggregate, providerVolumes] =
      await Promise.all([
        this.prisma.paymentTransaction.count({ where }),
        this.prisma.paymentTransaction.count({ where: { ...where, status: PaymentTransactionStatus.PAID } }),
        this.prisma.paymentTransaction.count({ where: { ...where, status: PaymentTransactionStatus.PENDING } }),
        this.prisma.paymentTransaction.count({ where: { ...where, status: PaymentTransactionStatus.PROCESSING } }),
        this.prisma.paymentTransaction.count({ where: { ...where, status: PaymentTransactionStatus.FAILED } }),
        this.prisma.paymentTransaction.count({ where: { ...where, status: PaymentTransactionStatus.CANCELLED } }),
        this.prisma.paymentTransaction.aggregate({
          where: { ...where, status: PaymentTransactionStatus.PAID },
          _sum: { amount: true, mobileMoneyFee: true },
        }),
        this.prisma.paymentTransaction.groupBy({
          by: ['provider'], where: { ...where, status: PaymentTransactionStatus.PAID },
          _sum: { amount: true }, _count: { _all: true },
        }),
      ]);
    return {
      periodDays: safeDays, total, paid, pending, processing, failed, cancelled,
      paidAmount: paidAggregate._sum.amount ?? 0,
      mobileMoneyFees: paidAggregate._sum.mobileMoneyFee ?? 0,
      providerVolumes,
    };
  }

  async getAdminTransaction(id: string) {
    const transaction = await this.prisma.paymentTransaction.findUnique({
      where: { id },
      include: {
        order: {
          select: {
            id: true, status: true, totalAmount: true, createdAt: true, paidAt: true,
            customer: { select: { id: true, name: true, phone: true } },
            shop: { select: { id: true, name: true, shopPhone: true } },
          },
        },
        refunds: { orderBy: { createdAt: 'desc' } },
        webhookEvents: { orderBy: { receivedAt: 'desc' }, select: {
          id: true, provider: true, status: true, receivedAt: true, processedAt: true,
        } },
        ledgerEntries: { orderBy: { createdAt: 'asc' }, select: {
          id: true, journalId: true, type: true, account: true, direction: true,
          amount: true, currency: true, idempotencyKey: true, createdAt: true,
        } },
      },
    });
    if (!transaction) throw new NotFoundException('Transaction de paiement introuvable.');
    return transaction;
  }

}
