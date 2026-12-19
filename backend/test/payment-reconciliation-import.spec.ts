import { PaymentProvider, PaymentTransactionStatus, ReconciliationLineStatus } from '@prisma/client';
import { PaymentReconciliationService } from '../src/payment-reconciliation/payment-reconciliation.service';

describe('Payment reconciliation import', () => {
  it('does not link the same internal payment to two rows in one provider statement', async () => {
    const payment = {
      id: 'payment-1',
      amount: 15000,
      currency: 'XOF',
      status: PaymentTransactionStatus.PAID,
      externalTransactionId: 'EXT-1',
      providerReference: 'REF-1',
    };
    const prisma: any = {
      paymentReconciliationBatch: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn(({ data }) => Promise.resolve({ ...data, lines: data.lines.create })),
      },
      paymentReconciliationLine: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      paymentTransaction: {
        findMany: jest.fn(({ where }) => Promise.resolve(
          where.externalTransactionId === payment.externalTransactionId || where.providerReference === payment.providerReference ? [payment] : [],
        )),
      },
    };
    const service = new PaymentReconciliationService(prisma);
    const csv = [
      'transactionId,reference,date,amount,currency,status',
      'EXT-1,REF-1,15/12/2026,15000,XOF,SUCCESS',
      'EXT-1,REF-2,15/12/2026,15000,XOF,SUCCESS',
    ].join('\n');
    const buffer = Buffer.from(csv);

    const batch: any = await service.import(
      PaymentProvider.ORANGE_MONEY,
      { buffer, originalname: 'orange.csv', size: buffer.length },
      { id: 'admin-1' } as any,
    );

    expect(batch.lines).toHaveLength(2);
    expect(batch.lines[0].status).toBe(ReconciliationLineStatus.MATCHED);
    expect(batch.lines[0].paymentTransactionId).toBe('payment-1');
    expect(batch.lines[1].status).toBe(ReconciliationLineStatus.DUPLICATE);
    expect(batch.lines[1].paymentTransactionId).toBeNull();
    expect(batch.matchedRows).toBe(1);
    expect(batch.exceptionRows).toBe(1);
  });
});
