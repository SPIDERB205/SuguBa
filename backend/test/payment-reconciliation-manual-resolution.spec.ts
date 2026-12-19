import { BadRequestException, ConflictException } from '@nestjs/common';
import { PaymentProvider, PaymentTransactionStatus, Prisma, ReconciliationLineStatus } from '@prisma/client';
import { PaymentReconciliationService } from '../src/payment-reconciliation/payment-reconciliation.service';

describe('Payment reconciliation manual resolution', () => {
  const actor = { id: 'admin-1', role: 'ADMIN' } as any;
  const line = {
    id: 'line-1',
    batchId: 'batch-1',
    amount: 15000,
    currency: 'XOF',
    status: ReconciliationLineStatus.AMOUNT_MISMATCH,
    externalTransactionId: 'EXT-123',
    providerReference: 'REF-123',
    batch: { id: 'batch-1', provider: PaymentProvider.ORANGE_MONEY, totalRows: 1, matchedRows: 0 },
  };
  const payment = {
    id: 'payment-1',
    provider: PaymentProvider.ORANGE_MONEY,
    status: PaymentTransactionStatus.PAID,
    amount: 15000,
    currency: 'XOF',
    externalTransactionId: 'EXT-123',
    providerReference: 'REF-123',
  };

  function setup(overrides: Record<string, any> = {}) {
    const tx: any = {
      paymentReconciliationLine: {
        findUnique: jest.fn().mockResolvedValue(line),
        findFirst: jest.fn().mockResolvedValue(null),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      paymentTransaction: { findUnique: jest.fn().mockResolvedValue(payment) },
      paymentReconciliationBatch: { update: jest.fn().mockResolvedValue({}) },
      paymentReconciliationDecision: { create: jest.fn().mockResolvedValue({ id: 'decision-1' }) },
      ...overrides,
    };
    const prisma: any = { $transaction: jest.fn((callback: (client: any) => any) => callback(tx)) };
    return { tx, prisma, service: new PaymentReconciliationService(prisma) };
  }

  const match = (paymentTransactionId = 'payment-1') => ({
    decision: 'MATCH' as const,
    reason: 'Référence confirmée sur le relevé opérateur',
    paymentTransactionId,
  });

  it('accepts a compatible transaction and records the audited decision', async () => {
    const { tx, service } = setup();

    await expect(service.resolveLine('line-1', match(), actor)).resolves.toEqual({ id: 'decision-1' });

    expect(tx.paymentReconciliationLine.updateMany).toHaveBeenCalledWith({
      where: { id: 'line-1', status: { not: ReconciliationLineStatus.MATCHED } },
      data: { status: ReconciliationLineStatus.MATCHED, paymentTransactionId: 'payment-1', difference: null },
    });
    expect(tx.paymentReconciliationBatch.update).toHaveBeenCalledWith({
      where: { id: 'batch-1' },
      data: { matchedRows: { increment: 1 }, exceptionRows: { decrement: 1 } },
    });
    expect(tx.paymentReconciliationDecision.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        lineId: 'line-1',
        actorId: 'admin-1',
        decision: 'MATCH',
        previousStatus: ReconciliationLineStatus.AMOUNT_MISMATCH,
        paymentTransactionId: 'payment-1',
        reason: 'Référence confirmée sur le relevé opérateur',
      }),
      include: { actor: { select: { id: true, name: true } } },
    });
  });

  it('rejects a concurrent attempt to claim a line already matched by another administrator', async () => {
    const { tx, service } = setup({
      paymentReconciliationLine: {
        findUnique: jest.fn().mockResolvedValue(line),
        findFirst: jest.fn().mockResolvedValue(null),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    });

    await expect(service.resolveLine('line-1', match(), actor)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.paymentReconciliationBatch.update).not.toHaveBeenCalled();
    expect(tx.paymentReconciliationDecision.create).not.toHaveBeenCalled();
  });

  it('converts a database uniqueness conflict into a reconciliation conflict', async () => {
    const prismaError = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
      code: 'P2002',
      clientVersion: 'test',
    });
    const { service } = setup();
    const prisma = (service as any).prisma;
    prisma.$transaction.mockRejectedValue(prismaError);

    await expect(service.resolveLine('line-1', match(), actor)).rejects.toBeInstanceOf(ConflictException);
    await expect(service.resolveLine('line-1', match(), actor)).rejects.toThrow(
      'Cette transaction est déjà liée à une autre ligne de rapprochement.',
    );
  });

  it('rejects a transaction with a different amount', async () => {
    const wrongAmount = { ...payment, amount: 14900 };
    const { tx, service } = setup({ paymentTransaction: { findUnique: jest.fn().mockResolvedValue(wrongAmount) } });

    await expect(service.resolveLine('line-1', match(), actor)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.paymentReconciliationLine.updateMany).not.toHaveBeenCalled();
    expect(tx.paymentReconciliationDecision.create).not.toHaveBeenCalled();
  });

  it('rejects a transaction from a different mobile-money provider', async () => {
    const wrongProvider = { ...payment, provider: PaymentProvider.WAVE };
    const { tx, service } = setup({ paymentTransaction: { findUnique: jest.fn().mockResolvedValue(wrongProvider) } });

    await expect(service.resolveLine('line-1', match(), actor)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.paymentReconciliationLine.updateMany).not.toHaveBeenCalled();
  });

  it('rejects a transaction when the operator transaction ID contradicts the imported line', async () => {
    const contradictoryId = { ...payment, externalTransactionId: 'EXT-OTHER' };
    const { tx, service } = setup({ paymentTransaction: { findUnique: jest.fn().mockResolvedValue(contradictoryId) } });

    await expect(service.resolveLine('line-1', match(), actor)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.paymentReconciliationLine.updateMany).not.toHaveBeenCalled();
  });

  it('rejects a transaction when the provider reference contradicts the imported line', async () => {
    const contradictoryReference = { ...payment, providerReference: 'REF-OTHER' };
    const { tx, service } = setup({ paymentTransaction: { findUnique: jest.fn().mockResolvedValue(contradictoryReference) } });

    await expect(service.resolveLine('line-1', match(), actor)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.paymentReconciliationLine.updateMany).not.toHaveBeenCalled();
  });

  it('rejects a line that has already been reconciled', async () => {
    const reconciledLine = { ...line, status: ReconciliationLineStatus.MATCHED };
    const { tx, service } = setup({
      paymentReconciliationLine: {
        findUnique: jest.fn().mockResolvedValue(reconciledLine),
        findFirst: jest.fn(),
        updateMany: jest.fn(),
      },
    });

    await expect(service.resolveLine('line-1', match(), actor)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.paymentTransaction.findUnique).not.toHaveBeenCalled();
    expect(tx.paymentReconciliationDecision.create).not.toHaveBeenCalled();
  });

  it('rejects a payment already linked to another reconciliation line', async () => {
    const { tx, service } = setup({
      paymentReconciliationLine: {
        findUnique: jest.fn().mockResolvedValue(line),
        findFirst: jest.fn().mockResolvedValue({ id: 'other-line' }),
        updateMany: jest.fn(),
      },
    });

    await expect(service.resolveLine('line-1', match(), actor)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.paymentReconciliationLine.updateMany).not.toHaveBeenCalled();
    expect(tx.paymentReconciliationDecision.create).not.toHaveBeenCalled();
  });

  it('rejects a transaction with a different currency', async () => {
    const wrongCurrency = { ...payment, currency: 'EUR' };
    const { tx, service } = setup({ paymentTransaction: { findUnique: jest.fn().mockResolvedValue(wrongCurrency) } });

    await expect(service.resolveLine('line-1', match(), actor)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.paymentReconciliationLine.updateMany).not.toHaveBeenCalled();
  });

  it('rejects a transaction that is not marked as paid', async () => {
    const unpaid = { ...payment, status: PaymentTransactionStatus.PENDING };
    const { tx, service } = setup({ paymentTransaction: { findUnique: jest.fn().mockResolvedValue(unpaid) } });

    await expect(service.resolveLine('line-1', match(), actor)).rejects.toBeInstanceOf(ConflictException);
    expect(tx.paymentReconciliationLine.updateMany).not.toHaveBeenCalled();
  });

  it('records a rejection decision without changing the imported line or batch totals', async () => {
    const { tx, service } = setup();

    await expect(service.resolveLine('line-1', {
      decision: 'REJECT',
      reason: 'Justificatif opérateur non probant',
    }, actor)).resolves.toEqual({ id: 'decision-1' });

    expect(tx.paymentTransaction.findUnique).not.toHaveBeenCalled();
    expect(tx.paymentReconciliationLine.updateMany).not.toHaveBeenCalled();
    expect(tx.paymentReconciliationBatch.update).not.toHaveBeenCalled();
    expect(tx.paymentReconciliationDecision.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        lineId: 'line-1',
        actorId: 'admin-1',
        decision: 'REJECT',
        previousStatus: ReconciliationLineStatus.AMOUNT_MISMATCH,
        paymentTransactionId: null,
      }),
      include: { actor: { select: { id: true, name: true } } },
    });
  });

});

