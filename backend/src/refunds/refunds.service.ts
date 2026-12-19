import {
  BadRequestException, ConflictException, Inject, Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  CommissionStatus, LedgerAccount, LedgerDirection, LedgerEntryType,
  OrderStatus, PaymentRefundStatus, PaymentTransactionStatus, Prisma,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PAYMENT_ADAPTERS, PaymentProviderAdapter } from '../payments/payment-provider.port';
import { allocateRefund } from './refund-allocation';

@Injectable()
export class RefundsService {
  private readonly adapters: Map<string, PaymentProviderAdapter>;
  constructor(
    private readonly prisma: PrismaService,
    @Inject(PAYMENT_ADAPTERS) adapters: PaymentProviderAdapter[],
  ) {
    this.adapters = new Map(adapters.map((adapter) => [adapter.provider, adapter]));
  }

  async refund(input: {
    orderId: string; productAmount: number; deliveryAmount: number;
    reason?: string; idempotencyKey: string; requestedById: string;
  }) {
    for (const amount of [input.productAmount, input.deliveryAmount]) {
      if (!Number.isSafeInteger(amount) || amount < 0) {
        throw new BadRequestException('Les montants doivent être des entiers FCFA positifs ou nuls.');
      }
    }
    const amount = input.productAmount + input.deliveryAmount;
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new BadRequestException('Le montant total du remboursement doit être positif.');
    }

    const previous = await this.prisma.paymentRefund.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (previous) {
      if (previous.orderId !== input.orderId ||
          Number(previous.productAmount.toFixed(0)) !== input.productAmount ||
          Number(previous.deliveryAmount.toFixed(0)) !== input.deliveryAmount) {
        throw new ConflictException('Clé idempotente déjà utilisée pour un autre remboursement.');
      }
      return previous;
    }

    // Fail closed before reserving anything if no real provider adapter is configured.
    const candidate = await this.prisma.paymentTransaction.findFirst({
      where: { orderId: input.orderId, status: { in: [PaymentTransactionStatus.PAID, PaymentTransactionStatus.PARTIALLY_REFUNDED] } },
      select: { provider: true, externalTransactionId: true },
    });
    if (!candidate || !candidate.externalTransactionId) {
      throw new ConflictException('Aucun paiement Mobile Money confirmé et rapproché pour cette commande.');
    }
    const adapter = this.adapters.get(candidate.provider);
    if (!adapter) throw new ServiceUnavailableException('Le connecteur de remboursement Mobile Money n’est pas configuré.');

