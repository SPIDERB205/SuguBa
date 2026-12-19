import { FinancePeriodStatus } from '@prisma/client';
import { FinanceClosingService } from '../src/finance-closing/finance-closing.service';

const period = (status: FinancePeriodStatus, createdById = 'creator') => ({
  id: 'period-1',
  periodKey: '2026-12',
  startsAt: new Date('2026-12-01T00:00:00.000Z'),
  endsAt: new Date('2027-01-01T00:00:00.000Z'),
  status,
  createdById,
  createdBy: { id: createdById, name: 'Creator' },
  approvedBy: null,
  lockedBy: null,
  audits: [],
});

const emptyCounts = () => ({
  paymentTransaction: { count: jest.fn().mockResolvedValue(0) },
  paymentRefund: { count: jest.fn().mockResolvedValue(0) },
  merchantPayout: { count: jest.fn().mockResolvedValue(0) },
  expense: { count: jest.fn().mockResolvedValue(0) },
});

describe('FinanceClosingService', () => {
  it('checks journal balance per journal and currency using integer minor units', async () => {
    const prisma: any = {
      financePeriod: { findUnique: jest.fn().mockResolvedValue(period(FinancePeriodStatus.OPEN)) },
      ledgerEntry: { findMany: jest.fn().mockResolvedValue([
        { journalId: 'j-1', currency: 'XOF', direction: 'DEBIT', amount: '100.10' },
        { journalId: 'j-1', currency: 'XOF', direction: 'CREDIT', amount: '100.10' },
        { journalId: 'j-2', currency: 'XOF', direction: 'DEBIT', amount: '0.10' },
        { journalId: 'j-2', currency: 'XOF', direction: 'CREDIT', amount: '0.09' },
        { journalId: 'j-1', currency: 'EUR', direction: 'DEBIT', amount: '1.00' },
        { journalId: 'j-1', currency: 'EUR', direction: 'CREDIT', amount: '1.00' },
      ]) },
      ...emptyCounts(),
    };
    const service = new FinanceClosingService(prisma);

    const result = await service.checklist('period-1');

    expect(result.totals).toEqual({ debit: 101.2, credit: 101.19, entries: 6, journals: 3 });
    expect(result.unbalancedJournals).toBe(1);
    expect(result.canPrepare).toBe(false);
    expect(result.checks.find((check: any) => check.key === 'journals')).toMatchObject({ count: 1, blocking: true });
  });

  it('prevents the creator from approving their own period', async () => {
    const prisma: any = {
      financePeriod: { findUnique: jest.fn().mockResolvedValue(period(FinancePeriodStatus.READY)) },
    };
    const service = new FinanceClosingService(prisma);

    await expect(service.approve('period-1', { id: 'creator' } as any))
      .rejects.toThrow('Le créateur ne peut pas approuver sa propre clôture.');
  });

  it('rechecks the final checklist through the transaction client and aborts a changed close', async () => {
    const approvedPeriod = period(FinancePeriodStatus.APPROVED);
    const tx: any = {
      financePeriod: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue(approvedPeriod),
        update: jest.fn(),
      },
      financePeriodAudit: { create: jest.fn() },
      ledgerEntry: { findMany: jest.fn().mockResolvedValue([
        { journalId: 'j-1', currency: 'XOF', direction: 'DEBIT', amount: '50.00' },
      ]) },
      ...emptyCounts(),
    };
    const prisma: any = {
      financePeriod: { findUnique: jest.fn().mockResolvedValue(approvedPeriod) },
      ledgerEntry: { findMany: jest.fn().mockResolvedValue([
        { journalId: 'j-1', currency: 'XOF', direction: 'DEBIT', amount: '50.00' },
        { journalId: 'j-1', currency: 'XOF', direction: 'CREDIT', amount: '50.00' },
      ]) },
      ...emptyCounts(),
      $transaction: jest.fn(async (callback: (client: any) => Promise<unknown>) => callback(tx)),
      notification: { create: jest.fn() },
    };
    const service = new FinanceClosingService(prisma);

    await expect(service.lock('period-1', { id: 'approver' } as any))
      .rejects.toThrow('Les contrôles ont changé pendant le verrouillage.');

    expect(tx.ledgerEntry.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.ledgerEntry.findMany).toHaveBeenCalledTimes(1);
    expect(tx.financePeriod.update).not.toHaveBeenCalled();
    expect(tx.financePeriodAudit.create).not.toHaveBeenCalled();
    expect(prisma.notification.create).not.toHaveBeenCalled();
  });

  it('rejects a stale status transition when another administrator already changed the period', async () => {
    const prisma: any = {
      financePeriod: {
        findUnique: jest.fn().mockResolvedValue(period(FinancePeriodStatus.OPEN)),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      ledgerEntry: { findMany: jest.fn().mockResolvedValue([]) },
      ...emptyCounts(),
      $transaction: jest.fn(async (callback: (client: any) => Promise<unknown>) => callback({
        financePeriod: { updateMany: prisma.financePeriod.updateMany },
        financePeriodAudit: { create: jest.fn() },
      })),
    };
    const service = new FinanceClosingService(prisma);

    await expect(service.prepare('period-1', { id: 'admin-1' } as any))
      .rejects.toThrow('La période a changé de statut.');
  });
});
