import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional,
} from '@nestjs/common';
import {
  CommissionStatus, LedgerAccount, LedgerDirection, LedgerEntryType, ManualPaymentStatus,
  OrderGroupStatus, OrderStatus, PaymentMethod, PaymentProvider, PaymentTransactionStatus, Prisma, Role,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { mkdir, readFile, unlink, writeFile } from 'fs/promises';
import { extname, join, resolve } from 'path';
import { RequestUser } from '../common/types/request-user.type';
import { calculateCommission } from '../commissions/commission-calculator.service';
import { PrismaService } from '../prisma/prisma.service';
import { OrdersService } from '../orders/orders.service';

type ProofFile = { buffer: Buffer; mimetype: string; originalname: string; size: number };
const MAX_PROOF_SIZE = 5 * 1024 * 1024;
const MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf',
};
const PRIVATE_DIR = () => resolve(process.env.PRIVATE_UPLOAD_DIR || join(process.cwd(), 'private-uploads', 'payment-proofs'));

@Injectable()
export class ManualPaymentsService {
  constructor(private readonly prisma: PrismaService, @Optional() private readonly ordersService?: OrdersService) {}

  private assertProvider(provider: PaymentProvider) {
    if (provider !== PaymentProvider.ORANGE_MONEY && provider !== PaymentProvider.MOOV_MONEY && provider !== PaymentProvider.WAVE) {
      throw new BadRequestException('Orange Money, Moov Money et Wave sont les seuls opérateurs disponibles.');
    }
  }

  private validateProof(file: ProofFile) {
    if (!file?.buffer?.length) throw new BadRequestException('La preuve de paiement est obligatoire.');
    if (file.size > MAX_PROOF_SIZE || file.buffer.length > MAX_PROOF_SIZE) {
      throw new BadRequestException('La preuve ne doit pas dépasser 5 Mo.');
    }
    const ext = MIME_EXTENSIONS[file.mimetype];
    if (!ext || !this.hasValidSignature(file.mimetype, file.buffer)) {
      throw new BadRequestException('Format de preuve invalide. JPG, PNG, WebP ou PDF uniquement.');
    }
    return ext;
  }

