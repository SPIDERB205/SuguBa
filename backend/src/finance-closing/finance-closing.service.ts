import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, FinancePeriodStatus, PaymentRefundStatus, PaymentTransactionStatus, MerchantPayoutStatus } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RequestUser } from '../common/types/request-user.type';

@Injectable()
export class FinanceClosingService {
  constructor(private readonly prisma: PrismaService) {}

  private range(month: string) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new BadRequestException('Mois invalide (format AAAA-MM).');
    const [year, m] = month.split('-').map(Number);
    return { startsAt: new Date(Date.UTC(year, m - 1, 1)), endsAt: new Date(Date.UTC(year, m, 1)) };
  }

  async list() {
    return this.prisma.financePeriod.findMany({
      orderBy: { startsAt: 'desc' }, take: 36,
      include: { createdBy: { select: { id: true, name: true } }, approvedBy: { select: { id: true, name: true } }, lockedBy: { select: { id: true, name: true } } },
    });
  }

  async create(month: string, actor: RequestUser) {
    const { startsAt, endsAt } = this.range(month);
    const overlap = await this.prisma.financePeriod.findFirst({ where: { startsAt: { lt: endsAt }, endsAt: { gt: startsAt } } });
    if (overlap) throw new BadRequestException('Une période existe déjà pour ce mois.');
    const period = await this.prisma.financePeriod.create({
      data: { id: randomUUID(), periodKey: month, startsAt, endsAt, createdById: actor.id,
        audits: { create: { actorId: actor.id, action: 'CREATED', details: { month } } } },
    });
    return this.detail(period.id);
  }

  async detail(id: string, db: Prisma.TransactionClient | PrismaService = this.prisma) {
    const period = await db.financePeriod.findUnique({
      where: { id }, include: {
        createdBy: { select: { id: true, name: true } }, approvedBy: { select: { id: true, name: true } },
        lockedBy: { select: { id: true, name: true } },
        audits: { include: { actor: { select: { id: true, name: true } } }, orderBy: { createdAt: 'desc' } },
      },
    });
    if (!period) throw new NotFoundException('Période comptable introuvable.');
    return period;
  }

  async checklist(id: string, db: Prisma.TransactionClient | PrismaService = this.prisma) {
    const period = await this.detail(id, db);
    const where = { createdAt: { gte: period.startsAt, lt: period.endsAt } };
    const [entries, pendingPayments, pendingRefunds, pendingPayouts, pendingExpenses] = await Promise.all([
      db.ledgerEntry.findMany({ where, select: { journalId: true, currency: true, direction: true, amount: true } }),
      db.paymentTransaction.count({ where: { createdAt: where.createdAt, status: { in: [PaymentTransactionStatus.PENDING, PaymentTransactionStatus.PROCESSING] } } }),
      db.paymentRefund.count({ where: { createdAt: where.createdAt, status: { in: [PaymentRefundStatus.PENDING, PaymentRefundStatus.PROCESSING] } } }),
      db.merchantPayout.count({ where: { createdAt: where.createdAt, status: { in: [MerchantPayoutStatus.REQUESTED, MerchantPayoutStatus.PROCESSING] } } }),
      db.expense.count({ where: { expenseDate: { gte: period.startsAt, lt: period.endsAt }, status: { in: ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED'] } } }),
    ]);
    // Decimal amounts are stored with two fractional digits. Accumulate in integer
    // minor units so floating-point rounding cannot hide or invent a journal imbalance.
    const journals = new Map<string, { debit: number; credit: number }>();
    let debitMinorTotal = 0, creditMinorTotal = 0;
    for (const entry of entries) {
      const amountMinor = Math.round(Number(entry.amount) * 100);
      const key = entry.journalId + ':' + entry.currency;
      const current = journals.get(key) ?? { debit: 0, credit: 0 };
      if (entry.direction === 'DEBIT') { current.debit += amountMinor; debitMinorTotal += amountMinor; }
      else { current.credit += amountMinor; creditMinorTotal += amountMinor; }
      journals.set(key, current);
    }
    const unbalancedJournals = [...journals.values()].filter(x => x.debit !== x.credit).length;
    const debitTotal = debitMinorTotal / 100;
    const creditTotal = creditMinorTotal / 100;
    const checks = [
      { key: 'journals', label: 'Équilibre des journaux débit/crédit', count: unbalancedJournals, blocking: unbalancedJournals > 0 },
      { key: 'payments', label: 'Paiements Mobile Money en attente', count: pendingPayments, blocking: pendingPayments > 0 },
      { key: 'refunds', label: 'Remboursements en attente', count: pendingRefunds, blocking: pendingRefunds > 0 },
      { key: 'payouts', label: 'Reversements commerçants en attente', count: pendingPayouts, blocking: pendingPayouts > 0 },
      { key: 'expenses', label: 'Dépenses non finalisées', count: pendingExpenses, blocking: pendingExpenses > 0 },
    ];
    return { periodId: id, checks, canPrepare: checks.every(x => !x.blocking), totals: { debit: debitTotal, credit: creditTotal, entries: entries.length, journals: journals.size }, unresolved: { pendingPayments, pendingRefunds, pendingPayouts, pendingExpenses }, unbalancedJournals };
  }

  async prepare(id: string, actor: RequestUser) {
    const period = await this.detail(id);
    if (period.status !== FinancePeriodStatus.OPEN && period.status !== FinancePeriodStatus.READY) throw new BadRequestException('Cette période ne peut plus être préparée.');
    const report = await this.checklist(id);
    if (!report.canPrepare) throw new BadRequestException('La checklist contient des contrôles bloquants.');
    await this.prisma.$transaction(async tx => {
      const changed = await tx.financePeriod.updateMany({ where: { id, status: { in: [FinancePeriodStatus.OPEN, FinancePeriodStatus.READY] } }, data: { status: FinancePeriodStatus.READY, debitTotal: report.totals.debit.toFixed(2), creditTotal: report.totals.credit.toFixed(2) } });
      if (changed.count !== 1) throw new BadRequestException('La période a changé de statut.');
      await tx.financePeriodAudit.create({ data: { periodId: id, actorId: actor.id, action: 'PREPARED', details: report as any } });
    });
    return this.detail(id);
  }

  async approve(id: string, actor: RequestUser) {
    const period = await this.detail(id);
    if (period.status !== FinancePeriodStatus.READY) throw new BadRequestException('La période doit être préparée avant approbation.');
    if (period.createdById === actor.id) throw new BadRequestException('Le créateur ne peut pas approuver sa propre clôture.');
    const report = await this.checklist(id);
    if (!report.canPrepare) throw new BadRequestException('Les contrôles ne sont plus conformes.');
    await this.prisma.$transaction(async tx => {
      const changed = await tx.financePeriod.updateMany({ where: { id, status: FinancePeriodStatus.READY }, data: { status: FinancePeriodStatus.APPROVED, approvedById: actor.id, approvedAt: new Date() } });
      if (changed.count !== 1) throw new BadRequestException('La période a déjà été traitée.');
      await tx.financePeriodAudit.create({ data: { periodId: id, actorId: actor.id, action: 'APPROVED', details: report as any } });
    });
    await this.prisma.notification.create({
      data: {
        userId: period.createdById,
        type: 'FINANCE_PERIOD_APPROVED',
        title: 'Clôture financière approuvée',
        message: `La clôture financière de ${period.periodKey} a été approuvée.`,
        link: '/finance/closing',
      },
    });
    return this.detail(id);
  }

  async lock(id: string, actor: RequestUser) {
    const period = await this.detail(id);
    if (period.status !== FinancePeriodStatus.APPROVED) throw new BadRequestException('La période doit être approuvée avant verrouillage.');
    const report = await this.checklist(id);
    if (!report.canPrepare) throw new BadRequestException('Les contrôles ne sont plus conformes.');
    const snapshot = { generatedAt: new Date().toISOString(), periodKey: period.periodKey, totals: report.totals, checks: report.checks, unresolved: report.unresolved };
    await this.prisma.$transaction(async tx => {
      const changed = await tx.financePeriod.updateMany({ where: { id, status: FinancePeriodStatus.APPROVED }, data: {
        status: FinancePeriodStatus.LOCKED, lockedById: actor.id, lockedAt: new Date(),
        debitTotal: report.totals.debit.toFixed(2), creditTotal: report.totals.credit.toFixed(2), snapshot: snapshot as any,
      } });
      if (changed.count !== 1) throw new BadRequestException('La période a déjà été verrouillée.');
      // Recalcule après acquisition du verrou de ligne : le trigger bloque désormais toute nouvelle écriture concurrente.
      const finalReport = await this.checklist(id, tx);
      if (!finalReport.canPrepare) throw new BadRequestException('Les contrôles ont changé pendant le verrouillage.');
      const finalSnapshot = { generatedAt: new Date().toISOString(), periodKey: period.periodKey, totals: finalReport.totals, checks: finalReport.checks, unresolved: finalReport.unresolved };
      await tx.financePeriod.update({ where: { id }, data: {
        debitTotal: finalReport.totals.debit.toFixed(2), creditTotal: finalReport.totals.credit.toFixed(2), snapshot: finalSnapshot as any,
      } });
      await tx.financePeriodAudit.create({ data: { periodId: id, actorId: actor.id, action: 'LOCKED', details: finalSnapshot as any } });
    });
    await this.prisma.notification.create({
      data: {
        userId: period.createdById,
        type: 'FINANCE_PERIOD_LOCKED',
        title: 'Clôture financière verrouillée',
        message: `La clôture financière de ${period.periodKey} est maintenant verrouillée.`,
        link: '/finance/closing',
      },
    });
    return this.detail(id);
  }
}
