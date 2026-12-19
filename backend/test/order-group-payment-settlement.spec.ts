import { ConflictException } from '@nestjs/common';
import { LedgerDirection, LedgerEntryType, OrderStatus, PaymentProvider, PaymentTransactionStatus, Prisma } from '@prisma/client';
import { PaymentsService } from '../src/payments/payments.service';

jest.mock('../src/notifications/notifications.service', () => ({
  notifyShopMembers: jest.fn().mockResolvedValue(undefined),
}));

describe('OrderGroup payment settlement', () => {
  const decimal = (value: number) => new Prisma.Decimal(value);
  const child = (id: string, shopId: string, amount: number) => ({
    id, shopId, orderGroupId: 'group-1', status: OrderStatus.PENDING,
    paymentMethod: 'MOBILE_MONEY', totalAmount: decimal(amount),
    subtotalProducts: decimal(amount), discountAmount: decimal(0), deliveryFee: decimal(0),
  });

  const orders = [child('order-a', 'shop-a', 100), child('order-b', 'shop-b', 200)];
  const allocations = orders.map(order => ({
    orderId: order.id, amount: order.totalAmount, currency: 'XOF', order,
  }));
  const group = { id: 'group-1', status: 'PENDING', totalAmount: decimal(300) };
  const payment = {
    id: 'payment-1', orderId: null, orderGroupId: group.id,
    provider: PaymentProvider.ORANGE_MONEY, amount: decimal(300),
    status: PaymentTransactionStatus.PROCESSING, providerReference: 'provider-ref',
    order: null, orderGroup: group, allocations,
  };

  let tx: any;
  let prisma: any;
  let service: PaymentsService;

  beforeEach(() => {
    jest.clearAllMocks();
    tx = {
      paymentTransaction: {
        findUnique: jest.fn().mockResolvedValue(payment),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      paymentWebhookEvent: {
        create: jest.fn().mockResolvedValue({}),
        update: jest.fn().mockResolvedValue({}),
      },
      order: {
        count: jest.fn().mockResolvedValue(2),
        update: jest.fn().mockResolvedValue({}),
      },
      orderGroup: { update: jest.fn().mockResolvedValue({}) },
      platformCommissionSetting: { findUnique: jest.fn().mockResolvedValue({ rateBps: 1500 }) },
      merchantWallet: {
        upsert: jest.fn().mockImplementation(({ where }) => ({ id: `wallet-${where.shopId}` })),
        update: jest.fn().mockResolvedValue({}),
      },
      orderCommission: { create: jest.fn().mockResolvedValue({}) },
      ledgerEntry: { create: jest.fn().mockResolvedValue({}) },
    };
    prisma = {
      paymentWebhookEvent: { findUnique: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn().mockImplementation(async callback => callback(tx)),
      paymentTransaction: { findUnique: jest.fn().mockResolvedValue({ orderId: null, orderGroupId: group.id }) },
      order: { findMany: jest.fn().mockResolvedValue(orders) },
    };
    service = new PaymentsService(prisma, []);
  });

  const event = {
    deduplicationKey: 'webhook-event-0001',
    externalTransactionId: 'external-transaction-0001',
    providerReference: 'provider-ref',
    transactionId: 'payment-1',
    amount: 300,
    mobileMoneyFee: 3,
    currency: 'XOF' as const,
    paid: true,
  };

  it('settles every child order once and balances the per-shop ledger allocations', async () => {
    const result = await service.settleVerifiedEvent(PaymentProvider.ORANGE_MONEY, event);

    expect(result).toMatchObject({ accepted: true, paid: true, orderGroupId: 'group-1' });
    expect(tx.paymentTransaction.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'payment-1', status: { in: [PaymentTransactionStatus.PENDING, PaymentTransactionStatus.PROCESSING] } },
    }));
    expect(tx.order.update).toHaveBeenCalledTimes(2);
    expect(tx.orderGroup.update).toHaveBeenCalledWith({
      where: { id: 'group-1' }, data: { status: 'COMPLETED' },
    });
    expect(tx.orderCommission.create).toHaveBeenCalledTimes(2);
    expect(tx.merchantWallet.update).toHaveBeenCalledTimes(2);
    expect(tx.ledgerEntry.create).toHaveBeenCalledTimes(6);

    const entries = tx.ledgerEntry.create.mock.calls.map(([call]: any[]) => call.data);
    const debit = entries.filter((entry: any) => entry.direction === LedgerDirection.DEBIT)
      .reduce((sum: number, entry: any) => sum + Number(entry.amount), 0);
    const credit = entries.filter((entry: any) => entry.direction === LedgerDirection.CREDIT)
      .reduce((sum: number, entry: any) => sum + Number(entry.amount), 0);
    expect(debit).toBe(297);
    expect(credit).toBe(297);
    expect(entries.every((entry: any) => entry.type === LedgerEntryType.PAYMENT_SETTLEMENT)).toBe(true);
  });

  it('rejects incomplete or mismatched allocations without settling any child order', async () => {
    tx.paymentTransaction.findUnique.mockResolvedValue({
      ...payment,
      allocations: [allocations[0]],
    });

    await expect(service.settleVerifiedEvent(PaymentProvider.ORANGE_MONEY, event))
      .rejects.toBeInstanceOf(ConflictException);
    expect(tx.order.update).not.toHaveBeenCalled();
    expect(tx.orderGroup.update).not.toHaveBeenCalled();
  });

  it('acknowledges an identical webhook event without repeating settlement', async () => {
    const payloadHash = require('crypto').createHash('sha256').update(JSON.stringify(event)).digest('hex');
    prisma.paymentWebhookEvent.findUnique.mockResolvedValue({ payloadHash });

    await expect(service.settleVerifiedEvent(PaymentProvider.ORANGE_MONEY, event))
      .resolves.toEqual({ accepted: true, duplicate: true });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
