import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { RefundsService } from '../src/refunds/refunds.service';
import { PrismaService } from '../src/prisma/prisma.service';

describe('COD refunds', () => {
  const admin = { id: 'admin-1', phone: null, role: Role.ADMIN };
  const makeService = (tx: Record<string, any>) => {
    const prisma = { $transaction: jest.fn((callback, options) => callback(tx)) };
    return { service: new RefundsService(prisma as unknown as PrismaService, []), prisma };
  };

  it('rejects fractional, negative and zero refund amounts before opening a transaction', async () => {
    const { service, prisma } = makeService({});
    await expect(service.refundCod({
      orderId: 'order-1', productAmount: 10.5, deliveryAmount: 0,
      reason: 'Remboursement client', reference: 'REF-1001',
      idempotencyKey: 'cod-refund-key-001', requestedById: admin.id,
    })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.refundCod({
      orderId: 'order-1', productAmount: -1, deliveryAmount: 0,
      reason: 'Remboursement client', reference: 'REF-1001',
      idempotencyKey: 'cod-refund-key-001', requestedById: admin.id,
    })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.refundCod({
      orderId: 'order-1', productAmount: 0, deliveryAmount: 0,
      reason: 'Remboursement client', reference: 'REF-1001',
      idempotencyKey: 'cod-refund-key-001', requestedById: admin.id,
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('requires a traceable reference and a sufficiently detailed reason', async () => {
    const { service, prisma } = makeService({});
    await expect(service.refundCod({
      orderId: 'order-1', productAmount: 0, deliveryAmount: 500,
      reason: 'Non', reference: 'R1',
      idempotencyKey: 'cod-refund-key-001', requestedById: admin.id,
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('returns the previous refund for an identical idempotency key and payload', async () => {
    const previous = {
      id: 'cod-refund-1', orderId: 'order-1',
      productAmount: new Prisma.Decimal(1000),
      deliveryAmount: new Prisma.Decimal(0),
      reference: 'REF-1001',
      reason: 'Article retourné',
    };
    const tx = { codRefund: { findUnique: jest.fn().mockResolvedValue(previous) } };
    const { service, prisma } = makeService(tx);

    await expect(service.refundCod({
      orderId: 'order-1', productAmount: 1000, deliveryAmount: 0,
      reason: 'Article retourné', reference: 'REF-1001',
      idempotencyKey: 'cod-refund-key-001', requestedById: admin.id,
    })).resolves.toBe(previous);
    expect(tx.codRefund.findUnique).toHaveBeenCalledWith({
      where: { idempotencyKey: 'cod-refund-key-001' },
    });
    expect(prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  });

  it('rejects reuse of an idempotency key with a different refund payload', async () => {
    const previous = {
      id: 'cod-refund-1', orderId: 'order-1',
      productAmount: new Prisma.Decimal(1000),
      deliveryAmount: new Prisma.Decimal(0),
      reference: 'REF-1001',
    };
    const tx = { codRefund: { findUnique: jest.fn().mockResolvedValue(previous) } };
    const { service } = makeService(tx);

    await expect(service.refundCod({
      orderId: 'order-1', productAmount: 1500, deliveryAmount: 0,
      reason: 'Article retourné', reference: 'REF-1001',
      idempotencyKey: 'cod-refund-key-001', requestedById: admin.id,
    })).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects COD refunds before looking up commission or wallet when the order is not remitted', async () => {
    const tx = {
      codRefund: { findUnique: jest.fn().mockResolvedValue(null) },
      order: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'order-1', paymentMethod: 'CASH_ON_DELIVERY', paidAt: null,
          cashCollection: { status: 'VERIFIED' }, commission: {},
        }),
      },
      merchantWallet: { findUnique: jest.fn() },
    };
    const { service } = makeService(tx);

    await expect(service.refundCod({
      orderId: 'order-1', productAmount: 1000, deliveryAmount: 0,
      reason: 'Article retourné', reference: 'REF-1001',
      idempotencyKey: 'cod-refund-key-001', requestedById: admin.id,
    })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.merchantWallet.findUnique).not.toHaveBeenCalled();
  });

  it('rejects an amount exceeding the original refundable product or delivery balance', async () => {
    const tx = {
      codRefund: {
        findUnique: jest.fn().mockResolvedValue(null),
        aggregate: jest.fn().mockResolvedValue({
          _sum: { amount: new Prisma.Decimal(0), productAmount: new Prisma.Decimal(0), deliveryAmount: new Prisma.Decimal(0) },
        }),
      },
      order: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'order-1', paymentMethod: 'CASH_ON_DELIVERY',
          paidAt: new Date(), totalAmount: new Prisma.Decimal(5000),
          status: 'DELIVERED',
          cashCollection: { status: 'REMITTED' },
          commission: {
            status: 'EARNED', commissionBase: new Prisma.Decimal(4000),
            deliveryFee: new Prisma.Decimal(1000),
            grossPlatformCommission: new Prisma.Decimal(600),
            refundedProductAmount: new Prisma.Decimal(0),
            refundedDeliveryAmount: new Prisma.Decimal(0), shopId: 'shop-1',
          },
        }),
      },
      merchantWallet: { findUnique: jest.fn() },
    };
    const { service } = makeService(tx);

    await expect(service.refundCod({
      orderId: 'order-1', productAmount: 4001, deliveryAmount: 0,
      reason: 'Article retourné', reference: 'REF-1001',
      idempotencyKey: 'cod-refund-key-001', requestedById: admin.id,
    })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.merchantWallet.findUnique).not.toHaveBeenCalled();
  });

  it('records a successful COD refund, debits the merchant wallet and books any merchant debt', async () => {
    const refund = {
      id: 'cod-refund-2', orderId: 'order-1',
      amount: new Prisma.Decimal(1000),
      productAmount: new Prisma.Decimal(1000),
      deliveryAmount: new Prisma.Decimal(0),
      platformProductAmount: new Prisma.Decimal(150),
      merchantProductAmount: new Prisma.Decimal(850),
      merchantDeliveryAmount: new Prisma.Decimal(0),
    };
    const commission = {
      id: 'commission-1', shopId: 'shop-1', status: 'EARNED',
      commissionBase: new Prisma.Decimal(4000),
      deliveryFee: new Prisma.Decimal(1000),
      grossPlatformCommission: new Prisma.Decimal(600),
      refundedProductAmount: new Prisma.Decimal(0),
      refundedDeliveryAmount: new Prisma.Decimal(0),
    };
    const wallet = {
      id: 'wallet-1', availableBalance: new Prisma.Decimal(500),
      debtBalance: new Prisma.Decimal(0),
    };
    const tx = {
      codRefund: {
        findUnique: jest.fn().mockResolvedValue(null),
        aggregate: jest.fn().mockResolvedValue({
          _sum: { amount: new Prisma.Decimal(0), productAmount: new Prisma.Decimal(0), deliveryAmount: new Prisma.Decimal(0) },
        }),
        create: jest.fn().mockResolvedValue(refund),
      },
      order: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'order-1', paymentMethod: 'CASH_ON_DELIVERY',
          paidAt: new Date(), totalAmount: new Prisma.Decimal(5000),
          status: 'DELIVERED', cashCollection: { status: 'REMITTED' }, commission,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      merchantWallet: {
        findUnique: jest.fn().mockResolvedValue(wallet),
        update: jest.fn().mockResolvedValue({}),
      },
      ledgerEntry: { create: jest.fn().mockResolvedValue({}) },
      orderCommission: { update: jest.fn().mockResolvedValue({}) },
      orderAudit: { create: jest.fn().mockResolvedValue({}) },
    };
    const { service } = makeService(tx);

    await expect(service.refundCod({
      orderId: 'order-1', productAmount: 1000, deliveryAmount: 0,
      reason: 'Article retourné par le client', reference: 'REF-1002',
      idempotencyKey: 'cod-refund-key-002', requestedById: admin.id,
    })).resolves.toBe(refund);

    expect(tx.merchantWallet.update).toHaveBeenCalledWith({
      where: { id: 'wallet-1' },
      data: {
        availableBalance: { decrement: new Prisma.Decimal(500) },
        debtBalance: { increment: new Prisma.Decimal(350) },
      },
    });
    const ledger = tx.ledgerEntry.create.mock.calls.map(([call]) => call.data);
    expect(ledger).toHaveLength(4);
    expect(ledger).toEqual(expect.arrayContaining([
      expect.objectContaining({ account: 'CASH_BANK', direction: 'CREDIT', amount: new Prisma.Decimal(1000) }),
      expect.objectContaining({ account: 'PLATFORM_EARNED', direction: 'DEBIT', amount: new Prisma.Decimal(150) }),
      expect.objectContaining({ account: 'MERCHANT_AVAILABLE', direction: 'DEBIT', amount: new Prisma.Decimal(500) }),
      expect.objectContaining({ account: 'CUSTOMER_REFUND', direction: 'DEBIT', amount: new Prisma.Decimal(350) }),
    ]));
    const debitTotal = ledger
      .filter((entry) => entry.direction === 'DEBIT')
      .reduce((sum, entry) => sum.add(entry.amount), new Prisma.Decimal(0));
    expect(debitTotal.equals(new Prisma.Decimal(1000))).toBe(true);
    expect(tx.orderCommission.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'commission-1' },
      data: {
        refundedProductAmount: new Prisma.Decimal(1000),
        refundedDeliveryAmount: new Prisma.Decimal(0),
      },
    }));
    expect(tx.order.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'order-1' }),
      data: { status: 'PARTIALLY_REFUNDED' },
    }));
    expect(tx.orderAudit.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'COD_REFUND_CONFIRMED', toStatus: 'PARTIALLY_REFUNDED' }),
    }));
  });


  it('marks the order and commission fully refunded when all products and delivery are refunded', async () => {
    const refund = {
      id: 'cod-refund-full', orderId: 'order-1',
      amount: new Prisma.Decimal(5000),
      productAmount: new Prisma.Decimal(4000),
      deliveryAmount: new Prisma.Decimal(1000),
      platformProductAmount: new Prisma.Decimal(600),
      merchantProductAmount: new Prisma.Decimal(3400),
      merchantDeliveryAmount: new Prisma.Decimal(1000),
    };
    const commission = {
      id: 'commission-1', shopId: 'shop-1', status: 'EARNED',
      commissionBase: new Prisma.Decimal(4000), deliveryFee: new Prisma.Decimal(1000),
      grossPlatformCommission: new Prisma.Decimal(600),
      refundedProductAmount: new Prisma.Decimal(0), refundedDeliveryAmount: new Prisma.Decimal(0),
    };
    const tx = {
      codRefund: {
        findUnique: jest.fn().mockResolvedValue(null),
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: null, productAmount: null, deliveryAmount: null } }),
        create: jest.fn().mockResolvedValue(refund),
      },
      order: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'order-1', paymentMethod: 'CASH_ON_DELIVERY', paidAt: new Date(),
          totalAmount: new Prisma.Decimal(5000), status: 'DELIVERED',
          cashCollection: { status: 'REMITTED' }, commission,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      merchantWallet: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'wallet-1', availableBalance: new Prisma.Decimal(500), debtBalance: new Prisma.Decimal(0),
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      ledgerEntry: { create: jest.fn().mockResolvedValue({}) },
      orderCommission: { update: jest.fn().mockResolvedValue({}) },
      orderAudit: { create: jest.fn().mockResolvedValue({}) },
    };
    const { service } = makeService(tx);

    await expect(service.refundCod({
      orderId: 'order-1', productAmount: 4000, deliveryAmount: 1000,
      reason: 'Remboursement intégral confirmé', reference: 'REF-FULL-01',
      idempotencyKey: 'cod-refund-full-001', requestedById: admin.id,
    })).resolves.toBe(refund);

    expect(tx.orderCommission.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'commission-1' },
      data: expect.objectContaining({
        refundedProductAmount: new Prisma.Decimal(4000),
        refundedDeliveryAmount: new Prisma.Decimal(1000),
        status: 'ADJUSTED',
      }),
    }));
    expect(tx.order.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'REFUNDED', refundedAt: expect.any(Date) }),
    }));
    expect(tx.orderAudit.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ action: 'COD_REFUND_CONFIRMED', toStatus: 'REFUNDED' }),
    }));
  });

  it('rejects a concurrent order-state change before writing the refund audit', async () => {
    const refund = {
      id: 'cod-refund-race', orderId: 'order-1',
      amount: new Prisma.Decimal(1000), productAmount: new Prisma.Decimal(1000),
      deliveryAmount: new Prisma.Decimal(0), platformProductAmount: new Prisma.Decimal(150),
      merchantProductAmount: new Prisma.Decimal(850), merchantDeliveryAmount: new Prisma.Decimal(0),
    };
    const commission = {
      id: 'commission-1', shopId: 'shop-1', status: 'EARNED',
      commissionBase: new Prisma.Decimal(4000), deliveryFee: new Prisma.Decimal(1000),
      grossPlatformCommission: new Prisma.Decimal(600),
      refundedProductAmount: new Prisma.Decimal(0), refundedDeliveryAmount: new Prisma.Decimal(0),
    };
    const tx = {
      codRefund: {
        findUnique: jest.fn().mockResolvedValue(null),
        aggregate: jest.fn().mockResolvedValue({ _sum: { amount: new Prisma.Decimal(0), productAmount: new Prisma.Decimal(0), deliveryAmount: new Prisma.Decimal(0) } }),
        create: jest.fn().mockResolvedValue(refund),
      },
      order: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'order-1', paymentMethod: 'CASH_ON_DELIVERY', paidAt: new Date(),
          totalAmount: new Prisma.Decimal(5000), status: 'DELIVERED',
          cashCollection: { status: 'REMITTED' }, commission,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      merchantWallet: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'wallet-1', availableBalance: new Prisma.Decimal(2000), debtBalance: new Prisma.Decimal(0),
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      ledgerEntry: { create: jest.fn().mockResolvedValue({}) },
      orderCommission: { update: jest.fn().mockResolvedValue({}) },
      orderAudit: { create: jest.fn().mockResolvedValue({}) },
    };
    const { service } = makeService(tx);

    await expect(service.refundCod({
      orderId: 'order-1', productAmount: 1000, deliveryAmount: 0,
      reason: 'Article retourné par le client', reference: 'REF-RACE-01',
      idempotencyKey: 'cod-refund-race-001', requestedById: admin.id,
    })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.orderAudit.create).not.toHaveBeenCalled();
  });


  it('allocates sequential partial refunds cumulatively without commission rounding drift', async () => {
    const refunds: any[] = [];
    const commission: any = {
      id: 'commission-1', shopId: 'shop-1', status: 'EARNED',
      commissionBase: new Prisma.Decimal(4000), deliveryFee: new Prisma.Decimal(1000),
      grossPlatformCommission: new Prisma.Decimal(600),
      refundedProductAmount: new Prisma.Decimal(0), refundedDeliveryAmount: new Prisma.Decimal(0),
    };
    const wallet: any = {
      id: 'wallet-1', availableBalance: new Prisma.Decimal(5000),
      debtBalance: new Prisma.Decimal(0),
    };
    const order: any = {
      id: 'order-1', paymentMethod: 'CASH_ON_DELIVERY', paidAt: new Date(),
      totalAmount: new Prisma.Decimal(5000), status: 'DELIVERED',
      cashCollection: { status: 'REMITTED' }, commission,
    };
    const tx: any = {
      codRefund: {
        findUnique: jest.fn().mockResolvedValue(null),
        aggregate: jest.fn(async () => ({
          _sum: {
            amount: refunds.reduce((sum, item) => sum.add(item.amount), new Prisma.Decimal(0)),
            productAmount: refunds.reduce((sum, item) => sum.add(item.productAmount), new Prisma.Decimal(0)),
            deliveryAmount: refunds.reduce((sum, item) => sum.add(item.deliveryAmount), new Prisma.Decimal(0)),
          },
        })),
        create: jest.fn(async ({ data }) => {
          const created = { id: `cod-refund-${refunds.length + 1}`, ...data };
          refunds.push(created);
          return created;
        }),
      },
      order: {
        findUnique: jest.fn(async () => order),
        updateMany: jest.fn(async ({ data }) => {
          order.status = data.status;
          return { count: 1 };
        }),
      },
      merchantWallet: {
        findUnique: jest.fn(async () => wallet),
        update: jest.fn(async ({ data }) => {
          if (data.availableBalance?.decrement) wallet.availableBalance = wallet.availableBalance.sub(data.availableBalance.decrement);
          if (data.debtBalance?.increment) wallet.debtBalance = wallet.debtBalance.add(data.debtBalance.increment);
          return wallet;
        }),
      },
      ledgerEntry: { create: jest.fn().mockResolvedValue({}) },
      orderCommission: {
        update: jest.fn(async ({ data }) => {
          commission.refundedProductAmount = data.refundedProductAmount;
          commission.refundedDeliveryAmount = data.refundedDeliveryAmount;
          if (data.status) commission.status = data.status;
          return commission;
        }),
      },
      orderAudit: { create: jest.fn().mockResolvedValue({}) },
    };
    const { service } = makeService(tx);

    await service.refundCod({
      orderId: 'order-1', productAmount: 1000, deliveryAmount: 0,
      reason: 'Premier remboursement partiel', reference: 'REF-PART-01',
      idempotencyKey: 'cod-refund-part-001', requestedById: admin.id,
    });
    await service.refundCod({
      orderId: 'order-1', productAmount: 1000, deliveryAmount: 0,
      reason: 'Deuxième remboursement partiel', reference: 'REF-PART-02',
      idempotencyKey: 'cod-refund-part-002', requestedById: admin.id,
    });

    expect(refunds.map((item) => Number(item.platformProductAmount.toFixed(0)))).toEqual([150, 150]);
    expect(refunds.map((item) => Number(item.merchantProductAmount.toFixed(0)))).toEqual([850, 850]);
    expect(commission.refundedProductAmount.equals(new Prisma.Decimal(2000))).toBe(true);
    expect(wallet.availableBalance.equals(new Prisma.Decimal(3300))).toBe(true);
    expect(tx.codRefund.aggregate).toHaveBeenCalledTimes(2);
  });

});
