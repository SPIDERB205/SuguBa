import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ExpenseCategory, ExpensePaymentMethod, ExpenseStatus, LedgerAccount, LedgerDirection, LedgerEntryType } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RequestUser } from '../common/types/request-user.type';

type CreateExpenseInput = {
  title: string; description?: string; category: ExpenseCategory; amount: number;
  vendor?: string; reference?: string; expenseDate: string;
};
type ListExpenseInput = { page: number; limit: number; status?: ExpenseStatus; category?: ExpenseCategory; q?: string; from?: Date; to?: Date };

@Injectable()
export class ExpensesService {
  constructor(private readonly prisma: PrismaService) {}

  async dashboard() {
    const [groups, paid, pending] = await Promise.all([
      this.prisma.expense.groupBy({ by: ['status'], _count: { _all: true }, _sum: { amount: true } }),
      this.prisma.expense.aggregate({ where: { status: ExpenseStatus.PAID }, _sum: { amount: true }, _count: { _all: true } }),
      this.prisma.expense.aggregate({ where: { status: ExpenseStatus.PENDING_APPROVAL }, _sum: { amount: true }, _count: { _all: true } }),
    ]);
    return { byStatus: groups, paidAmount: paid._sum.amount ?? 0, paidCount: paid._count._all, pendingAmount: pending._sum.amount ?? 0, pendingCount: pending._count._all };
  }

