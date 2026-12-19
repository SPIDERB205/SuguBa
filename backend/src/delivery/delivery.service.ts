import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  DeliveryConfirmationMethod,
  LedgerAccount,
  LedgerDirection,
  LedgerEntryType,
  OrderStatus,
  CommissionStatus,
  CashCollectionStatus,
  Prisma,
  Role,
} from '@prisma/client';
import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { RequestUser } from '../common/types/request-user.type';
import { calculateCommission } from '../commissions/commission-calculator.service';
import { PrismaService } from '../prisma/prisma.service';

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;

@Injectable()
export class DeliveryService {
  constructor(private readonly prisma: PrismaService) {}

  private getOtpSecret(): string {
    const secret = process.env.DELIVERY_OTP_SECRET;
    if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
      throw new ServiceUnavailableException(
        'DELIVERY_OTP_SECRET doit être configuré avec au moins 32 caractères.',
      );
    }
    return secret;
  }

  private hashOtp(orderId: string, otp: string): Buffer {
    return createHmac('sha256', this.getOtpSecret())
      .update(`${orderId}:${otp}`)
      .digest();
  }

  async requestDeliveryOtp(user: RequestUser, orderId: string) {
    if (user.role !== Role.CLIENT && user.role !== Role.MERCHANT) {
      throw new ForbiddenException('Seul le client de la commande peut demander le code.');
    }

    // Until an SMS/WhatsApp provider is configured, never create a production
    // OTP that cannot actually be delivered to the customer.
    if (process.env.NODE_ENV !== 'development' && process.env.NODE_ENV !== 'test') {
      throw new ServiceUnavailableException(
        'Le canal d’envoi du code de livraison (SMS/WhatsApp) n’est pas encore configuré.',
      );
    }

    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Commande introuvable.');
    if (order.customerId !== user.id) throw new ForbiddenException('Cette commande ne vous appartient pas.');
    if (order.status !== OrderStatus.DELIVERING || (!order.paidAt && order.paymentMethod !== 'CASH_ON_DELIVERY') || !order.driverId) {
      throw new ConflictException('Le code est disponible uniquement pour une commande éligible, affectée et en cours de livraison.');
    }
    if (order.deliveryOtpVerifiedAt) {
      throw new ConflictException('La livraison a déjà été confirmée.');
    }

    const now = new Date();
    if (
      order.deliveryOtpRequestedAt &&
      now.getTime() - order.deliveryOtpRequestedAt.getTime() < OTP_RESEND_COOLDOWN_MS
    ) {
      throw new ConflictException('Veuillez attendre avant de demander un nouveau code.');
    }

    const otp = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const issued = await this.prisma.order.updateMany({
      where: {
        id: orderId,
        customerId: user.id,
        status: OrderStatus.DELIVERING,
        driverId: { not: null },
        OR: [
          { deliveryOtpRequestedAt: null },
          { deliveryOtpRequestedAt: { lte: new Date(now.getTime() - OTP_RESEND_COOLDOWN_MS) } },
        ],
      },
      data: {
        deliveryOtpHash: this.hashOtp(orderId, otp).toString('hex'),
        deliveryOtpExpiresAt: new Date(now.getTime() + OTP_TTL_MS),
        deliveryOtpRequestedAt: now,
        deliveryOtpAttempts: 0,
        deliveryOtpVerifiedAt: null,
      },
    });
    if (issued.count !== 1) {
      throw new ConflictException('Un code vient d’être demandé. Veuillez patienter avant de réessayer.');
    }

    // Development-only response so the end-to-end flow can be tested.
    // Production must be wired to a real, verified SMS/WhatsApp provider.
    return {
      message: 'Code de livraison généré (mode développement uniquement).',
      ...(process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test' ? { developmentOtp: otp } : {}),
      expiresAt: new Date(now.getTime() + OTP_TTL_MS).toISOString(),
    };
  }

  async confirmDeliveryWithOtp(user: RequestUser, orderId: string, otp: string) {
    if (user.role !== Role.DRIVER) {
      throw new ForbiddenException('Seul le livreur affecté peut confirmer la livraison avec le code.');
    }
    if (!/^\d{6}$/.test(otp)) throw new BadRequestException('Le code doit contenir 6 chiffres.');

    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Commande introuvable.');
    if (order.driverId !== user.id) throw new ForbiddenException('Cette commande ne vous est pas affectée.');
    if (order.status !== OrderStatus.DELIVERING || (!order.paidAt && order.paymentMethod !== 'CASH_ON_DELIVERY')) {
      throw new ConflictException('La commande n’est pas éligible à une confirmation de livraison.');
    }
    if (order.deliveryOtpVerifiedAt) throw new ConflictException('Ce code a déjà été utilisé.');
    if (!order.deliveryOtpHash || !order.deliveryOtpExpiresAt) {
      throw new BadRequestException('Aucun code de livraison actif.');
    }
    if (order.deliveryOtpExpiresAt.getTime() <= Date.now()) {
      throw new BadRequestException('Le code de livraison a expiré. Le client doit en demander un nouveau.');
    }
    if (order.deliveryOtpAttempts >= MAX_OTP_ATTEMPTS) {
      throw new ForbiddenException('Nombre maximal de tentatives atteint. Demandez un nouveau code au client.');
    }

    // Persist the attempt before returning an error; throwing inside a transaction
    // would roll back the counter and make brute-force protection ineffective.
    const attempt = await this.prisma.order.updateMany({
      where: {
        id: orderId,
        driverId: user.id,
        deliveryOtpVerifiedAt: null,
        deliveryOtpAttempts: { lt: MAX_OTP_ATTEMPTS },
        deliveryOtpHash: order.deliveryOtpHash,
        deliveryOtpExpiresAt: { gt: new Date() },
        status: OrderStatus.DELIVERING,
      },
      data: { deliveryOtpAttempts: { increment: 1 } },
    });
    if (attempt.count !== 1) throw new ConflictException('Le code a déjà été utilisé ou le nombre de tentatives est atteint.');

    const expected = Buffer.from(order.deliveryOtpHash, 'hex');
    const supplied = this.hashOtp(orderId, otp);
    const matches = expected.length === supplied.length && timingSafeEqual(expected, supplied);
    if (!matches) throw new BadRequestException('Code de livraison incorrect.');

    return this.prisma.$transaction(async (tx) => {
      const verified = await tx.order.updateMany({
        where: {
          id: orderId,
          driverId: user.id,
          deliveryOtpVerifiedAt: null,
          deliveryOtpHash: order.deliveryOtpHash,
          deliveryOtpExpiresAt: { gt: new Date() },
          status: OrderStatus.DELIVERING,
        },
        data: { deliveryOtpVerifiedAt: new Date() },
      });
      if (verified.count !== 1) throw new ConflictException('Le code a expiré ou a déjà été validé.');
      return this.settleDelivery(tx, orderId, DeliveryConfirmationMethod.CUSTOMER_OTP);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }


  async listCashCollections(
    user: RequestUser,
    filters: {
      status?: CashCollectionStatus;
      driverId?: string;
      from?: Date;
      to?: Date;
      page?: number;
      limit?: number;
      search?: string;
    },
  ) {
    if (user.role !== Role.ADMIN) throw new ForbiddenException('Réservé à l’administration.');
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 20;
    const where: Prisma.CashCollectionWhereInput = {
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.driverId ? { driverId: filters.driverId } : {}),
      ...(filters.from || filters.to
        ? { createdAt: { ...(filters.from ? { gte: filters.from } : {}), ...(filters.to ? { lte: filters.to } : {}) } }
        : {}),
      ...(filters.search
        ? {
            OR: [
              { id: { contains: filters.search, mode: 'insensitive' } },
              { orderId: { contains: filters.search, mode: 'insensitive' } },
              { order: { shop: { name: { contains: filters.search, mode: 'insensitive' } } } },
              { driver: { name: { contains: filters.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.cashCollection.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true, orderId: true, driverId: true, expectedAmount: true,
          collectedAmount: true, remittedAmount: true, currency: true,
          status: true, declaredAt: true, verifiedAt: true, remittedAt: true,
          disputedAt: true, createdAt: true, updatedAt: true,
          order: { select: { id: true, status: true, paymentMethod: true, totalAmount: true,
            createdAt: true, shop: { select: { id: true, name: true } } } },
          driver: { select: { id: true, name: true, phone: true } },
          verifier: { select: { id: true, name: true } },
          receiver: { select: { id: true, name: true } },
        },
      }),
      this.prisma.cashCollection.count({ where }),
    ]);
    return {
      items,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async listMyCashCollections(user: RequestUser, page = 1, limit = 20) {
    if (user.role !== Role.DRIVER) throw new ForbiddenException('Réservé au livreur.');
    const [items, total] = await this.prisma.$transaction([
      this.prisma.cashCollection.findMany({
        where: { driverId: user.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true, orderId: true, expectedAmount: true, collectedAmount: true,
          remittedAmount: true, currency: true, status: true, declaredAt: true,
          verifiedAt: true, remittedAt: true, createdAt: true, updatedAt: true,
          order: { select: { id: true, status: true, paymentMethod: true, totalAmount: true,
            createdAt: true, shop: { select: { id: true, name: true } } } },
        },
      }),
      this.prisma.cashCollection.count({ where: { driverId: user.id } }),
    ]);
    return { items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }

  async reconcileCashCollections(
    user: RequestUser,
    filters: { from?: Date; to?: Date; status?: CashCollectionStatus; page?: number; limit?: number },
  ) {
    if (user.role !== Role.ADMIN) throw new ForbiddenException('Réservé à l’administration.');
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 50;
    const where: Prisma.CashCollectionWhereInput = {
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.from || filters.to
        ? { createdAt: { ...(filters.from ? { gte: filters.from } : {}), ...(filters.to ? { lte: filters.to } : {}) } }
        : {}),
    };
    const [collections, total] = await this.prisma.$transaction([
      this.prisma.cashCollection.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        include: {
          order: { select: { id: true, status: true, paymentMethod: true, totalAmount: true, paidAt: true,
            shop: { select: { name: true } }, commission: { select: { netMerchantAmount: true, netPlatformAmount: true } } } },
          driver: { select: { id: true, name: true } },
          adjustments: { select: { amount: true, currency: true, createdAt: true } },
          ledgerEntries: { select: { journalId: true, type: true, account: true, direction: true, amount: true, currency: true } },
        },
      }),
      this.prisma.cashCollection.count({ where }),
    ]);

    const rows = collections.map((collection) => {
      const expected = Number(collection.expectedAmount);
      const adjusted = Number(collection.collectedAmount ?? 0);
      const adjustmentTotal = collection.adjustments.reduce((sum, item) => sum + Number(item.amount), 0);
      const declared = adjusted - adjustmentTotal;
      const remitted = Number(collection.remittedAmount ?? 0);
      const findings: string[] = [];
      const declarationStatuses = ['DECLARED', 'PARTIAL', 'DISPUTED', 'VERIFIED', 'REMITTED'];
      const verifiedStatuses = ['VERIFIED', 'REMITTED'];
      if (collection.order.paymentMethod !== 'CASH_ON_DELIVERY') findings.push('La commande n’est pas en paiement COD.');
      if (Math.abs(Number(collection.order.totalAmount) - expected) > 0) findings.push('Le montant attendu diffère du total de la commande.');
      if (collection.currency !== 'XOF') findings.push('La collecte utilise une devise différente du FCFA (XOF).');
      if (adjusted < 0 || adjusted > expected) findings.push('Le montant ajusté est hors limites.');
      if (declarationStatuses.includes(collection.status) && collection.order.status !== OrderStatus.DELIVERED) {
        findings.push('Une collecte déclarée ou traitée est associée à une commande qui n’est pas livrée.');
      }
      if (declarationStatuses.includes(collection.status) && !collection.declaredAt) {
        findings.push('Date de déclaration de la collecte absente.');
      }
      if (collection.status === 'PENDING' && (collection.declaredAt || adjusted !== 0)) {
        findings.push('Une collecte en attente contient déjà des données de déclaration.');
      }
      if (collection.status === 'PENDING' && collection.adjustments.length > 0) {
        findings.push('Une collecte en attente contient des régularisations interdites.');
      }
      if (collection.status === 'PARTIAL' && !(adjusted > 0 && adjusted < expected)) {
        findings.push('Le montant d’une collecte partielle doit être strictement compris entre zéro et le montant attendu.');
      }
      if (['DECLARED', 'VERIFIED', 'REMITTED'].includes(collection.status) && adjusted !== expected) {
        findings.push('Le montant déclaré ne correspond pas au montant attendu pour ce statut.');
      }
      if (collection.status === 'DISPUTED' && !(adjusted > 0 && adjusted <= expected)) {
        findings.push('Le montant d’une collecte litigieuse est absent ou hors limites.');
      }
      if (verifiedStatuses.includes(collection.status)) {
        if (!collection.verifiedAt || !collection.verifiedById) {
          findings.push('Traçabilité de vérification incomplète : date ou administrateur absent.');
        }
      } else if (collection.verifiedAt || collection.verifiedById) {
        findings.push('Des métadonnées de vérification existent avant le statut VERIFIED.');
      }
      if (collection.status === 'DISPUTED' && (!collection.disputedAt || !collection.disputedById)) {
        findings.push('Traçabilité du litige incomplète : date ou administrateur absent.');
      }
      if (collection.status === 'REMITTED') {
        if (remitted !== expected) findings.push('Le montant remis ne correspond pas au montant attendu.');
        if (!collection.remittedAt || !collection.receivedById) {
          findings.push('Traçabilité de remise incomplète : date ou réceptionnaire absent.');
        }
        if (!collection.order.paidAt) findings.push('Collecte remise mais commande non marquée payée.');
      } else {
        if (remitted !== 0) findings.push('Un montant remis existe alors que le statut n’est pas REMITTED.');
        if (collection.remittedAt || collection.receivedById) {
          findings.push('Des métadonnées de remise existent avant le statut REMITTED.');
        }
      }
      if (collection.status !== 'REMITTED' && collection.order.paidAt) findings.push('Commande marquée payée sans collecte remise.');
      if (collection.adjustments.some((item) => item.currency !== collection.currency || item.currency !== 'XOF')) {
        findings.push('Une régularisation utilise une devise incohérente avec la collecte.');
      }
      const invalidAdjustmentAmount = collection.adjustments.some((item) => {
        const amount = Number(item.amount);
        return !Number.isSafeInteger(amount) || amount <= 0;
      });
      if (invalidAdjustmentAmount || !Number.isSafeInteger(adjustmentTotal)) {
        findings.push('Une régularisation contient un montant nul, négatif ou non entier.');
      }
      if (adjustmentTotal > adjusted) {
        findings.push('Le cumul des régularisations dépasse le montant collecté.');
      }
      if (
        declarationStatuses.includes(collection.status) &&
        (!Number.isSafeInteger(declared) || declared <= 0)
      ) {
        findings.push('La déclaration initiale doit rester positive après déduction des régularisations.');
      }

      const groups = new Map<string, typeof collection.ledgerEntries>();
      for (const entry of collection.ledgerEntries) {
        const current = groups.get(entry.journalId) ?? [];
        current.push(entry);
        groups.set(entry.journalId, current);
      }
      const verifyEntries = collection.ledgerEntries.filter((entry) => entry.type === LedgerEntryType.CASH_COLLECTION);
      const remitEntries = collection.ledgerEntries.filter((entry) => entry.type === LedgerEntryType.CASH_REMITTANCE);
      const sum = (entries: typeof collection.ledgerEntries, account: LedgerAccount, direction: LedgerDirection) =>
        entries.filter((entry) => entry.account === account && entry.direction === direction)
          .reduce((totalAmount, entry) => totalAmount + Number(entry.amount), 0);
      const hasExactPosting = (
        entries: typeof collection.ledgerEntries,
        journalId: string,
        expectedLines: Array<{ account: LedgerAccount; direction: LedgerDirection; amount: number }>,
      ) => {
        const nonZeroLines = expectedLines.filter((line) => line.amount !== 0);
        if (entries.length !== nonZeroLines.length || entries.some((entry) => entry.journalId !== journalId)) return false;
        return nonZeroLines.every((line) =>
          sum(entries, line.account, line.direction) === line.amount,
        );
      };
      const commissionMerchant = Number(collection.order.commission?.netMerchantAmount ?? 0);
      const commissionPlatform = Number(collection.order.commission?.netPlatformAmount ?? 0);
      if (['VERIFIED', 'REMITTED'].includes(collection.status)) {
        if (!verifyEntries.length) findings.push('Écriture de vérification COD absente.');
        if (!collection.order.commission) findings.push('Répartition de commission absente.');
        if (
          !hasExactPosting(verifyEntries, `cod-verify:${collection.id}`, [
            { account: LedgerAccount.DRIVER_CASH_HELD, direction: LedgerDirection.DEBIT, amount: expected },
            { account: LedgerAccount.MERCHANT_PENDING, direction: LedgerDirection.CREDIT, amount: commissionMerchant },
            { account: LedgerAccount.PLATFORM_PENDING, direction: LedgerDirection.CREDIT, amount: commissionPlatform },
          ]) ||
          commissionMerchant + commissionPlatform !== expected
        ) {
          findings.push('Écriture de vérification COD incomplète, incorrecte ou déséquilibrée.');
        }
      } else if (verifyEntries.length) findings.push('Écriture de vérification présente avant validation administrative.');

      if (collection.status === 'REMITTED') {
        if (!remitEntries.length) findings.push('Écriture de remise COD absente.');
        if (!hasExactPosting(remitEntries, `cod-remit:${collection.id}`, [
          { account: LedgerAccount.CASH_BANK, direction: LedgerDirection.DEBIT, amount: expected },
          { account: LedgerAccount.DRIVER_CASH_HELD, direction: LedgerDirection.CREDIT, amount: expected },
          { account: LedgerAccount.MERCHANT_PENDING, direction: LedgerDirection.DEBIT, amount: commissionMerchant },
          { account: LedgerAccount.MERCHANT_AVAILABLE, direction: LedgerDirection.CREDIT, amount: commissionMerchant },
          { account: LedgerAccount.PLATFORM_PENDING, direction: LedgerDirection.DEBIT, amount: commissionPlatform },
          { account: LedgerAccount.PLATFORM_EARNED, direction: LedgerDirection.CREDIT, amount: commissionPlatform },
        ])) {
          findings.push('Écriture de remise COD incomplète, incorrecte ou déséquilibrée.');
        }
      } else if (remitEntries.length) findings.push('Écriture de remise présente avant le statut REMITTED.');

      for (const [journalId, entries] of groups) {
        const debits = entries.filter((entry) => entry.direction === LedgerDirection.DEBIT)
          .reduce((totalAmount, entry) => totalAmount + Number(entry.amount), 0);
        const credits = entries.filter((entry) => entry.direction === LedgerDirection.CREDIT)
          .reduce((totalAmount, entry) => totalAmount + Number(entry.amount), 0);
        if (Math.abs(debits - credits) > 0) findings.push(`Journal ${journalId} non équilibré.`);
        if (entries.some((entry) => entry.currency !== collection.currency)) findings.push(`Devise incohérente dans le journal ${journalId}.`);
      }
      if (['PARTIAL', 'DISPUTED'].includes(collection.status)) findings.push('Collecte partielle ou en litige à traiter.');
      if (collection.status === 'PENDING') findings.push('Déclaration du livreur manquante.');
      return {
        id: collection.id, orderId: collection.orderId, status: collection.status,
        createdAt: collection.createdAt, currency: collection.currency,
        shopName: collection.order.shop?.name ?? null, driverName: collection.driver.name,
        expectedAmount: expected, declaredAmount: declared, adjustmentAmount: adjustmentTotal,
        adjustedAmount: adjusted, remittedAmount: remitted, outstandingAmount: expected - remitted,
        ledgerEntryCount: collection.ledgerEntries.length,
        findings,
        isConsistent: findings.length === 0,
      };
    });
    const all = rows;
    return {
      items: rows,
      summary: {
        total: total,
        analyzed: rows.length,
        consistent: all.filter((row) => row.isConsistent).length,
        withDiscrepancy: all.filter((row) => !row.isConsistent).length,
        expectedAmount: rows.reduce((sum, row) => sum + row.expectedAmount, 0),
        declaredAmount: rows.reduce((sum, row) => sum + row.declaredAmount, 0),
        adjustedAmount: rows.reduce((sum, row) => sum + row.adjustedAmount, 0),
        remittedAmount: rows.reduce((sum, row) => sum + row.remittedAmount, 0),
      },
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async addCashCollectionReviewNote(
    user: RequestUser,
    collectionId: string,
    reviewAction: 'ACKNOWLEDGED' | 'INVESTIGATION_OPENED' | 'RESOLVED',
    note: string,
  ) {
    if (user.role !== Role.ADMIN) throw new ForbiddenException('Réservé à l’administration.');
    const normalizedNote = note.trim();
    if (normalizedNote.length < 5 || normalizedNote.length > 500) {
      throw new BadRequestException('La note doit contenir entre 5 et 500 caractères.');
    }
    return this.prisma.$transaction(async (tx) => {
      const collection = await tx.cashCollection.findUnique({
        where: { id: collectionId },
        select: { id: true, orderId: true, status: true },
      });
      if (!collection) throw new NotFoundException('Collecte introuvable.');
      if (reviewAction === 'RESOLVED' && ['PARTIAL', 'DISPUTED', 'PENDING'].includes(collection.status)) {
        throw new ConflictException('Une anomalie financière active doit être régularisée avant de pouvoir clôturer son suivi.');
      }
      return tx.orderAudit.create({
        data: {
          orderId: collection.orderId,
          actorId: user.id,
          action: 'COD_RECONCILIATION_NOTE',
          reason: normalizedNote,
          details: { cashCollectionId: collection.id, reviewAction, collectionStatus: collection.status },
        },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async getCashCollection(user: RequestUser, collectionId: string) {
    if (user.role !== Role.ADMIN) throw new ForbiddenException('Réservé à l’administration.');
    const collection = await this.prisma.cashCollection.findUnique({
      where: { id: collectionId },
      include: {
        order: { select: { id: true, status: true, paymentMethod: true, totalAmount: true,
          subtotalProducts: true, discountAmount: true, deliveryFee: true, paidAt: true,
          deliveredAt: true, createdAt: true, shop: { select: { id: true, name: true } },
          audits: {
            where: { action: 'COD_RECONCILIATION_NOTE' },
            orderBy: { createdAt: 'desc' },
            take: 50,
            include: { actor: { select: { id: true, name: true } } },
          } } },
        driver: { select: { id: true, name: true, phone: true } },
        verifier: { select: { id: true, name: true } },
        receiver: { select: { id: true, name: true } },
        disputer: { select: { id: true, name: true } },
        adjustments: {
          orderBy: { createdAt: 'asc' },
          include: { recordedBy: { select: { id: true, name: true } } },
        },
        ledgerEntries: {
          orderBy: { createdAt: 'asc' },
          select: { id: true, journalId: true, type: true, account: true,
            direction: true, amount: true, currency: true, referenceEntryId: true, createdAt: true },
        },
      },
    });
    if (!collection) throw new NotFoundException('Collecte introuvable.');
    return collection;
  }

  async declareCashCollection(user: RequestUser, orderId: string, amount: number, note?: string) {
    if (user.role !== Role.DRIVER) throw new ForbiddenException('Réservé au livreur.');
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new BadRequestException('Montant encaissé invalide.');

    return this.prisma.$transaction(async (tx) => {
      const collection = await tx.cashCollection.findUnique({
        where: { orderId },
        include: { order: { select: { status: true, paymentMethod: true, driverId: true } } },
      });
      if (!collection) throw new NotFoundException('Collecte COD introuvable.');
      if (collection.driverId !== user.id || collection.order.driverId !== user.id) {
        throw new ForbiddenException('Cette collecte ne vous est pas affectée.');
      }
      if (collection.order.paymentMethod !== 'CASH_ON_DELIVERY' || collection.order.status !== OrderStatus.DELIVERED) {
        throw new ConflictException('La commande doit être livrée en paiement à la livraison.');
      }
      if (collection.status !== 'PENDING') throw new ConflictException('La collecte a déjà été déclarée ou traitée.');
      if (new Prisma.Decimal(amount).greaterThan(collection.expectedAmount)) {
        throw new BadRequestException('Le montant déclaré dépasse le montant attendu.');
      }

      const full = new Prisma.Decimal(amount).equals(collection.expectedAmount);
      const updated = await tx.cashCollection.updateMany({
        where: { id: collection.id, status: 'PENDING', driverId: user.id },
        data: {
          collectedAmount: new Prisma.Decimal(amount),
          status: full ? 'DECLARED' : 'PARTIAL',
          driverNote: note?.trim() || null,
          discrepancyReason: full ? null : 'Déclaration partielle du livreur — vérification administrative requise.',
          declaredAt: new Date(),
        },
      });
      if (updated.count !== 1) throw new ConflictException('La collecte a été modifiée entre-temps.');
      return tx.cashCollection.findUnique({ where: { id: collection.id } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async disputeCashCollection(user: RequestUser, collectionId: string, reason: string) {
    if (user.role !== Role.ADMIN) throw new ForbiddenException('Réservé à l’administration.');
    const normalizedReason = reason.trim();
    if (normalizedReason.length < 5) {
      throw new BadRequestException('Le motif du litige doit contenir au moins 5 caractères.');
    }

    return this.prisma.$transaction(async (tx) => {
      const collection = await tx.cashCollection.findUnique({ where: { id: collectionId } });
      if (!collection) throw new NotFoundException('Collecte introuvable.');
      if (collection.status !== 'PARTIAL' && collection.status !== 'DECLARED') {
        throw new ConflictException('Seule une collecte partielle ou déclarée peut être mise en litige.');
      }
      const now = new Date();
      const updated = await tx.cashCollection.updateMany({
        where: { id: collection.id, status: collection.status },
        data: {
          status: 'DISPUTED',
          discrepancyReason: normalizedReason,
          disputedAt: now,
          disputedById: user.id,
        },
      });
      if (updated.count !== 1) throw new ConflictException('La collecte a été modifiée entre-temps.');
      return tx.cashCollection.findUnique({
        where: { id: collection.id },
        include: { adjustments: { orderBy: { createdAt: 'asc' } } },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async recordCashCollectionAdjustment(
    user: RequestUser,
    collectionId: string,
    amount: number,
    reason: string,
    reference?: string,
  ) {
    if (user.role !== Role.ADMIN) throw new ForbiddenException('Réservé à l’administration.');
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new BadRequestException('Le montant régularisé doit être un entier positif.');
    }
    const normalizedReason = reason.trim();
    if (!normalizedReason) throw new BadRequestException('Le motif de régularisation est obligatoire.');

    return this.prisma.$transaction(async (tx) => {
      const collection = await tx.cashCollection.findUnique({ where: { id: collectionId } });
      if (!collection) throw new NotFoundException('Collecte introuvable.');
      if (collection.status !== 'PARTIAL' && collection.status !== 'DISPUTED') {
        throw new ConflictException('Seule une collecte partielle ou contestée peut être régularisée.');
      }

      const alreadyCollected = collection.collectedAmount ?? new Prisma.Decimal(0);
      const adjustmentAmount = new Prisma.Decimal(amount);
      const newCollectedAmount = alreadyCollected.add(adjustmentAmount);
      if (newCollectedAmount.greaterThan(collection.expectedAmount)) {
        throw new BadRequestException('Le cumul régularisé dépasserait le montant attendu.');
      }

      await tx.cashCollectionAdjustment.create({
        data: {
          cashCollectionId: collection.id,
          recordedById: user.id,
          amount: adjustmentAmount,
          currency: collection.currency,
          reason: normalizedReason,
          reference: reference?.trim() || null,
        },
      });

      const fullyCollected = newCollectedAmount.equals(collection.expectedAmount);
      const updated = await tx.cashCollection.updateMany({
        where: {
          id: collection.id,
          status: collection.status,
          collectedAmount: collection.collectedAmount,
        },
        data: {
          collectedAmount: newCollectedAmount,
          status: fullyCollected ? 'DECLARED' : 'PARTIAL',
          discrepancyReason: fullyCollected
            ? null
            : normalizedReason,
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException('La collecte a été modifiée entre-temps. Réessayez.');
      }

      return tx.cashCollection.findUnique({
        where: { id: collection.id },
        include: { adjustments: { orderBy: { createdAt: 'asc' } } },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async verifyCashCollection(user: RequestUser, collectionId: string) {
    if (user.role !== Role.ADMIN) throw new ForbiddenException('Réservé à l’administration.');
    return this.prisma.$transaction(async (tx) => {
      const collection = await tx.cashCollection.findUnique({
        where: { id: collectionId },
        include: { order: true },
      });
      if (!collection) throw new NotFoundException('Collecte introuvable.');
      if (collection.status !== 'DECLARED' || !collection.collectedAmount?.equals(collection.expectedAmount)) {
        throw new ConflictException('Seule une déclaration complète peut être vérifiée.');
      }
      const order = collection.order;
      if (order.paymentMethod !== 'CASH_ON_DELIVERY' || order.status !== OrderStatus.DELIVERED || order.paidAt) {
        throw new ConflictException('La commande COD doit être livrée et encore impayée.');
      }

      const subtotal = Number(order.subtotalProducts);
      const discount = Number(order.discountAmount);
      const deliveryFee = Number(order.deliveryFee);
      const expectedAmount = Number(collection.expectedAmount);
      const orderTotal = Number(order.totalAmount);
      if (
        [subtotal, discount, deliveryFee, expectedAmount, orderTotal].some(
          (value) => !Number.isSafeInteger(value) || value < 0,
        ) ||
        expectedAmount !== orderTotal
      ) {
        throw new ConflictException(
          'Les montants de la commande et de la collecte sont incohérents. Vérification financière requise.',
        );
      }

      let split: ReturnType<typeof calculateCommission>;
      try {
        split = calculateCommission({
          subtotalProducts: subtotal,
          discountAmount: discount,
          deliveryFee,
          mobileMoneyFee: 0,
        });
      } catch {
        throw new ConflictException(
          'Les données financières de la commande ne permettent pas une répartition fiable.',
        );
      }
      if (
        split.totalPayment !== expectedAmount ||
        split.netMerchantAmount + split.netPlatformAmount !== expectedAmount
      ) {
        throw new ConflictException(
          'Le calcul de répartition ne correspond pas au montant encaissé. Vérification financière requise.',
        );
      }

      const commission = await tx.orderCommission.create({
        data: {
          orderId: order.id,
          shopId: order.shopId,
          currency: collection.currency,
          subtotalProducts: new Prisma.Decimal(subtotal),
          discountAmount: new Prisma.Decimal(discount),
          commissionBase: new Prisma.Decimal(split.commissionBase),
          deliveryFee: new Prisma.Decimal(deliveryFee),
          grossPlatformCommission: new Prisma.Decimal(split.grossPlatformCommission),
          grossMerchantProducts: new Prisma.Decimal(split.grossMerchantProducts),
          mobileMoneyFee: new Prisma.Decimal(0),
          platformFeeShare: new Prisma.Decimal(0),
          merchantFeeShare: new Prisma.Decimal(0),
          netPlatformAmount: new Prisma.Decimal(split.netPlatformAmount),
          netMerchantAmount: new Prisma.Decimal(split.netMerchantAmount),
          status: CommissionStatus.HELD,
          heldAt: new Date(),
        },
      });

      const wallet = await tx.merchantWallet.upsert({
        where: { shopId: order.shopId },
        create: { shopId: order.shopId, currency: collection.currency, pendingBalance: commission.netMerchantAmount },
        update: { pendingBalance: { increment: commission.netMerchantAmount } },
      });
      const journalId = `cod-verify:${collection.id}`;
      const entries = [
        { account: LedgerAccount.DRIVER_CASH_HELD, direction: LedgerDirection.DEBIT, amount: collection.expectedAmount, suffix: 'driver-cash' },
        { account: LedgerAccount.MERCHANT_PENDING, direction: LedgerDirection.CREDIT, amount: commission.netMerchantAmount, suffix: 'merchant-pending' },
        { account: LedgerAccount.PLATFORM_PENDING, direction: LedgerDirection.CREDIT, amount: commission.netPlatformAmount, suffix: 'platform-pending' },
      ];
      for (const entry of entries) {
        if (entry.amount.isZero()) continue;
        await tx.ledgerEntry.create({
          data: {
            journalId, shopId: order.shopId, walletId: wallet.id, orderId: order.id,
            cashCollectionId: collection.id, type: LedgerEntryType.CASH_COLLECTION,
            account: entry.account, direction: entry.direction, amount: entry.amount,
            currency: collection.currency, idempotencyKey: `cod-verify:${collection.id}:${entry.suffix}`,
          },
        });
      }
      const changed = await tx.cashCollection.updateMany({
        where: { id: collection.id, status: 'DECLARED' },
        data: { status: 'VERIFIED', verifiedAt: new Date(), verifiedById: user.id },
      });
      if (changed.count !== 1) throw new ConflictException('La collecte a déjà été vérifiée.');
      return tx.cashCollection.findUnique({ where: { id: collection.id } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async remitCashCollection(user: RequestUser, collectionId: string, amount: number, reference?: string) {
    if (user.role !== Role.ADMIN) throw new ForbiddenException('Réservé à l’administration.');
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new BadRequestException('Montant remis invalide.');
    return this.prisma.$transaction(async (tx) => {
      const collection = await tx.cashCollection.findUnique({
        where: { id: collectionId },
        include: { order: { include: { commission: true } } },
      });
      if (!collection) throw new NotFoundException('Collecte introuvable.');
      if (collection.status !== 'VERIFIED' || !collection.order.commission || collection.order.commission.status !== CommissionStatus.HELD) {
        throw new ConflictException('La collecte doit être vérifiée avant la remise des espèces.');
      }
      if (!new Prisma.Decimal(amount).equals(collection.expectedAmount)) {
        throw new ConflictException('La remise doit correspondre exactement au montant attendu.');
      }
      const order = collection.order;
      if (
        order.paymentMethod !== 'CASH_ON_DELIVERY' ||
        order.status !== OrderStatus.DELIVERED ||
        order.paidAt
      ) {
        throw new ConflictException(
          'La commande COD doit toujours être livrée et impayée avant la remise des espèces.',
        );
      }
      if (!collection.collectedAmount?.equals(collection.expectedAmount)) {
        throw new ConflictException('Le montant déclaré et vérifié ne correspond plus au montant attendu.');
      }
      const commission = order.commission;
      if (!commission || commission.status !== CommissionStatus.HELD) {
        throw new ConflictException('Le séquestre commerçant est introuvable ou déjà libéré.');
      }
      const wallet = await tx.merchantWallet.findUnique({ where: { shopId: order.shopId } });
      if (!wallet) throw new ConflictException('Portefeuille commerçant introuvable.');
      const walletUpdate = await tx.merchantWallet.updateMany({
        where: { id: wallet.id, pendingBalance: { gte: commission.netMerchantAmount } },
        data: {
          pendingBalance: { decrement: commission.netMerchantAmount },
          availableBalance: { increment: commission.netMerchantAmount },
        },
      });
      if (walletUpdate.count !== 1) throw new ConflictException('Solde commerçant en attente incohérent.');

      const journalId = `cod-remit:${collection.id}`;
      const entries = [
        { account: LedgerAccount.CASH_BANK, direction: LedgerDirection.DEBIT, amount: collection.expectedAmount, suffix: 'cash-bank' },
        { account: LedgerAccount.DRIVER_CASH_HELD, direction: LedgerDirection.CREDIT, amount: collection.expectedAmount, suffix: 'driver-cash' },
        { account: LedgerAccount.MERCHANT_PENDING, direction: LedgerDirection.DEBIT, amount: commission.netMerchantAmount, suffix: 'merchant-pending' },
        { account: LedgerAccount.MERCHANT_AVAILABLE, direction: LedgerDirection.CREDIT, amount: commission.netMerchantAmount, suffix: 'merchant-available' },
        { account: LedgerAccount.PLATFORM_PENDING, direction: LedgerDirection.DEBIT, amount: commission.netPlatformAmount, suffix: 'platform-pending' },
        { account: LedgerAccount.PLATFORM_EARNED, direction: LedgerDirection.CREDIT, amount: commission.netPlatformAmount, suffix: 'platform-earned' },
      ];
      for (const entry of entries) {
        if (entry.amount.isZero()) continue;
        await tx.ledgerEntry.create({
          data: {
            journalId, shopId: order.shopId, walletId: wallet.id, orderId: order.id,
            cashCollectionId: collection.id, type: LedgerEntryType.CASH_REMITTANCE,
            account: entry.account, direction: entry.direction, amount: entry.amount,
            currency: collection.currency, idempotencyKey: `cod-remit:${collection.id}:${entry.suffix}`,
            metadata: reference?.trim() ? { reference: reference.trim() } : undefined,
          },
        });
      }
      const commissionUpdate = await tx.orderCommission.updateMany({
        where: { id: commission.id, status: CommissionStatus.HELD },
        data: { status: CommissionStatus.EARNED, earnedAt: new Date() },
      });
      if (commissionUpdate.count !== 1) throw new ConflictException('Le séquestre a déjà été libéré.');

      const now = new Date();
      const changed = await tx.cashCollection.updateMany({
        where: { id: collection.id, status: 'VERIFIED' },
        data: { status: 'REMITTED', remittedAmount: new Prisma.Decimal(amount), remittedAt: now, receivedById: user.id },
      });
      if (changed.count !== 1) throw new ConflictException('La remise a déjà été enregistrée.');
      const paid = await tx.order.updateMany({
        where: {
          id: order.id,
          paymentMethod: 'CASH_ON_DELIVERY',
          status: OrderStatus.DELIVERED,
          paidAt: null,
        },
        data: { paidAt: now, paymentReference: reference?.trim() || `COD-${collection.id}` },
      });
      if (paid.count !== 1) {
        throw new ConflictException('La commande a changé pendant la remise des espèces. Aucune opération comptable ne sera validée.');
      }
      await tx.orderAudit.create({
        data: {
          orderId: order.id,
          actorId: user.id,
          action: 'COD_CASH_REMITTED',
          details: {
            cashCollectionId: collection.id,
            amount: amount,
            currency: collection.currency,
            reference: reference?.trim() || null,
            merchantAmount: commission.netMerchantAmount.toString(),
            platformAmount: commission.netPlatformAmount.toString(),
          },
        },
      });
      if (order.orderGroupId) {
        const remaining = await tx.order.count({
          where: { orderGroupId: order.orderGroupId, OR: [{ paidAt: null }, { status: { not: OrderStatus.DELIVERED } }] },
        });
        if (remaining === 0) await tx.orderGroup.update({ where: { id: order.orderGroupId }, data: { status: 'COMPLETED' } });
      }
      return tx.cashCollection.findUnique({ where: { id: collection.id } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  private async settleDelivery(
    tx: Prisma.TransactionClient,
    orderId: string,
    method: DeliveryConfirmationMethod,
  ) {
      const order = await tx.order.findUnique({ where: { id: orderId } });
      if (!order) throw new NotFoundException('Commande introuvable.');
      if (order.status !== OrderStatus.DELIVERING) {
        throw new ConflictException('La commande doit être en cours de livraison avant sa confirmation.');
      }
      if (
        method === DeliveryConfirmationMethod.CUSTOMER_OTP &&
        (!order.deliveryOtpVerifiedAt || !order.deliveryOtpHash)
      ) {
        throw new ForbiddenException('La vérification du code client est obligatoire.');
      }

      // COD delivery confirmation proves handover only. Cash collection and remittance
      // are verified separately; never release a Mobile Money escrow for a COD order.
      if (order.paymentMethod === 'CASH_ON_DELIVERY') {
        if (order.paidAt) {
          throw new ConflictException('Une commande COD ne doit pas être marquée payée avant la remise des espèces.');
        }
        if (order.driverId) {
          await tx.orderAudit.create({
            data: {
              orderId,
              actorId: order.driverId,
              action: 'DELIVERY_CONFIRMED',
              fromStatus: OrderStatus.DELIVERING,
              toStatus: OrderStatus.DELIVERED,
              details: { confirmationMethod: method, paymentMethod: 'CASH_ON_DELIVERY', cashCollectionPending: true },
            },
          });
        }
        return tx.order.update({
          where: { id: orderId },
          data: {
            status: OrderStatus.DELIVERED,
            deliveredAt: new Date(),
            deliveryConfirmationMethod: method,
            deliveryOtpHash: null,
          },
        });
      }

      const commission = await tx.orderCommission.findUnique({ where: { orderId } });
      if (!commission || commission.status !== CommissionStatus.HELD) {
        throw new ConflictException('Aucun séquestre actif à libérer.');
      }
      const released = await tx.orderCommission.updateMany({
        where: { id: commission.id, status: CommissionStatus.HELD },
        data: { status: CommissionStatus.EARNED, earnedAt: new Date() },
      });
      if (released.count !== 1) throw new ConflictException('Le séquestre a déjà été libéré.');

      const wallet = await tx.merchantWallet.findUnique({ where: { shopId: order.shopId } });
      if (!wallet) throw new ConflictException('Portefeuille commerçant introuvable.');
      const merchantAmount = commission.netMerchantAmount;
      const walletUpdate = await tx.merchantWallet.updateMany({
        where: { id: wallet.id, pendingBalance: { gte: merchantAmount } },
        data: {
          pendingBalance: { decrement: merchantAmount },
          availableBalance: { increment: merchantAmount },
        },
      });
      if (walletUpdate.count !== 1) throw new ConflictException('Solde en séquestre incohérent.');

      const journalId = `delivery:${orderId}`;
      const entries = [
        { account: LedgerAccount.MERCHANT_PENDING, direction: LedgerDirection.DEBIT, amount: merchantAmount, suffix: 'merchant-pending' },
        { account: LedgerAccount.MERCHANT_AVAILABLE, direction: LedgerDirection.CREDIT, amount: merchantAmount, suffix: 'merchant-available' },
        { account: LedgerAccount.PLATFORM_PENDING, direction: LedgerDirection.DEBIT, amount: commission.netPlatformAmount, suffix: 'platform-pending' },
        { account: LedgerAccount.PLATFORM_EARNED, direction: LedgerDirection.CREDIT, amount: commission.netPlatformAmount, suffix: 'platform-earned' },
      ];
      for (const entry of entries) {
        if (entry.amount.isZero()) continue;
        await tx.ledgerEntry.create({
          data: {
            journalId, shopId: order.shopId, walletId: wallet.id, orderId,
            type: LedgerEntryType.ESCROW_RELEASE, account: entry.account,
            direction: entry.direction, amount: entry.amount,
            idempotencyKey: `delivery:${orderId}:${entry.suffix}`,
          },
        });
      }
      if (order.driverId) {
        await tx.orderAudit.create({
          data: {
            orderId,
            actorId: order.driverId,
            action: 'DELIVERY_CONFIRMED',
            fromStatus: OrderStatus.DELIVERING,
            toStatus: OrderStatus.DELIVERED,
            details: { confirmationMethod: method },
          },
        });
      }
      return tx.order.update({
        where: { id: orderId },
        data: {
          status: OrderStatus.DELIVERED,
          deliveredAt: new Date(),
          deliveryConfirmationMethod: method,
          deliveryOtpHash: null,
        },
      });
  }
}