  private hasValidSignature(mime: string, buffer: Buffer) {
    if (mime === 'image/jpeg') return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    if (mime === 'image/png') return buffer.subarray(0, 8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]));
    if (mime === 'image/webp') return buffer.toString('ascii',0,4) === 'RIFF' && buffer.toString('ascii',8,12) === 'WEBP';
    if (mime === 'application/pdf') return buffer.subarray(0,5).toString('ascii') === '%PDF-';
    return false;
  }

  async submit(input: {
    targetType: 'order' | 'group'; targetId: string; provider: PaymentProvider;
    payerPhone: string; transactionReference: string; idempotencyKey: string;
  }, file: ProofFile, actor: RequestUser) {
    this.assertProvider(input.provider);
    const ext = this.validateProof(file);
    const payerPhone = input.payerPhone.replace(/[\s()+-]/g, '');
    const transactionReference = input.transactionReference.trim();
    if (!/^\d{8,15}$/.test(payerPhone)) throw new BadRequestException('Numéro Mobile Money invalide.');
    if (transactionReference.length < 4 || transactionReference.length > 100) throw new BadRequestException('Référence de transaction invalide.');
    if (!/^[A-Za-z0-9._:-]{12,120}$/.test(input.idempotencyKey)) throw new BadRequestException('Clé idempotente invalide.');

    const settings = await this.prisma.paymentInstructionSettings.findUnique({ where: { id: 'default' } });
    if (!settings) throw new ConflictException('Les instructions de paiement ne sont pas configurées.');
    if (input.provider === PaymentProvider.ORANGE_MONEY && !settings.orangeEnabled) throw new ConflictException('Orange Money est temporairement indisponible.');
    if (input.provider === PaymentProvider.MOOV_MONEY && !settings.moovEnabled) throw new ConflictException('Moov Money est temporairement indisponible.');
    if (input.provider === PaymentProvider.WAVE && (!settings.waveEnabled || !settings.wavePhone)) throw new ConflictException('Wave est temporairement indisponible.');

    let target: { customerId: string; amount: Prisma.Decimal; paymentMethod: PaymentMethod; status: OrderStatus; orders: Array<any> };
    if (input.targetType === 'group') {
      const group = await this.prisma.orderGroup.findUnique({ where: { id: input.targetId }, include: { orders: true } });
      if (!group) throw new NotFoundException('Commande groupée introuvable.');
      if (group.customerId !== actor.id) throw new ForbiddenException('Cette commande ne vous appartient pas.');
      target = { customerId: group.customerId, amount: group.totalAmount, paymentMethod: group.paymentMethod, status: group.orders.every(o => o.status === OrderStatus.PENDING) ? OrderStatus.PENDING : OrderStatus.CONFIRMED, orders: group.orders };
    } else {
      const order = await this.prisma.order.findUnique({ where: { id: input.targetId } });
      if (!order) throw new NotFoundException('Commande introuvable.');
      if (order.customerId !== actor.id) throw new ForbiddenException('Cette commande ne vous appartient pas.');
      target = { customerId: order.customerId, amount: order.totalAmount, paymentMethod: order.paymentMethod, status: order.status, orders: [order] };
    }
    if (target.paymentMethod !== PaymentMethod.MOBILE_MONEY || target.status !== OrderStatus.PENDING) {
      throw new ConflictException('Cette commande n’est pas en attente d’un paiement Mobile Money.');
    }
    if (!target.orders.length) throw new ConflictException('Aucune commande boutique n’est rattachée à cette commande groupée.');
    const amount = new Prisma.Decimal(target.amount);
    if (amount.lte(0)) throw new BadRequestException('Montant de paiement invalide.');

    const existing = await this.prisma.manualPaymentSubmission.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) {
      if (existing.customerId !== actor.id || existing.provider !== input.provider ||
          existing.transactionReference !== transactionReference || existing.payerPhone !== payerPhone ||
          existing.orderId !== (input.targetType === 'order' ? input.targetId : null) ||
          existing.orderGroupId !== (input.targetType === 'group' ? input.targetId : null) ||
          !existing.amount.equals(amount)) {
        throw new ConflictException('Cette clé idempotente est déjà utilisée pour un autre paiement.');
      }
      return existing;
    }

    const proofKey = `${randomUUID()}${ext}`;
    const directory = PRIVATE_DIR();
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, proofKey), file.buffer, { flag: 'wx', mode: 0o600 });
    try {
      return await this.prisma.manualPaymentSubmission.create({
        data: {
          customerId: actor.id,
          orderGroupId: input.targetType === 'group' ? input.targetId : null,
          orderId: input.targetType === 'order' ? input.targetId : null,
          provider: input.provider, amount, currency: 'XOF', payerPhone,
          transactionReference, proofStorageKey: proofKey, idempotencyKey: input.idempotencyKey,
        },
        select: {
          id: true, provider: true, amount: true, currency: true, payerPhone: true,
          transactionReference: true, status: true, submittedAt: true, orderId: true, orderGroupId: true,
        },
      });
    } catch (error) {
      await unlink(join(directory, proofKey)).catch(() => undefined);
      if ((error as any)?.code === 'P2002') throw new ConflictException('Cette référence de transaction a déjà été soumise.');
      throw error;
    }
  }

  async listMine(actor: RequestUser) {
    return this.prisma.manualPaymentSubmission.findMany({
      where: { customerId: actor.id }, orderBy: { submittedAt: 'desc' },
      select: { id:true, provider:true, amount:true, currency:true, transactionReference:true, status:true, submittedAt:true, reviewedAt:true, rejectionReason:true, orderId:true, orderGroupId:true },
    });
  }

  async getMine(id: string, actor: RequestUser) {
    const item = await this.prisma.manualPaymentSubmission.findUnique({ where: { id } });
    if (!item) throw new NotFoundException('Déclaration de paiement introuvable.');
    if (item.customerId !== actor.id && actor.role !== Role.ADMIN) throw new ForbiddenException('Accès interdit à cette déclaration.');
    return item;
  }

  async getProof(id: string, actor: RequestUser) {
    const item = await this.getMine(id, actor);
    const path = resolve(PRIVATE_DIR(), item.proofStorageKey);
    const relativePath = require('path').relative(PRIVATE_DIR(), path);
    if (!relativePath || relativePath.startsWith('..') || require('path').isAbsolute(relativePath)) throw new NotFoundException('Preuve introuvable.');
    let buffer: Buffer;
    try { buffer = await readFile(path); } catch { throw new NotFoundException('Preuve de paiement introuvable.'); }
    const ext = extname(item.proofStorageKey).toLowerCase();
    const type = ext === '.pdf' ? 'application/pdf' : ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    return { buffer, type };
  }

  async listAdmin(input: { status?: ManualPaymentStatus; provider?: PaymentProvider; page?: number; limit?: number }) {
    const page = Math.max(1, input.page ?? 1), limit = Math.min(100, Math.max(1, input.limit ?? 20));
    const where: Prisma.ManualPaymentSubmissionWhereInput = {
      ...(input.status ? { status: input.status } : {}), ...(input.provider ? { provider: input.provider } : {}),
    };
    const [items,total] = await this.prisma.$transaction([
      this.prisma.manualPaymentSubmission.findMany({
        where, orderBy: { submittedAt:'asc' }, skip:(page-1)*limit, take:limit,
        select:{ id:true,provider:true,amount:true,currency:true,payerPhone:true,transactionReference:true,status:true,submittedAt:true,reviewedAt:true,rejectionReason:true,orderId:true,orderGroupId:true,customer:{select:{id:true,name:true,phone:true}} },
      }),
      this.prisma.manualPaymentSubmission.count({ where }),
    ]);
    return { items, pagination:{ page,limit,total,totalPages:Math.ceil(total/limit) } };
  }

  async getAdmin(id: string) {
    const item = await this.prisma.manualPaymentSubmission.findUnique({
      where:{id}, include:{
        customer:{select:{id:true,name:true,phone:true}},
        reviewer:{select:{id:true,name:true}},
        order:{select:{id:true,status:true,totalAmount:true,shop:{select:{id:true,name:true}}}},
        orderGroup:{select:{id:true,status:true,totalAmount:true,orders:{select:{id:true,status:true,totalAmount:true,shop:{select:{id:true,name:true}}}}}},
      },
    });
    if (!item) throw new NotFoundException('Déclaration de paiement introuvable.');
    return item;
  }

  async approve(id: string, actor: RequestUser) {
    const result = await this.prisma.$transaction(async tx => {
      const submission = await tx.manualPaymentSubmission.findUnique({
        where:{id}, include:{ order:true, orderGroup:{include:{orders:true}} },
      });
      if (!submission) throw new NotFoundException('Déclaration de paiement introuvable.');
      if (submission.status !== ManualPaymentStatus.PENDING_REVIEW) throw new ConflictException('Cette déclaration a déjà été traitée.');
      const orders = submission.orderGroup ? submission.orderGroup.orders : submission.order ? [submission.order] : [];
      if (!orders.length) throw new ConflictException('Aucune commande associée à ce paiement.');
      const expected = orders.reduce((sum, order) => sum + Number(order.totalAmount.toFixed(0)), 0);
      if (expected !== Number(submission.amount.toFixed(0))) throw new ConflictException('Le montant déclaré ne correspond plus au total des commandes.');
      if (orders.some(order => order.status !== OrderStatus.PENDING || order.paymentMethod !== PaymentMethod.MOBILE_MONEY)) {
        throw new ConflictException('Au moins une commande n’est plus payable.');
      }

      const setting = await tx.platformCommissionSetting.findUnique({where:{id:'global'}});
      const commissionRateBps = setting?.rateBps ?? 1500;
      for (const order of orders) {
        const transactionId = randomUUID();
        const paidAmount = Number(order.totalAmount.toFixed(0));
        const calc = calculateCommission({
          subtotalProducts:Number(order.subtotalProducts.toFixed(0)),
          discountAmount:Number(order.discountAmount.toFixed(0)),
          deliveryFee:Number(order.deliveryFee.toFixed(0)),
          mobileMoneyFee:0, commissionRateBps,
        });
        if (calc.totalPayment !== paidAmount) throw new ConflictException('Le total de la commande ne correspond pas au calcul comptable.');
        const payment = await tx.paymentTransaction.create({
          data:{
            id:transactionId,orderId:order.id,provider:submission.provider,status:PaymentTransactionStatus.PAID,
            amount:new Prisma.Decimal(paidAmount),mobileMoneyFee:new Prisma.Decimal(0),currency:'XOF',
            phone:submission.payerPhone,providerReference:submission.transactionReference,
            externalTransactionId:`MANUAL-${submission.id}-${order.id}`,
            idempotencyKey:`manual-payment:${submission.id}:${order.id}`,paidAt:new Date(),
          },
        });
        const wallet = await tx.merchantWallet.upsert({
          where:{shopId:order.shopId},create:{shopId:order.shopId},update:{},
        });
        await tx.orderCommission.create({
          data:{
            orderId:order.id,shopId:order.shopId,commissionRateBps,
            subtotalProducts:order.subtotalProducts,discountAmount:order.discountAmount,
            commissionBase:new Prisma.Decimal(calc.commissionBase),
            deliveryFee:order.deliveryFee,
            grossPlatformCommission:new Prisma.Decimal(calc.grossPlatformCommission),
            grossMerchantProducts:new Prisma.Decimal(calc.grossMerchantProducts),
            mobileMoneyFee:new Prisma.Decimal(0),platformFeeShare:new Prisma.Decimal(0),
            merchantFeeShare:new Prisma.Decimal(0),
            netPlatformAmount:new Prisma.Decimal(calc.netPlatformAmount),
            netMerchantAmount:new Prisma.Decimal(calc.netMerchantAmount),
            status:CommissionStatus.HELD,heldAt:new Date(),
          },
        });
        await tx.merchantWallet.update({
          where:{id:wallet.id},data:{pendingBalance:{increment:new Prisma.Decimal(calc.netMerchantAmount)}},
        });
        const journalId=randomUUID();
        const entries=[
          {account:LedgerAccount.MOBILE_MONEY_CLEARING,direction:LedgerDirection.DEBIT,amount:paidAmount,suffix:'clearing'},
          {account:LedgerAccount.PLATFORM_PENDING,direction:LedgerDirection.CREDIT,amount:calc.netPlatformAmount,suffix:'platform'},
          {account:LedgerAccount.MERCHANT_PENDING,direction:LedgerDirection.CREDIT,amount:calc.netMerchantAmount,suffix:'merchant'},
        ];
        for(const entry of entries) if(entry.amount>0) await tx.ledgerEntry.create({
          data:{journalId,shopId:order.shopId,walletId:wallet.id,orderId:order.id,paymentTransactionId:payment.id,
            type:LedgerEntryType.PAYMENT_SETTLEMENT,account:entry.account,direction:entry.direction,
            amount:new Prisma.Decimal(entry.amount),idempotencyKey:`payment:${payment.id}:${entry.suffix}`},
        });
        await tx.order.update({where:{id:order.id},data:{paidAt:new Date(),paymentReference:submission.transactionReference,status:OrderStatus.CONFIRMED}});
      }
      if(submission.orderGroupId) await tx.orderGroup.update({where:{id:submission.orderGroupId},data:{status:OrderGroupStatus.COMPLETED}});
      return tx.manualPaymentSubmission.update({
        where:{id},data:{status:ManualPaymentStatus.APPROVED,reviewedAt:new Date(),reviewedById:actor.id,rejectionReason:null},
        select:{id:true,status:true,reviewedAt:true,reviewedById:true,orderId:true,orderGroupId:true},
      });
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
    if (result.status === ManualPaymentStatus.APPROVED) {
      const confirmedOrders = result.orderId
        ? [{ id: result.orderId }]
        : result.orderGroupId
          ? await this.prisma.order.findMany({ where: { orderGroupId: result.orderGroupId }, select: { id: true } })
          : [];
      for (const order of confirmedOrders) {
        try { await this.ordersService?.suggestDriverForOrder(order.id); } catch { /* Approval is committed; manual assignment remains available. */ }
      }
    }
    return result;
  }

  async reject(id: string, reason: string, actor: RequestUser) {
    const cleanReason=reason.trim();
    if(cleanReason.length<5||cleanReason.length>500) throw new BadRequestException('Le motif doit contenir entre 5 et 500 caractères.');
    const changed=await this.prisma.manualPaymentSubmission.updateMany({
      where:{id,status:ManualPaymentStatus.PENDING_REVIEW},
      data:{status:ManualPaymentStatus.REJECTED,reviewedAt:new Date(),reviewedById:actor.id,rejectionReason:cleanReason},
    });
    if(!changed.count){
      const exists=await this.prisma.manualPaymentSubmission.findUnique({where:{id},select:{id:true}});
      if(!exists) throw new NotFoundException('Déclaration de paiement introuvable.');
      throw new ConflictException('Cette déclaration a déjà été traitée.');
    }
    return this.getAdmin(id);
  }
}