    // PROCESSING reservations count toward the ceiling and prevent parallel over-refunds.
    const reservation = await this.prisma.$transaction(async (tx) => {
      const payment = await tx.paymentTransaction.findFirst({
        where: {
          orderId: input.orderId,
          status: { in: [PaymentTransactionStatus.PAID, PaymentTransactionStatus.PARTIALLY_REFUNDED] },
        },
        include: { order: { include: { commission: true } } },
      });
      if (!payment || !payment.externalTransactionId || payment.provider !== candidate.provider) {
        throw new ConflictException('Le paiement a changé. Rechargez la commande.');
      }
      if (!payment.order) throw new BadRequestException('Le remboursement de cette transaction parent doit être traité via les allocations du groupe.');
      const commission = payment.order.commission;
      if (!commission || !([CommissionStatus.HELD, CommissionStatus.EARNED, CommissionStatus.ADJUSTED] as CommissionStatus[]).includes(commission.status)) {
        throw new ConflictException('Les données de commission ne permettent pas un remboursement.');
      }
      const reserved = await tx.paymentRefund.aggregate({
        where: { paymentTransactionId: payment.id, status: { in: [PaymentRefundStatus.PROCESSING, PaymentRefundStatus.SUCCEEDED] } },
        _sum: { amount: true, productAmount: true, deliveryAmount: true },
      });
      const alreadyProduct = Number((reserved._sum.productAmount ?? new Prisma.Decimal(0)).toFixed(0));
      const alreadyDelivery = Number((reserved._sum.deliveryAmount ?? new Prisma.Decimal(0)).toFixed(0));
      const alreadyTotal = Number((reserved._sum.amount ?? new Prisma.Decimal(0)).toFixed(0));
      const commissionBase = Number(commission.commissionBase.toFixed(0));
      const deliveryFee = Number(commission.deliveryFee.toFixed(0));
      if (alreadyDelivery + input.deliveryAmount > deliveryFee) {
        throw new ConflictException('Le remboursement de livraison dépasse les frais initiaux.');
      }
      if (alreadyProduct + input.productAmount > commissionBase) {
        throw new ConflictException('Le remboursement des produits dépasse le montant initial.');
      }
      if (alreadyTotal + amount > Number(payment.amount.toFixed(0))) {
        throw new ConflictException('Le remboursement dépasse le montant payé.');
      }
      const allocation = allocateRefund({
        productRefund: input.productAmount,
        deliveryRefund: input.deliveryAmount,
        commissionBase,
        grossPlatformCommission: Number(commission.grossPlatformCommission.toFixed(0)),
        alreadyRefundedProduct: alreadyProduct,
      });
      const merchantRefund = allocation.merchantProductRefund + allocation.merchantDeliveryRefund;
      if (commission.status === CommissionStatus.HELD) {
        const wallet = await tx.merchantWallet.findUnique({ where: { shopId: commission.shopId } });
        if (!wallet || wallet.pendingBalance.lessThan(merchantRefund)) {
          throw new ConflictException('Le solde commerçant en séquestre est insuffisant pour ce remboursement.');
        }
      }
      const refund = await tx.paymentRefund.create({
        data: {
          orderId: input.orderId, paymentTransactionId: payment.id,
          amount: new Prisma.Decimal(amount),
          productAmount: new Prisma.Decimal(input.productAmount),
          deliveryAmount: new Prisma.Decimal(input.deliveryAmount),
          platformProductAmount: new Prisma.Decimal(allocation.platformProductRefund),
          merchantProductAmount: new Prisma.Decimal(allocation.merchantProductRefund),
          merchantDeliveryAmount: new Prisma.Decimal(allocation.merchantDeliveryRefund),
          status: PaymentRefundStatus.PROCESSING, idempotencyKey: input.idempotencyKey,
          reason: input.reason?.trim().slice(0, 500) || null,
        },
      });
      return { refund, payment };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    let providerResult: { externalRefundId: string };
    try {
      providerResult = await adapter.refund({
        externalTransactionId: reservation.payment.externalTransactionId!,
        amount, idempotencyKey: input.idempotencyKey,
      });
      if (!providerResult?.externalRefundId) throw new Error('Référence fournisseur absente.');
    } catch {
      // A timeout can hide a successful provider-side refund. Never mark FAILED
      // or retry with a different key until the provider is reconciled.
      throw new ServiceUnavailableException(
        'Résultat fournisseur incertain. La demande reste en traitement et doit être rapprochée avant toute nouvelle tentative.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.paymentRefund.findUniqueOrThrow({ where: { id: reservation.refund.id } });
      if (current.status === PaymentRefundStatus.SUCCEEDED) return current;
      if (current.status !== PaymentRefundStatus.PROCESSING) {
        throw new ConflictException('Cette demande de remboursement n’est plus en traitement.');
      }
      const commission = await tx.orderCommission.findUniqueOrThrow({ where: { orderId: input.orderId } });
      const wallet = await tx.merchantWallet.findUnique({ where: { shopId: commission.shopId } });
      if (!wallet) throw new ConflictException('Portefeuille commerçant introuvable.');

      const platformRefund = current.platformProductAmount;
      const merchantRefund = current.merchantProductAmount.add(current.merchantDeliveryAmount);
      const held = commission.status === CommissionStatus.HELD;
      const platformAccount = held ? LedgerAccount.PLATFORM_PENDING : LedgerAccount.PLATFORM_EARNED;
      const merchantAccount = held ? LedgerAccount.MERCHANT_PENDING : LedgerAccount.MERCHANT_AVAILABLE;
      const merchantBalance = held ? wallet.pendingBalance : wallet.availableBalance;
      const merchantFromBalance = Prisma.Decimal.min(merchantBalance, merchantRefund);
      const merchantDebt = merchantRefund.sub(merchantFromBalance);
      if (held && merchantDebt.greaterThan(0)) {
        throw new ConflictException('Le séquestre commerçant a changé. Rapprochement manuel requis.');
      }
      await tx.merchantWallet.update({
        where: { id: wallet.id },
        data: held
          ? { pendingBalance: { decrement: merchantRefund } }
          : { availableBalance: { decrement: merchantFromBalance }, debtBalance: { increment: merchantDebt } },
      });

      const entries: Array<{ account: LedgerAccount; direction: LedgerDirection; amount: Prisma.Decimal }> = [
        { account: LedgerAccount.MOBILE_MONEY_CLEARING, direction: LedgerDirection.CREDIT, amount: current.amount },
        ...(platformRefund.greaterThan(0) ? [{ account: platformAccount, direction: LedgerDirection.DEBIT, amount: platformRefund }] : []),
        ...(merchantFromBalance.greaterThan(0) ? [{ account: merchantAccount, direction: LedgerDirection.DEBIT, amount: merchantFromBalance }] : []),
        ...(merchantDebt.greaterThan(0) ? [{ account: LedgerAccount.CUSTOMER_REFUND, direction: LedgerDirection.DEBIT, amount: merchantDebt }] : []),
      ];
      const debits = entries.filter((entry) => entry.direction === LedgerDirection.DEBIT)
        .reduce((sum, entry) => sum.add(entry.amount), new Prisma.Decimal(0));
      if (!debits.equals(current.amount)) throw new ConflictException('Allocation comptable déséquilibrée.');

      const journalId = `refund:${current.id}`;
      for (const entry of entries) {
        if (entry.amount.isZero()) continue;
        await tx.ledgerEntry.create({
          data: {
            journalId, walletId: wallet.id, shopId: commission.shopId,
            orderId: input.orderId, paymentTransactionId: reservation.payment.id,
            paymentRefundId: current.id, type: LedgerEntryType.REFUND,
            account: entry.account, direction: entry.direction, amount: entry.amount,
            idempotencyKey: `refund:${current.id}:${entry.account}:${entry.direction}`,
            metadata: { requestedById: input.requestedById },
          },
        });
      }

      const refundedProduct = commission.refundedProductAmount.add(current.productAmount);
      const refundedDelivery = commission.refundedDeliveryAmount.add(current.deliveryAmount);
      const fullyRefunded = refundedProduct.greaterThanOrEqualTo(commission.commissionBase) &&
        refundedDelivery.greaterThanOrEqualTo(commission.deliveryFee);
      await tx.orderCommission.update({
        where: { id: commission.id },
        data: {
          refundedProductAmount: refundedProduct,
          refundedDeliveryAmount: refundedDelivery,
          ...(fullyRefunded ? { status: CommissionStatus.ADJUSTED } : {}),
        },
      });
      const updated = await tx.paymentRefund.update({
        where: { id: current.id },
        data: { status: PaymentRefundStatus.SUCCEEDED, externalRefundId: providerResult.externalRefundId, processedAt: new Date() },
      });
      const allRefunds = await tx.paymentRefund.aggregate({
        where: { paymentTransactionId: reservation.payment.id, status: PaymentRefundStatus.SUCCEEDED },
        _sum: { amount: true },
      });
      const totalRefunded = allRefunds._sum.amount ?? new Prisma.Decimal(0);
      const paymentFullyRefunded = totalRefunded.greaterThanOrEqualTo(reservation.payment.amount);
      await tx.paymentTransaction.update({
        where: { id: reservation.payment.id },
        data: { status: paymentFullyRefunded ? PaymentTransactionStatus.REFUNDED : PaymentTransactionStatus.PARTIALLY_REFUNDED },
      });
      await tx.order.update({
        where: { id: input.orderId },
        data: {
          status: fullyRefunded ? OrderStatus.REFUNDED : OrderStatus.PARTIALLY_REFUNDED,
          ...(fullyRefunded ? { refundedAt: new Date() } : {}),
        },
      });
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  /**
   * COD refunds are recorded only after the cash was remitted to SuguBa.
   * This path never creates or impersonates a Mobile Money transaction.
   */
  async refundCod(input: {
    orderId: string; productAmount: number; deliveryAmount: number;
    reason: string; reference: string; idempotencyKey: string; requestedById: string;
  }) {
    for (const value of [input.productAmount, input.deliveryAmount]) {
      if (!Number.isSafeInteger(value) || value < 0) {
        throw new BadRequestException('Les montants doivent être des entiers FCFA positifs ou nuls.');
      }
    }
    const amount = input.productAmount + input.deliveryAmount;
    const reference = input.reference.trim();
    const reason = input.reason.trim();
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new BadRequestException('Le montant total du remboursement doit être positif.');
    }
    if (reference.length < 4 || reference.length > 120 || reason.length < 5 || reason.length > 500) {
      throw new BadRequestException('Une référence justificative et un motif (5 caractères minimum) sont obligatoires.');
    }

    return this.prisma.$transaction(async (tx) => {
      const previous = await tx.codRefund.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (previous) {
        if (previous.orderId !== input.orderId ||
            Number(previous.productAmount.toFixed(0)) !== input.productAmount ||
            Number(previous.deliveryAmount.toFixed(0)) !== input.deliveryAmount ||
            previous.reference !== reference || previous.reason !== reason) {
          throw new ConflictException('Clé idempotente déjà utilisée pour un autre remboursement COD.');
        }
        return previous;
      }

      const order = await tx.order.findUnique({
        where: { id: input.orderId },
        include: { commission: true, cashCollection: true },
      });
      if (!order || order.paymentMethod !== 'CASH_ON_DELIVERY' || !order.paidAt ||
          order.cashCollection?.status !== 'REMITTED' || !order.commission) {
        throw new ConflictException('Seule une commande COD intégralement remise et rapprochée peut être remboursée.');
      }
      if (order.status !== OrderStatus.DELIVERED && order.status !== OrderStatus.PARTIALLY_REFUNDED) {
        throw new ConflictException('Le statut de la commande ne permet pas un remboursement COD.');
      }
      const commission = order.commission;
      if (commission.status !== CommissionStatus.EARNED && commission.status !== CommissionStatus.ADJUSTED) {
        throw new ConflictException('La commission COD doit être comptabilisée avant le remboursement.');
      }

      const prior = await tx.codRefund.aggregate({
        where: { orderId: order.id },
        _sum: { amount: true, productAmount: true, deliveryAmount: true },
      });
      const alreadyProduct = Number((prior._sum.productAmount ?? new Prisma.Decimal(0)).toFixed(0));
      const alreadyDelivery = Number((prior._sum.deliveryAmount ?? new Prisma.Decimal(0)).toFixed(0));
      const alreadyTotal = Number((prior._sum.amount ?? new Prisma.Decimal(0)).toFixed(0));
      const commissionBase = Number(commission.commissionBase.toFixed(0));
      const deliveryFee = Number(commission.deliveryFee.toFixed(0));
      if (alreadyProduct + input.productAmount > commissionBase ||
          alreadyDelivery + input.deliveryAmount > deliveryFee ||
          alreadyTotal + amount > Number(order.totalAmount.toFixed(0))) {
        throw new ConflictException('Le remboursement dépasse le solde remboursable de cette commande.');
      }

      const allocation = allocateRefund({
        productRefund: input.productAmount,
        deliveryRefund: input.deliveryAmount,
        commissionBase,
        grossPlatformCommission: Number(commission.grossPlatformCommission.toFixed(0)),
        alreadyRefundedProduct: alreadyProduct,
      });
      const merchantRefund = allocation.merchantProductRefund + allocation.merchantDeliveryRefund;
      const platformRefund = allocation.platformProductRefund;
      if (platformRefund + merchantRefund !== amount) {
        throw new ConflictException('Allocation du remboursement COD déséquilibrée.');
      }

      const wallet = await tx.merchantWallet.findUnique({ where: { shopId: commission.shopId } });
      if (!wallet) throw new ConflictException('Portefeuille commerçant introuvable.');
      const merchantFromBalance = Prisma.Decimal.min(wallet.availableBalance, new Prisma.Decimal(merchantRefund));
      const merchantDebt = new Prisma.Decimal(merchantRefund).sub(merchantFromBalance);
      const refund = await tx.codRefund.create({
        data: {
          orderId: order.id, amount: new Prisma.Decimal(amount),
          productAmount: new Prisma.Decimal(input.productAmount),
          deliveryAmount: new Prisma.Decimal(input.deliveryAmount),
          platformProductAmount: new Prisma.Decimal(platformRefund),
          merchantProductAmount: new Prisma.Decimal(allocation.merchantProductRefund),
          merchantDeliveryAmount: new Prisma.Decimal(allocation.merchantDeliveryRefund),
          reference, reason, idempotencyKey: input.idempotencyKey,
          recordedById: input.requestedById,
        },
      });

      await tx.merchantWallet.update({
        where: { id: wallet.id },
        data: {
          availableBalance: { decrement: merchantFromBalance },
          ...(merchantDebt.greaterThan(0) ? { debtBalance: { increment: merchantDebt } } : {}),
        },
      });
      const journalId = `cod-refund:${refund.id}`;
      const entries: Array<{ account: LedgerAccount; direction: LedgerDirection; amount: Prisma.Decimal }> = [
        { account: LedgerAccount.CASH_BANK, direction: LedgerDirection.CREDIT, amount: new Prisma.Decimal(amount) },
        ...(platformRefund > 0 ? [{ account: LedgerAccount.PLATFORM_EARNED, direction: LedgerDirection.DEBIT, amount: new Prisma.Decimal(platformRefund) }] : []),
        ...(merchantFromBalance.greaterThan(0) ? [{ account: LedgerAccount.MERCHANT_AVAILABLE, direction: LedgerDirection.DEBIT, amount: merchantFromBalance }] : []),
        ...(merchantDebt.greaterThan(0) ? [{ account: LedgerAccount.CUSTOMER_REFUND, direction: LedgerDirection.DEBIT, amount: merchantDebt }] : []),
      ];
      const debits = entries.filter((entry) => entry.direction === LedgerDirection.DEBIT)
        .reduce((sum, entry) => sum.add(entry.amount), new Prisma.Decimal(0));
      if (!debits.equals(new Prisma.Decimal(amount))) {
        throw new ConflictException('Écriture comptable COD déséquilibrée.');
      }
      for (const entry of entries) {
        if (entry.amount.isZero()) continue;
        await tx.ledgerEntry.create({
          data: {
            journalId, walletId: wallet.id, shopId: commission.shopId,
            orderId: order.id, codRefundId: refund.id,
            type: LedgerEntryType.REFUND, account: entry.account,
            direction: entry.direction, amount: entry.amount,
            idempotencyKey: `cod-refund:${refund.id}:${entry.account}:${entry.direction}`,
            metadata: { requestedById: input.requestedById, reference, reason, channel: 'COD_CASH' },
          },
        });
      }

      const refundedProduct = commission.refundedProductAmount.add(refund.productAmount);
      const refundedDelivery = commission.refundedDeliveryAmount.add(refund.deliveryAmount);
      const fullyRefunded = refundedProduct.greaterThanOrEqualTo(commissionBase) &&
        refundedDelivery.greaterThanOrEqualTo(deliveryFee);
      await tx.orderCommission.update({
        where: { id: commission.id },
        data: {
          refundedProductAmount: refundedProduct,
          refundedDeliveryAmount: refundedDelivery,
          ...(fullyRefunded ? { status: CommissionStatus.ADJUSTED } : {}),
        },
      });
      const updated = await tx.order.updateMany({
        where: { id: order.id, paymentMethod: 'CASH_ON_DELIVERY', paidAt: { not: null },
          status: { in: [OrderStatus.DELIVERED, OrderStatus.PARTIALLY_REFUNDED] } },
        data: {
          status: fullyRefunded ? OrderStatus.REFUNDED : OrderStatus.PARTIALLY_REFUNDED,
          ...(fullyRefunded ? { refundedAt: new Date() } : {}),
        },
      });
      if (updated.count !== 1) throw new ConflictException('La commande a changé pendant le remboursement.');
      await tx.orderAudit.create({
        data: {
          orderId: order.id, actorId: input.requestedById, action: 'COD_REFUND_CONFIRMED',
          fromStatus: order.status,
          toStatus: fullyRefunded ? OrderStatus.REFUNDED : OrderStatus.PARTIALLY_REFUNDED,
          reason,
          details: { codRefundId: refund.id, amount, currency: 'XOF', reference },
        },
      });
      return refund;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

}