  async list(input: ListExpenseInput) {
    const where = {
      ...(input.status ? { status: input.status } : {}),
      ...(input.category ? { category: input.category } : {}),
      ...(input.from || input.to ? { expenseDate: { ...(input.from ? { gte: input.from } : {}), ...(input.to ? { lte: input.to } : {}) } } : {}),
      ...(input.q ? { OR: [
        { title: { contains: input.q, mode: 'insensitive' as const } },
        { vendor: { contains: input.q, mode: 'insensitive' as const } },
        { reference: { contains: input.q, mode: 'insensitive' as const } },
      ] } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.expense.findMany({
        where, orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }],
        skip: (input.page - 1) * input.limit, take: input.limit,
        include: { createdBy: { select: { id: true, name: true } }, approvedBy: { select: { id: true, name: true } }, paidBy: { select: { id: true, name: true } }, attachments: true },
      }),
      this.prisma.expense.count({ where }),
    ]);
    return { items, pagination: { page: input.page, limit: input.limit, total, totalPages: Math.ceil(total / input.limit) } };
  }

  async findOne(id: string) {
    const expense = await this.prisma.expense.findUnique({
      where: { id },
      include: {
        createdBy: { select: { id: true, name: true } }, approvedBy: { select: { id: true, name: true } }, paidBy: { select: { id: true, name: true } },
        attachments: { orderBy: { createdAt: 'asc' } },
        approvals: { include: { actor: { select: { id: true, name: true } } }, orderBy: { createdAt: 'desc' } },
        audits: { include: { actor: { select: { id: true, name: true } } }, orderBy: { createdAt: 'desc' } },
      },
    });
    if (!expense) throw new NotFoundException('Dépense introuvable.');
    return expense;
  }

  async create(input: CreateExpenseInput, actor: RequestUser) {
    if (!Number.isInteger(input.amount) || input.amount <= 0 || input.amount > 999999999999) throw new BadRequestException('Le montant doit être positif et valide.');
    const date = new Date(input.expenseDate);
    if (Number.isNaN(date.getTime())) throw new BadRequestException('Date de dépense invalide.');
    const created = await this.prisma.expense.create({
      data: {
        title: input.title.trim(), description: input.description?.trim() || null, category: input.category,
        amount: input.amount.toFixed(2), vendor: input.vendor?.trim() || null, reference: input.reference?.trim() || null,
        expenseDate: date, createdById: actor.id,
        audits: { create: { actorId: actor.id, action: 'CREATED', toStatus: ExpenseStatus.DRAFT, note: 'Brouillon créé.' } },
      },
      select: { id: true },
    });
    return this.findOne(created.id);
  }

  async submit(id: string, actor: RequestUser) {
    const current = await this.findOne(id);
    if (current.status !== ExpenseStatus.DRAFT && current.status !== ExpenseStatus.REJECTED) throw new BadRequestException('Seul un brouillon ou une dépense rejetée peut être soumise.');
    await this.prisma.$transaction(async tx => {
      const changed = await tx.expense.updateMany({
        where: { id, status: { in: [ExpenseStatus.DRAFT, ExpenseStatus.REJECTED] } },
        data: { status: ExpenseStatus.PENDING_APPROVAL, submittedAt: new Date(), rejectionReason: null, approvedById: null, approvedAt: null },
      });
      if (changed.count !== 1) throw new BadRequestException('La dépense a déjà changé de statut.');
      await tx.expenseAudit.create({ data: { expenseId: id, actorId: actor.id, action: 'SUBMITTED', fromStatus: current.status, toStatus: ExpenseStatus.PENDING_APPROVAL } });
    });
    await this.prisma.notification.create({
      data: {
        userId: current.createdById,
        type: 'EXPENSE_SUBMITTED',
        title: 'Dépense soumise',
        message: `La dépense « ${current.title} » a été soumise pour approbation.`,
        link: '/expenses',
      },
    });
    return this.findOne(id);
  }
  async approve(id: string, comment: string | undefined, actor: RequestUser) {
    const current = await this.findOne(id);
    if (current.status !== ExpenseStatus.PENDING_APPROVAL) throw new BadRequestException('Cette dépense n’attend pas une approbation.');
    if (current.createdById === actor.id) throw new BadRequestException('Le créateur ne peut pas approuver sa propre dépense.');
    await this.prisma.$transaction(async tx => {
      const changed = await tx.expense.updateMany({ where: { id, status: ExpenseStatus.PENDING_APPROVAL }, data: { status: ExpenseStatus.APPROVED, approvedById: actor.id, approvedAt: new Date() } });
      if (changed.count !== 1) throw new BadRequestException('La dépense a déjà été traitée.');
      await tx.expenseApproval.create({ data: { expenseId: id, actorId: actor.id, decision: 'APPROVED', comment: comment?.trim() || null } });
      await tx.expenseAudit.create({ data: { expenseId: id, actorId: actor.id, action: 'APPROVED', fromStatus: current.status, toStatus: ExpenseStatus.APPROVED, note: comment?.trim() || null } });
    });
    await this.prisma.notification.create({
      data: {
        userId: current.createdById,
        type: 'EXPENSE_APPROVED',
        title: 'Dépense approuvée',
        message: `La dépense « ${current.title} » a été approuvée.`,
        link: '/expenses',
      },
    });
    return this.findOne(id);
  }
  async reject(id: string, reason: string, actor: RequestUser) {
    const current = await this.findOne(id);
    if (current.status !== ExpenseStatus.PENDING_APPROVAL) throw new BadRequestException('Cette dépense n’attend pas une approbation.');
    if (current.createdById === actor.id) throw new BadRequestException('Le créateur ne peut pas rejeter sa propre dépense.');
    if (!reason.trim()) throw new BadRequestException('Le motif du rejet est obligatoire.');
    await this.prisma.$transaction(async tx => {
      const changed = await tx.expense.updateMany({ where: { id, status: ExpenseStatus.PENDING_APPROVAL }, data: { status: ExpenseStatus.REJECTED, rejectionReason: reason.trim(), approvedById: null, approvedAt: null } });
      if (changed.count !== 1) throw new BadRequestException('La dépense a déjà été traitée.');
      await tx.expenseApproval.create({ data: { expenseId: id, actorId: actor.id, decision: 'REJECTED', comment: reason.trim() } });
      await tx.expenseAudit.create({ data: { expenseId: id, actorId: actor.id, action: 'REJECTED', fromStatus: current.status, toStatus: ExpenseStatus.REJECTED, note: reason.trim() } });
    });
    await this.prisma.notification.create({
      data: {
        userId: current.createdById,
        type: 'EXPENSE_REJECTED',
        title: 'Dépense rejetée',
        message: `La dépense « ${current.title} » a été rejetée : ${reason.trim()}.`,
        link: '/expenses',
      },
    });
    return this.findOne(id);
  }
  async markPaid(id: string, method: ExpensePaymentMethod, paymentReference: string, actor: RequestUser) {
    const current = await this.findOne(id);
    if (current.status !== ExpenseStatus.APPROVED) throw new BadRequestException('Seule une dépense approuvée peut être marquée comme payée.');
    if (!paymentReference.trim()) throw new BadRequestException('La référence du paiement est obligatoire.');
    const journalId = randomUUID();
    const counterAccount = method === ExpensePaymentMethod.MOBILE_MONEY ? LedgerAccount.MOBILE_MONEY_CLEARING : LedgerAccount.CASH_BANK;
    await this.prisma.$transaction(async tx => {
      const changed = await tx.expense.updateMany({
        where: { id, status: ExpenseStatus.APPROVED },
        data: { status: ExpenseStatus.PAID, paidById: actor.id, paidAt: new Date(), paymentMethod: method, paymentReference: paymentReference.trim() },
      });
      if (changed.count !== 1) throw new BadRequestException('La dépense a déjà été payée ou modifiée.');
      await tx.ledgerEntry.createMany({ data: [
        { journalId, expenseId: id, type: LedgerEntryType.EXPENSE_PAYMENT, account: LedgerAccount.OPERATING_EXPENSE, direction: LedgerDirection.DEBIT, amount: current.amount, currency: current.currency, idempotencyKey: `expense:${id}:payment:debit`, metadata: { title: current.title, paymentMethod: method, paymentReference: paymentReference.trim() } },
        { journalId, expenseId: id, type: LedgerEntryType.EXPENSE_PAYMENT, account: counterAccount, direction: LedgerDirection.CREDIT, amount: current.amount, currency: current.currency, idempotencyKey: `expense:${id}:payment:credit`, metadata: { title: current.title, paymentMethod: method, paymentReference: paymentReference.trim() } },
      ] });
      await tx.expenseAudit.create({ data: { expenseId: id, actorId: actor.id, action: 'MARKED_PAID', fromStatus: current.status, toStatus: ExpenseStatus.PAID, note: paymentReference.trim(), details: { method, journalId } } });
    });
    await this.prisma.notification.create({
      data: {
        userId: current.createdById,
        type: 'EXPENSE_PAID',
        title: 'Dépense payée',
        message: `La dépense « ${current.title} » a été marquée comme payée.`,
        link: '/expenses',
      },
    });
    return this.findOne(id);
  }
  async getAttachment(id: string, attachmentId: string) {
    const attachment = await this.prisma.expenseAttachment.findFirst({ where: { id: attachmentId, expenseId: id } });
    if (!attachment) throw new NotFoundException('Justificatif introuvable.');
    return attachment;
  }

  async addAttachments(id: string, files: Array<{ id: string; url: string; storageKey: string; originalName: string; mimeType: string; size: number }>, actor: RequestUser) {
    await this.prisma.$transaction(async tx => {
      const expense = await tx.expense.findUnique({ where: { id }, select: { status: true } });
      if (!expense) throw new NotFoundException('Dépense introuvable.');
      if (expense.status !== ExpenseStatus.DRAFT && expense.status !== ExpenseStatus.REJECTED) throw new BadRequestException('Les justificatifs ne peuvent être ajoutés qu’à un brouillon ou une dépense rejetée.');
      await tx.expenseAttachment.createMany({ data: files.map(file => ({ expenseId: id, ...file })) });
      await tx.expenseAudit.create({ data: { expenseId: id, actorId: actor.id, action: 'ATTACHMENTS_ADDED', details: { count: files.length } } });
    });
    return this.findOne(id);
  }
}