describe('Payment reconciliation candidate search', () => {
  const line = {
    id: 'line-1',
    amount: 15000,
    currency: 'XOF',
    status: ReconciliationLineStatus.AMOUNT_MISMATCH,
    externalTransactionId: 'EXT-123',
    providerReference: 'REF-123',
    batch: { provider: PaymentProvider.ORANGE_MONEY },
  };
  const candidate = {
    id: 'payment-1',
    provider: PaymentProvider.ORANGE_MONEY,
    status: PaymentTransactionStatus.PAID,
    amount: 15000,
    currency: 'XOF',
    externalTransactionId: 'EXT-123',
    providerReference: 'REF-123',
  };

  function setup(payments: any[] = [candidate], lineOverride: any = line) {
    const prisma: any = {
      paymentReconciliationLine: { findUnique: jest.fn().mockResolvedValue(lineOverride) },
      paymentTransaction: { findMany: jest.fn().mockResolvedValue(payments) },
    };
    return { prisma, service: new PaymentReconciliationService(prisma) };
  }

  it('returns a compatible paid transaction for the same operator, amount and references', async () => {
    const { prisma, service } = setup();

    await expect(service.candidates('line-1', 'EXT-123')).resolves.toEqual([candidate]);
    expect(prisma.paymentTransaction.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        provider: PaymentProvider.ORANGE_MONEY,
        status: PaymentTransactionStatus.PAID,
        currency: 'XOF',
        amount: 15000,
      }),
      take: 10,
    }));
  });

  it('does not return a candidate whose provider reference contradicts the imported line', async () => {
    const contradictory = { ...candidate, providerReference: 'REF-OTHER' };
    const { service } = setup([contradictory]);

    await expect(service.candidates('line-1', 'EXT-123')).resolves.toEqual([]);
  });

  it('restricts the candidate query to the imported operator and exact amount', async () => {
    const { prisma, service } = setup([]);

    await expect(service.candidates('line-1', 'EXT-123')).resolves.toEqual([]);
    const query = prisma.paymentTransaction.findMany.mock.calls[0][0].where;
    expect(query.provider).toBe(PaymentProvider.ORANGE_MONEY);
    expect(query.amount).toBe(15000);
    expect(query.status).toBe(PaymentTransactionStatus.PAID);
  });

  it('requires at least three characters for candidate search', async () => {
    const { prisma, service } = setup();

    await expect(service.candidates('line-1', 'AB')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.paymentTransaction.findMany).not.toHaveBeenCalled();
  });

  it('refuses candidate search for a line already reconciled', async () => {
    const reconciled = { ...line, status: ReconciliationLineStatus.MATCHED };
    const { prisma, service } = setup([], reconciled);

    await expect(service.candidates('line-1', 'EXT-123')).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.paymentTransaction.findMany).not.toHaveBeenCalled();
  });
});
