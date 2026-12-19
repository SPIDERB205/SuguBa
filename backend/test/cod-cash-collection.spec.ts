import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { DeliveryService } from '../src/delivery/delivery.service';
import { PrismaService } from '../src/prisma/prisma.service';

describe('COD cash collection disputes and adjustments', () => {
  const admin = { id: 'admin-1', phone: null, role: Role.ADMIN };
  const driver = { id: 'driver-1', phone: null, role: Role.DRIVER };

  it('records a dispute with its reason and administrator', async () => {
    const collection = {
      id: 'collection-1',
      status: 'PARTIAL',
    };
    const tx = {
      cashCollection: {
        findUnique: jest.fn().mockResolvedValue(collection),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    await service.disputeCashCollection(admin, collection.id, 'Montant remis incomplet');
    expect(tx.cashCollection.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: collection.id, status: 'PARTIAL' },
      data: expect.objectContaining({
        status: 'DISPUTED',
        discrepancyReason: 'Montant remis incomplet',
        disputedById: admin.id,
        disputedAt: expect.any(Date),
      }),
    }));
  });

  it('runs dispute transitions with serializable isolation', async () => {
    const tx = {
      cashCollection: {
        findUnique: jest.fn().mockResolvedValue({ id: 'collection-1', status: 'PARTIAL' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    await service.disputeCashCollection(admin, 'collection-1', 'Écart à vérifier');

    expect(prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  });

  it('rejects dispute actions from a driver', async () => {
    const prisma = { $transaction: jest.fn() };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    await expect(service.disputeCashCollection(driver, 'collection-1', 'Écart constaté'))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('moves a partial collection back to DECLARED only when adjustments reach the exact expected amount', async () => {
    const collection = {
      id: 'collection-1',
      status: 'DISPUTED',
      collectedAmount: new Prisma.Decimal(3000),
      expectedAmount: new Prisma.Decimal(5000),
      currency: 'XOF',
    };
    const tx = {
      cashCollection: {
        findUnique: jest.fn()
          .mockResolvedValueOnce(collection)
          .mockResolvedValueOnce({ ...collection, status: 'DECLARED', collectedAmount: new Prisma.Decimal(5000) }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      cashCollectionAdjustment: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    const result = await service.recordCashCollectionAdjustment(
      admin, collection.id, 2000, 'Complément reçu au guichet', 'REC-2026-001',
    );

    expect(tx.cashCollectionAdjustment.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        cashCollectionId: collection.id,
        recordedById: admin.id,
        amount: new Prisma.Decimal(2000),
        reason: 'Complément reçu au guichet',
        reference: 'REC-2026-001',
      }),
    });
    expect(tx.cashCollection.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        collectedAmount: new Prisma.Decimal(5000),
        status: 'DECLARED',
        discrepancyReason: null,
      }),
    }));
    expect(result?.status).toBe('DECLARED');
  });

  it('rejects an adjustment when another operation changes the collection first', async () => {
    const collection = {
      id: 'collection-1',
      status: 'PARTIAL',
      collectedAmount: new Prisma.Decimal(3000),
      expectedAmount: new Prisma.Decimal(5000),
      currency: 'XOF',
    };
    const tx = {
      cashCollection: { findUnique: jest.fn().mockResolvedValue(collection), updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      cashCollectionAdjustment: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    await expect(service.recordCashCollectionAdjustment(
      admin, collection.id, 1000, 'Complément reçu',
    )).rejects.toBeInstanceOf(ConflictException);
    expect(tx.cashCollectionAdjustment.create).toHaveBeenCalledTimes(1);
    expect(tx.cashCollection.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: collection.id,
        status: 'PARTIAL',
        collectedAmount: collection.collectedAmount,
      }),
    }));
  });

  it('rejects a dispute when the collection status changes concurrently', async () => {
    const collection = { id: 'collection-1', status: 'DECLARED' };
    const tx = {
      cashCollection: {
        findUnique: jest.fn().mockResolvedValue(collection),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    await expect(service.disputeCashCollection(admin, collection.id, 'Écart à vérifier'))
      .rejects.toBeInstanceOf(ConflictException);
    expect(tx.cashCollection.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: collection.id, status: 'DECLARED' },
    }));
  });

  it('runs collection adjustments with serializable isolation', async () => {
    const collection = {
      id: 'collection-1',
      status: 'PARTIAL',
      collectedAmount: new Prisma.Decimal(1000),
      expectedAmount: new Prisma.Decimal(5000),
      currency: 'XOF',
    };
    const tx = {
      cashCollection: {
        findUnique: jest.fn()
          .mockResolvedValueOnce(collection)
          .mockResolvedValueOnce({ ...collection, collectedAmount: new Prisma.Decimal(1500) }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      cashCollectionAdjustment: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    await service.recordCashCollectionAdjustment(admin, collection.id, 500, 'Complément reçu');

    expect(prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  });

  it('rejects an adjustment that would exceed the expected amount', async () => {
    const collection = {
      id: 'collection-1',
      status: 'PARTIAL',
      collectedAmount: new Prisma.Decimal(4500),
      expectedAmount: new Prisma.Decimal(5000),
      currency: 'XOF',
    };
    const tx = {
      cashCollection: { findUnique: jest.fn().mockResolvedValue(collection) },
      cashCollectionAdjustment: { create: jest.fn() },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    await expect(service.recordCashCollectionAdjustment(
      admin, collection.id, 1000, 'Complément encaissé',
    )).rejects.toBeInstanceOf(BadRequestException);
    expect(tx.cashCollectionAdjustment.create).not.toHaveBeenCalled();
  });

  it('rejects adjustments after the collection has been verified or remitted', async () => {
    const collection = {
      id: 'collection-1',
      status: 'VERIFIED',
      collectedAmount: new Prisma.Decimal(5000),
      expectedAmount: new Prisma.Decimal(5000),
      currency: 'XOF',
    };
    const tx = { cashCollection: { findUnique: jest.fn().mockResolvedValue(collection) } };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    await expect(service.recordCashCollectionAdjustment(
      admin, collection.id, 500, 'Correction demandée',
    )).rejects.toBeInstanceOf(ConflictException);
  });
  it('refuses cash remittance if the COD order is no longer delivered and unpaid', async () => {
    const collection = {
      id: 'collection-1',
      status: 'VERIFIED',
      expectedAmount: new Prisma.Decimal(5000),
      collectedAmount: new Prisma.Decimal(5000),
      order: {
        id: 'order-1',
        shopId: 'shop-1',
        paymentMethod: 'CASH_ON_DELIVERY',
        status: 'CANCELLED',
        paidAt: null,
        commission: { status: 'HELD' },
      },
    };
    const tx = {
      cashCollection: { findUnique: jest.fn().mockResolvedValue(collection) },
      merchantWallet: { findUnique: jest.fn() },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    await expect(service.remitCashCollection(admin, collection.id, 5000))
      .rejects.toBeInstanceOf(ConflictException);
    expect(tx.merchantWallet.findUnique).not.toHaveBeenCalled();
  });

  it('rejects verification when the order total differs from the declared collection', async () => {
    const collection = {
      id: 'collection-1',
      status: 'DECLARED',
      collectedAmount: new Prisma.Decimal(5000),
      expectedAmount: new Prisma.Decimal(5000),
      currency: 'XOF',
      order: {
        id: 'order-1',
        shopId: 'shop-1',
        paymentMethod: 'CASH_ON_DELIVERY',
        status: 'DELIVERED',
        paidAt: null,
        subtotalProducts: new Prisma.Decimal(5000),
        discountAmount: new Prisma.Decimal(0),
        deliveryFee: new Prisma.Decimal(0),
        totalAmount: new Prisma.Decimal(6000),
      },
    };
    const tx = {
      cashCollection: { findUnique: jest.fn().mockResolvedValue(collection) },
      orderCommission: { create: jest.fn() },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    await expect(service.verifyCashCollection(admin, collection.id))
      .rejects.toBeInstanceOf(ConflictException);
    expect(tx.orderCommission.create).not.toHaveBeenCalled();
  });

  it('rejects verification when another operation changes the collection before its compare-and-set', async () => {
    const collection = {
      id: 'collection-1',
      status: 'DECLARED',
      collectedAmount: new Prisma.Decimal(5000),
      expectedAmount: new Prisma.Decimal(5000),
      currency: 'XOF',
      order: {
        id: 'order-1',
        shopId: 'shop-1',
        paymentMethod: 'CASH_ON_DELIVERY',
        status: 'DELIVERED',
        paidAt: null,
        subtotalProducts: new Prisma.Decimal(5000),
        discountAmount: new Prisma.Decimal(0),
        deliveryFee: new Prisma.Decimal(0),
        totalAmount: new Prisma.Decimal(5000),
      },
    };
    const tx = {
      cashCollection: {
        findUnique: jest.fn()
          .mockResolvedValueOnce(collection)
          .mockResolvedValueOnce({ id: collection.id, status: 'DISPUTED' }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      orderCommission: { create: jest.fn().mockResolvedValue({
        id: 'commission-1',
        netMerchantAmount: new Prisma.Decimal(4250),
        netPlatformAmount: new Prisma.Decimal(750),
      }) },
      merchantWallet: { upsert: jest.fn().mockResolvedValue({ id: 'wallet-1' }) },
      ledgerEntry: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    await expect(service.verifyCashCollection(admin, collection.id))
      .rejects.toBeInstanceOf(ConflictException);
    expect(tx.cashCollection.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: collection.id, status: 'DECLARED' },
    }));
  });

  it('rejects verification when its compare-and-set loses to another operation', async () => {
    const collection = {
      id: 'collection-1',
      status: 'DECLARED',
      collectedAmount: new Prisma.Decimal(5000),
      expectedAmount: new Prisma.Decimal(5000),
      currency: 'XOF',
      order: {
        id: 'order-1',
        shopId: 'shop-1',
        paymentMethod: 'CASH_ON_DELIVERY',
        status: 'DELIVERED',
        paidAt: null,
        subtotalProducts: new Prisma.Decimal(5000),
        discountAmount: new Prisma.Decimal(0),
        deliveryFee: new Prisma.Decimal(0),
        totalAmount: new Prisma.Decimal(5000),
      },
    };
    const tx = {
      cashCollection: {
        findUnique: jest.fn().mockResolvedValue(collection),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      orderCommission: {
        create: jest.fn().mockResolvedValue({
          id: 'commission-1',
          netMerchantAmount: new Prisma.Decimal(4250),
          netPlatformAmount: new Prisma.Decimal(750),
        }),
      },
      merchantWallet: { upsert: jest.fn().mockResolvedValue({ id: 'wallet-1' }) },
      ledgerEntry: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    await expect(service.verifyCashCollection(admin, collection.id))
      .rejects.toBeInstanceOf(ConflictException);

    expect(tx.cashCollection.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: collection.id, status: 'DECLARED' },
    }));
    expect(prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  });

  it('prevents a second verification from creating another commission or journal', async () => {
    const collection = {
      id: 'collection-1',
      status: 'DECLARED',
      collectedAmount: new Prisma.Decimal(5000),
      expectedAmount: new Prisma.Decimal(5000),
      currency: 'XOF',
      order: {
        id: 'order-1',
        shopId: 'shop-1',
        paymentMethod: 'CASH_ON_DELIVERY',
        status: 'DELIVERED',
        paidAt: null,
        subtotalProducts: new Prisma.Decimal(5000),
        discountAmount: new Prisma.Decimal(0),
        deliveryFee: new Prisma.Decimal(0),
        totalAmount: new Prisma.Decimal(5000),
      },
    };
    const verified = { id: collection.id, status: 'VERIFIED' };
    const tx = {
      cashCollection: {
        findUnique: jest.fn()
          .mockResolvedValueOnce(collection)
          .mockResolvedValueOnce(verified)
          .mockResolvedValueOnce(verified),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      orderCommission: {
        create: jest.fn().mockResolvedValue({
          id: 'commission-1',
          netMerchantAmount: new Prisma.Decimal(4250),
          netPlatformAmount: new Prisma.Decimal(750),
        }),
      },
      merchantWallet: { upsert: jest.fn().mockResolvedValue({ id: 'wallet-1' }) },
      ledgerEntry: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    await expect(service.verifyCashCollection(admin, collection.id)).resolves.toEqual(verified);
    await expect(service.verifyCashCollection(admin, collection.id))
      .rejects.toBeInstanceOf(ConflictException);

    expect(tx.orderCommission.create).toHaveBeenCalledTimes(1);
    expect(tx.merchantWallet.upsert).toHaveBeenCalledTimes(1);
    expect(tx.ledgerEntry.create).toHaveBeenCalledTimes(3);
  });

  it('records the cash remittance in the order audit after successful settlement', async () => {
    const commission = {
      id: 'commission-1',
      status: 'HELD',
      netMerchantAmount: new Prisma.Decimal(4000),
      netPlatformAmount: new Prisma.Decimal(1000),
    };
    const collection = {
      id: 'collection-1',
      status: 'VERIFIED',
      expectedAmount: new Prisma.Decimal(5000),
      collectedAmount: new Prisma.Decimal(5000),
      currency: 'XOF',
      order: {
        id: 'order-1',
        shopId: 'shop-1',
        orderGroupId: null,
        paymentMethod: 'CASH_ON_DELIVERY',
        status: 'DELIVERED',
        paidAt: null,
        commission,
      },
    };
    const tx = {
      cashCollection: {
        findUnique: jest.fn()
          .mockResolvedValueOnce(collection)
          .mockResolvedValueOnce({ id: collection.id, status: 'REMITTED' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      merchantWallet: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'wallet-1',
          pendingBalance: new Prisma.Decimal(4000),
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      ledgerEntry: { create: jest.fn().mockResolvedValue({}) },
      orderCommission: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      order: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      orderAudit: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    await expect(service.remitCashCollection(admin, collection.id, 5000, 'REC-2026-001'))
      .resolves.toEqual({ id: collection.id, status: 'REMITTED' });

    expect(tx.ledgerEntry.create).toHaveBeenCalledTimes(6);
    expect(tx.orderAudit.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        orderId: 'order-1',
        actorId: admin.id,
        action: 'COD_CASH_REMITTED',
        details: expect.objectContaining({
          cashCollectionId: collection.id,
          amount: 5000,
          currency: 'XOF',
          reference: 'REC-2026-001',
        }),
      }),
    });
  });

  it('prevents a second cash remittance from posting duplicate ledger entries', async () => {
    const commission = {
      id: 'commission-1',
      status: 'HELD',
      netMerchantAmount: new Prisma.Decimal(4000),
      netPlatformAmount: new Prisma.Decimal(1000),
    };
    const collection = {
      id: 'collection-1',
      status: 'VERIFIED',
      expectedAmount: new Prisma.Decimal(5000),
      collectedAmount: new Prisma.Decimal(5000),
      currency: 'XOF',
      order: {
        id: 'order-1',
        shopId: 'shop-1',
        orderGroupId: null,
        paymentMethod: 'CASH_ON_DELIVERY',
        status: 'DELIVERED',
        paidAt: null,
        commission,
      },
    };
    const remitted = { id: collection.id, status: 'REMITTED' };
    const tx = {
      cashCollection: {
        findUnique: jest.fn()
          .mockResolvedValueOnce(collection)
          .mockResolvedValueOnce(remitted)
          .mockResolvedValueOnce(remitted),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      merchantWallet: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'wallet-1',
          pendingBalance: new Prisma.Decimal(4000),
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      ledgerEntry: { create: jest.fn().mockResolvedValue({}) },
      orderCommission: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      order: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      orderAudit: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    await expect(service.remitCashCollection(admin, collection.id, 5000))
      .resolves.toEqual(remitted);
    await expect(service.remitCashCollection(admin, collection.id, 5000))
      .rejects.toBeInstanceOf(ConflictException);

    expect(tx.ledgerEntry.create).toHaveBeenCalledTimes(6);
    expect(tx.merchantWallet.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.order.updateMany).toHaveBeenCalledTimes(1);
  });

  it('rejects a concurrent remittance when the collection compare-and-set loses', async () => {
    const commission = {
      id: 'commission-1',
      status: 'HELD',
      netMerchantAmount: new Prisma.Decimal(4000),
      netPlatformAmount: new Prisma.Decimal(1000),
    };
    const collection = {
      id: 'collection-1',
      status: 'VERIFIED',
      expectedAmount: new Prisma.Decimal(5000),
      collectedAmount: new Prisma.Decimal(5000),
      currency: 'XOF',
      order: {
        id: 'order-1',
        shopId: 'shop-1',
        orderGroupId: null,
        paymentMethod: 'CASH_ON_DELIVERY',
        status: 'DELIVERED',
        paidAt: null,
        commission,
      },
    };
    const tx = {
      cashCollection: {
        findUnique: jest.fn().mockResolvedValue(collection),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      merchantWallet: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'wallet-1',
          pendingBalance: new Prisma.Decimal(4000),
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      ledgerEntry: { create: jest.fn().mockResolvedValue({}) },
      orderCommission: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      order: { updateMany: jest.fn() },
      orderAudit: { create: jest.fn() },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    await expect(service.remitCashCollection(admin, collection.id, 5000))
      .rejects.toBeInstanceOf(ConflictException);

    expect(tx.cashCollection.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: collection.id, status: 'VERIFIED' },
    }));
    expect(tx.order.updateMany).not.toHaveBeenCalled();
    expect(tx.orderAudit.create).not.toHaveBeenCalled();
    expect(prisma.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  });

  it('rolls back remittance if the order changes before the paid-state compare-and-set', async () => {
    const commission = {
      id: 'commission-1',
      status: 'HELD',
      netMerchantAmount: new Prisma.Decimal(4000),
      netPlatformAmount: new Prisma.Decimal(1000),
    };
    const collection = {
      id: 'collection-1',
      status: 'VERIFIED',
      expectedAmount: new Prisma.Decimal(5000),
      collectedAmount: new Prisma.Decimal(5000),
      currency: 'XOF',
      order: {
        id: 'order-1',
        shopId: 'shop-1',
        orderGroupId: null,
        paymentMethod: 'CASH_ON_DELIVERY',
        status: 'DELIVERED',
        paidAt: null,
        commission,
      },
    };
    const tx = {
      cashCollection: {
        findUnique: jest.fn()
          .mockResolvedValueOnce(collection)
          .mockResolvedValueOnce({ id: collection.id }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      merchantWallet: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'wallet-1',
          pendingBalance: new Prisma.Decimal(4000),
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      ledgerEntry: { create: jest.fn().mockResolvedValue({}) },
      orderCommission: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      order: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    const prisma = { $transaction: jest.fn((callback) => callback(tx)) };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    await expect(service.remitCashCollection(admin, collection.id, 5000))
      .rejects.toBeInstanceOf(ConflictException);
    expect(tx.order.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: 'order-1',
        paymentMethod: 'CASH_ON_DELIVERY',
        status: 'DELIVERED',
        paidAt: null,
      }),
    }));
  });

});


describe('COD cash collection administration queries', () => {
  const admin = { id: 'admin-1', phone: null, role: Role.ADMIN };
  const driver = { id: 'driver-1', phone: null, role: Role.DRIVER };

  it('returns a paginated, filtered collection list for administrators', async () => {
    const rows = [{ id: 'collection-1', status: 'DECLARED' }];
    const tx = {
      cashCollection: {
        findMany: jest.fn().mockResolvedValue(rows),
        count: jest.fn().mockResolvedValue(1),
      },
    };
    const prisma = {
      cashCollection: tx.cashCollection,
      $transaction: jest.fn((operations) => Promise.all(operations)),
    };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    const result = await service.listCashCollections(admin, {
      status: 'DECLARED' as never, page: 2, limit: 10, search: 'shop',
    });

    expect(tx.cashCollection.findMany).toHaveBeenCalledWith(expect.objectContaining({
      skip: 10,
      take: 10,
      where: expect.objectContaining({
        status: 'DECLARED',
        OR: expect.any(Array),
      }),
    }));
    expect(result).toEqual({
      items: rows,
      pagination: { page: 2, limit: 10, total: 1, totalPages: 1 },
    });
  });

  it('blocks non-administrators from collection listing without querying data', async () => {
    const prisma = { $transaction: jest.fn(), cashCollection: { findMany: jest.fn() } };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    await expect(service.listCashCollections(driver, { page: 1, limit: 20 }))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.cashCollection.findMany).not.toHaveBeenCalled();
  });

  it('returns collection detail with adjustment and ledger history', async () => {
    const collection = { id: 'collection-1', adjustments: [], ledgerEntries: [] };
    const prisma = {
      cashCollection: { findUnique: jest.fn().mockResolvedValue(collection) },
    };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    await expect(service.getCashCollection(admin, collection.id)).resolves.toBe(collection);
    expect(prisma.cashCollection.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: collection.id },
      include: expect.objectContaining({
        adjustments: expect.any(Object),
        ledgerEntries: expect.any(Object),
        disputer: expect.any(Object),
      }),
    }));
  });

  it('blocks non-administrators from collection detail without querying data', async () => {
    const prisma = { cashCollection: { findUnique: jest.fn() } };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    await expect(service.getCashCollection(driver, 'collection-1'))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.cashCollection.findUnique).not.toHaveBeenCalled();
  });

  it('returns not found for an unknown collection detail', async () => {
    const prisma = { cashCollection: { findUnique: jest.fn().mockResolvedValue(null) } };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    await expect(service.getCashCollection(admin, 'missing'))
      .rejects.toBeInstanceOf(NotFoundException);
  });
});


describe('COD cash collection driver queries', () => {
  const driver = { id: 'driver-1', phone: null, role: Role.DRIVER };
  const admin = { id: 'admin-1', phone: null, role: Role.ADMIN };

  it('returns only the authenticated driver collections with pagination', async () => {
    const rows = [{ id: 'collection-1', driverId: driver.id, status: 'PENDING' }];
    const tx = {
      cashCollection: {
        findMany: jest.fn().mockResolvedValue(rows),
        count: jest.fn().mockResolvedValue(21),
      },
    };
    const prisma = {
      $transaction: jest.fn((operations) => Promise.all(operations)),
      cashCollection: tx.cashCollection,
    };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    const result = await service.listMyCashCollections(driver, 2, 10);

    expect(tx.cashCollection.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { driverId: driver.id }, skip: 10, take: 10,
    }));
    expect(tx.cashCollection.count).toHaveBeenCalledWith({ where: { driverId: driver.id } });
    expect(result).toEqual({
      items: rows, pagination: { page: 2, limit: 10, total: 21, totalPages: 3 },
    });
  });

  it('blocks non-driver access before querying collections', async () => {
    const prisma = { $transaction: jest.fn(), cashCollection: { findMany: jest.fn() } };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    await expect(service.listMyCashCollections(admin, 1, 20))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.cashCollection.findMany).not.toHaveBeenCalled();
  });
});


describe('COD cash collection reconciliation integrity', () => {
  const admin = { id: 'admin-1', phone: null, role: Role.ADMIN };

  it('flags balanced but unexpected ledger lines instead of accepting totals alone', async () => {
    const collection = {
      id: 'collection-1',
      orderId: 'order-1',
      status: 'REMITTED',
      createdAt: new Date('2026-12-01T10:00:00.000Z'),
      currency: 'XOF',
      expectedAmount: new Prisma.Decimal(5000),
      collectedAmount: new Prisma.Decimal(5000),
      remittedAmount: new Prisma.Decimal(5000),
      adjustments: [],
      order: {
        status: 'DELIVERED',
        paymentMethod: 'CASH_ON_DELIVERY',
        totalAmount: new Prisma.Decimal(5000),
        paidAt: new Date('2026-12-01T11:00:00.000Z'),
        shop: { name: 'Boutique test' },
        commission: {
          netMerchantAmount: new Prisma.Decimal(4000),
          netPlatformAmount: new Prisma.Decimal(1000),
        },
      },
      driver: { id: 'driver-1', name: 'Livreur test' },
      ledgerEntries: [
        { journalId: 'cod-verify:collection-1', type: 'CASH_COLLECTION', account: 'DRIVER_CASH_HELD', direction: 'DEBIT', amount: new Prisma.Decimal(5000), currency: 'XOF' },
        { journalId: 'cod-verify:collection-1', type: 'CASH_COLLECTION', account: 'MERCHANT_PENDING', direction: 'CREDIT', amount: new Prisma.Decimal(4000), currency: 'XOF' },
        { journalId: 'cod-verify:collection-1', type: 'CASH_COLLECTION', account: 'PLATFORM_PENDING', direction: 'CREDIT', amount: new Prisma.Decimal(1000), currency: 'XOF' },
        { journalId: 'cod-verify:collection-1', type: 'CASH_COLLECTION', account: 'PAYMENT_FEES', direction: 'DEBIT', amount: new Prisma.Decimal(500), currency: 'XOF' },
        { journalId: 'cod-verify:collection-1', type: 'CASH_COLLECTION', account: 'CASH_BANK', direction: 'CREDIT', amount: new Prisma.Decimal(500), currency: 'XOF' },
        { journalId: 'cod-remit:collection-1', type: 'CASH_REMITTANCE', account: 'CASH_BANK', direction: 'DEBIT', amount: new Prisma.Decimal(5000), currency: 'XOF' },
        { journalId: 'cod-remit:collection-1', type: 'CASH_REMITTANCE', account: 'DRIVER_CASH_HELD', direction: 'CREDIT', amount: new Prisma.Decimal(5000), currency: 'XOF' },
        { journalId: 'cod-remit:collection-1', type: 'CASH_REMITTANCE', account: 'MERCHANT_PENDING', direction: 'DEBIT', amount: new Prisma.Decimal(4000), currency: 'XOF' },
        { journalId: 'cod-remit:collection-1', type: 'CASH_REMITTANCE', account: 'MERCHANT_AVAILABLE', direction: 'CREDIT', amount: new Prisma.Decimal(4000), currency: 'XOF' },
        { journalId: 'cod-remit:collection-1', type: 'CASH_REMITTANCE', account: 'PLATFORM_PENDING', direction: 'DEBIT', amount: new Prisma.Decimal(1000), currency: 'XOF' },
        { journalId: 'cod-remit:collection-1', type: 'CASH_REMITTANCE', account: 'PLATFORM_EARNED', direction: 'CREDIT', amount: new Prisma.Decimal(1000), currency: 'XOF' },
      ],
    };
    const prisma = {
      cashCollection: {
        findMany: jest.fn().mockResolvedValue([collection]),
        count: jest.fn().mockResolvedValue(1),
      },
      $transaction: jest.fn().mockResolvedValue([[collection], 1]),
    };
    const service = new DeliveryService(prisma as unknown as PrismaService);

    const result = await service.reconcileCashCollections(admin, {});
    expect(result.items[0].isConsistent).toBe(false);
    expect(result.items[0].findings).toContain(
      'Écriture de vérification COD incomplète, incorrecte ou déséquilibrée.',
    );
  });
});


describe('COD cash collection reconciliation workflow metadata', () => {
  const admin = { id: 'admin-1', phone: null, role: Role.ADMIN };
  const now = new Date('2026-12-01T10:00:00.000Z');
  const amount = (value: number) => new Prisma.Decimal(value);

  const makeRemittedCollection = (overrides: Record<string, unknown> = {}) => {
    const verifyJournal = [
      { journalId: 'cod-verify:collection-1', type: 'CASH_COLLECTION', account: 'DRIVER_CASH_HELD', direction: 'DEBIT', amount: amount(5000), currency: 'XOF' },
      { journalId: 'cod-verify:collection-1', type: 'CASH_COLLECTION', account: 'MERCHANT_PENDING', direction: 'CREDIT', amount: amount(4000), currency: 'XOF' },
      { journalId: 'cod-verify:collection-1', type: 'CASH_COLLECTION', account: 'PLATFORM_PENDING', direction: 'CREDIT', amount: amount(1000), currency: 'XOF' },
    ];
    const remitJournal = [
      { journalId: 'cod-remit:collection-1', type: 'CASH_REMITTANCE', account: 'CASH_BANK', direction: 'DEBIT', amount: amount(5000), currency: 'XOF' },
      { journalId: 'cod-remit:collection-1', type: 'CASH_REMITTANCE', account: 'DRIVER_CASH_HELD', direction: 'CREDIT', amount: amount(5000), currency: 'XOF' },
      { journalId: 'cod-remit:collection-1', type: 'CASH_REMITTANCE', account: 'MERCHANT_PENDING', direction: 'DEBIT', amount: amount(4000), currency: 'XOF' },
      { journalId: 'cod-remit:collection-1', type: 'CASH_REMITTANCE', account: 'MERCHANT_AVAILABLE', direction: 'CREDIT', amount: amount(4000), currency: 'XOF' },
      { journalId: 'cod-remit:collection-1', type: 'CASH_REMITTANCE', account: 'PLATFORM_PENDING', direction: 'DEBIT', amount: amount(1000), currency: 'XOF' },
      { journalId: 'cod-remit:collection-1', type: 'CASH_REMITTANCE', account: 'PLATFORM_EARNED', direction: 'CREDIT', amount: amount(1000), currency: 'XOF' },
    ];
    return {
      id: 'collection-1',
      orderId: 'order-1',
      status: 'REMITTED',
      createdAt: now,
      currency: 'XOF',
      expectedAmount: amount(5000),
      collectedAmount: amount(5000),
      remittedAmount: amount(5000),
      declaredAt: now,
      verifiedAt: now,
      verifiedById: admin.id,
      remittedAt: now,
      receivedById: admin.id,
      disputedAt: null,
      disputedById: null,
      adjustments: [],
      order: {
        status: 'DELIVERED',
        paymentMethod: 'CASH_ON_DELIVERY',
        totalAmount: amount(5000),
        paidAt: now,
        shop: { name: 'Boutique test' },
        commission: {
          netMerchantAmount: amount(4000),
          netPlatformAmount: amount(1000),
        },
      },
      driver: { id: 'driver-1', name: 'Livreur test' },
      ledgerEntries: [...verifyJournal, ...remitJournal],
      ...overrides,
    };
  };

  const reconcile = async (collection: Record<string, any>) => {
    const prisma = {
      cashCollection: {
        findMany: jest.fn().mockResolvedValue([collection]),
        count: jest.fn().mockResolvedValue(1),
      },
      $transaction: jest.fn().mockResolvedValue([[collection], 1]),
    };
    const service = new DeliveryService(prisma as unknown as PrismaService);
    return service.reconcileCashCollections(admin, {});
  };

  it('accepts a fully remitted COD collection with complete workflow metadata and exact journals', async () => {
    const result = await reconcile(makeRemittedCollection());
    expect(result.items[0].isConsistent).toBe(true);
    expect(result.items[0].findings).toEqual([]);
  });

  it('flags missing declaration, verification and remittance actors or timestamps', async () => {
    const collection = makeRemittedCollection({
      declaredAt: null,
      verifiedAt: null,
      verifiedById: null,
      remittedAt: null,
      receivedById: null,
    });
    const result = await reconcile(collection);
    expect(result.items[0].findings).toContain('Date de déclaration de la collecte absente.');
    expect(result.items[0].findings).toContain('Traçabilité de vérification incomplète : date ou administrateur absent.');
    expect(result.items[0].findings).toContain('Traçabilité de remise incomplète : date ou réceptionnaire absent.');
  });

  it('flags a verified or remitted collection attached to an order that is not delivered', async () => {
    const collection = makeRemittedCollection({
      order: { ...makeRemittedCollection().order, status: 'CANCELLED' },
    });
    const result = await reconcile(collection);
    expect(result.items[0].findings).toContain(
      'Une collecte déclarée ou traitée est associée à une commande qui n’est pas livrée.',
    );
  });

  it('flags collection and adjustment currencies that do not use XOF', async () => {
    const collection = makeRemittedCollection({
      currency: 'EUR',
      adjustments: [{ amount: amount(500), currency: 'XOF', createdAt: now }],
    });
    const result = await reconcile(collection);
    expect(result.items[0].findings).toContain('La collecte utilise une devise différente du FCFA (XOF).');
    expect(result.items[0].findings).toContain('Une régularisation utilise une devise incohérente avec la collecte.');
  });

  it('flags declaration data attached to a PENDING collection', async () => {
    const collection = makeRemittedCollection({
      status: 'PENDING',
      collectedAmount: amount(0),
      remittedAmount: amount(0),
      adjustments: [{ amount: amount(1000), currency: 'XOF', createdAt: now }],
      declaredAt: now,
      verifiedAt: null,
      verifiedById: null,
      remittedAt: null,
      receivedById: null,
      order: { ...makeRemittedCollection().order, paidAt: null },
      ledgerEntries: [],
    });
    const result = await reconcile(collection);
    expect(result.items[0].findings).toContain(
      'Une collecte en attente contient déjà des données de déclaration.',
    );
    expect(result.items[0].findings).toContain(
      'Une collecte en attente contient des régularisations interdites.',
    );
  });

  it('flags a PARTIAL collection whose collected amount has reached the expected amount', async () => {
    const collection = makeRemittedCollection({
      status: 'PARTIAL',
      remittedAmount: amount(0),
      verifiedAt: null,
      verifiedById: null,
      remittedAt: null,
      receivedById: null,
      order: { ...makeRemittedCollection().order, paidAt: null },
      ledgerEntries: [],
    });
    const result = await reconcile(collection);
    expect(result.items[0].findings).toContain(
      'Le montant d’une collecte partielle doit être strictement compris entre zéro et le montant attendu.',
    );
  });

  it('flags a DISPUTED collection without dispute date and administrator', async () => {
    const collection = makeRemittedCollection({
      status: 'DISPUTED',
      collectedAmount: amount(2000),
      remittedAmount: amount(0),
      disputedAt: null,
      disputedById: null,
      verifiedAt: null,
      verifiedById: null,
      remittedAt: null,
      receivedById: null,
      order: { ...makeRemittedCollection().order, paidAt: null },
      ledgerEntries: [],
    });
    const result = await reconcile(collection);
    expect(result.items[0].findings).toContain(
      'Traçabilité du litige incomplète : date ou administrateur absent.',
    );
  });

  it('flags a DECLARED collection whose collected amount is below the expected amount', async () => {
    const collection = makeRemittedCollection({
      status: 'DECLARED',
      collectedAmount: amount(4500),
      remittedAmount: amount(0),
      verifiedAt: null,
      verifiedById: null,
      remittedAt: null,
      receivedById: null,
      order: { ...makeRemittedCollection().order, paidAt: null },
      ledgerEntries: [],
    });
    const result = await reconcile(collection);
    expect(result.items[0].findings).toContain(
      'Le montant déclaré ne correspond pas au montant attendu pour ce statut.',
    );
  });

  it('flags verification metadata before the collection reaches VERIFIED', async () => {
    const collection = makeRemittedCollection({
      status: 'DECLARED',
      verifiedAt: now,
      verifiedById: admin.id,
      remittedAmount: amount(0),
      remittedAt: null,
      receivedById: null,
      order: { ...makeRemittedCollection().order, paidAt: null },
      ledgerEntries: [],
    });
    const result = await reconcile(collection);
    expect(result.items[0].findings).toContain(
      'Des métadonnées de vérification existent avant le statut VERIFIED.',
    );
  });

  it('flags remittance metadata before the collection reaches REMITTED', async () => {
    const collection = makeRemittedCollection({
      status: 'VERIFIED',
      remittedAmount: amount(0),
      remittedAt: now,
      receivedById: admin.id,
      order: { ...makeRemittedCollection().order, paidAt: null },
      ledgerEntries: makeRemittedCollection().ledgerEntries.slice(0, 3),
    });
    const result = await reconcile(collection);
    expect(result.items[0].findings).toContain(
      'Des métadonnées de remise existent avant le statut REMITTED.',
    );
  });

  it.each([
    ['négatif', -100],
    ['nul', 0],
    ['non entier', 100.5],
  ])('flags an adjustment with an invalid %s amount during reconciliation', async (_label, invalidAmount) => {
    const collection = makeRemittedCollection({
      adjustments: [{ amount: amount(invalidAmount as number), currency: 'XOF', createdAt: now }],
    });
    const result = await reconcile(collection);
    expect(result.items[0].findings).toContain(
      'Une régularisation contient un montant nul, négatif ou non entier.',
    );
  });

  it('flags adjustments that erase the original driver declaration', async () => {
    const collection = makeRemittedCollection({
      adjustments: [{ amount: amount(5000), currency: 'XOF', createdAt: now }],
    });
    const result = await reconcile(collection);
    expect(result.items[0].findings).toContain(
      'La déclaration initiale doit rester positive après déduction des régularisations.',
    );
  });

  it('flags adjustment totals that exceed the collected amount', async () => {
    const collection = makeRemittedCollection({
      adjustments: [{ amount: amount(6000), currency: 'XOF', createdAt: now }],
    });
    const result = await reconcile(collection);
    expect(result.items[0].findings).toContain(
      'Le cumul des régularisations dépasse le montant collecté.',
    );
  });

});