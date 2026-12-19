import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { LedgerAccount, LedgerDirection, LedgerEntryType, MerchantPayoutMode, MerchantPayoutStatus, PaymentProvider, Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { PAYMENT_ADAPTERS, PaymentProviderAdapter } from '../payments/payment-provider.port';

@Injectable()
export class WalletsService {
  private readonly adapters: Map<PaymentProvider, PaymentProviderAdapter>;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(PAYMENT_ADAPTERS) adapters: PaymentProviderAdapter[],
  ) {
    this.adapters = new Map(adapters.map((adapter) => [adapter.provider, adapter]));
  }

  async requestPayout(input: {
    shopId: string; amount: number; mode: MerchantPayoutMode;
    destinationPhone: string; requestedById: string;
    provider?: PaymentProvider; idempotencyKey: string;
  }) {
    if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
      throw new ConflictException('Le montant du reversement doit être un entier FCFA positif.');
    }
    const adapter = input.mode === MerchantPayoutMode.AUTOMATIC
      ? this.adapters.get(input.provider!)
      : undefined;
    if (input.mode === MerchantPayoutMode.AUTOMATIC && !adapter) {
      throw new ServiceUnavailableException('Le connecteur de reversement automatique n’est pas configuré.');
    }

    const existing = await this.prisma.merchantPayout.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) {
      const sameRequest =
        existing.shopId === input.shopId &&
        Number(existing.amount.toFixed(0)) === input.amount &&
        existing.mode === input.mode &&
        existing.provider === (input.provider ?? null) &&
        existing.destinationPhone === input.destinationPhone &&
        existing.requestedById === input.requestedById;
      if (!sameRequest) {
        throw new ConflictException('Clé idempotente déjà utilisée pour une demande de reversement différente.');
      }
      return existing;
    }

    const payout = await this.prisma.$transaction(async (tx) => {
      const wallet = await tx.merchantWallet.findUnique({ where: { shopId: input.shopId } });
      if (!wallet) throw new NotFoundException('Portefeuille introuvable.');
      const reserved = await tx.merchantWallet.updateMany({
        where: { id: wallet.id, availableBalance: { gte: new Prisma.Decimal(input.amount) } },
        data: { availableBalance: { decrement: new Prisma.Decimal(input.amount) } },
      });
      if (reserved.count !== 1) throw new ConflictException('Solde disponible insuffisant.');

      const created = await tx.merchantPayout.create({
        data: {
          walletId: wallet.id, shopId: input.shopId,
          mode: input.mode, provider: input.provider ?? null,
          amount: new Prisma.Decimal(input.amount),
          destinationPhone: input.destinationPhone,
          requestedById: input.requestedById,
          idempotencyKey: input.idempotencyKey,
          status: input.mode === MerchantPayoutMode.AUTOMATIC
            ? MerchantPayoutStatus.PROCESSING : MerchantPayoutStatus.REQUESTED,
        },
      });
      const journalId = randomUUID();
      for (const entry of [
        { account: LedgerAccount.MERCHANT_AVAILABLE, direction: LedgerDirection.DEBIT, suffix: 'available' },
        { account: LedgerAccount.PAYOUT_CLEARING, direction: LedgerDirection.CREDIT, suffix: 'clearing' },
      ]) {
        await tx.ledgerEntry.create({
          data: {
            journalId, walletId: wallet.id, shopId: input.shopId,
            merchantPayoutId: created.id, type: LedgerEntryType.MERCHANT_PAYOUT,
            account: entry.account, direction: entry.direction,
            amount: new Prisma.Decimal(input.amount),
            idempotencyKey: `payout:${created.id}:${entry.suffix}`,
          },
        });
      }
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    const shopOwner = await this.prisma.shop.findUnique({ where: { id: input.shopId }, select: { userId: true } });
    if (shopOwner) {
      await this.prisma.notification.create({
        data: {
          userId: shopOwner.userId,
          type: 'PAYOUT_REQUESTED',
          title: 'Demande de reversement enregistrée',
          message: `Une demande de reversement de ${input.amount} FCFA a été enregistrée.`,
          link: '/?view=merchant-space',
        },
      });
    }

    if (input.mode === MerchantPayoutMode.AUTOMATIC && adapter) {
      // Keep PROCESSING on transport ambiguity; reconcile with provider status before retrying.
      const result = await adapter.payout({
        phone: input.destinationPhone, amount: input.amount, idempotencyKey: input.idempotencyKey,
      });
      return this.prisma.merchantPayout.update({
        where: { id: payout.id },
        data: { externalPayoutId: result.externalPayoutId, processedAt: new Date() },
      });
    }
    return payout;
  }

  /** Records operator-statement evidence without changing the payout's financial status. */
  async recordPayoutReconciliation(payoutId: string, input: {
    providerReference: string; reportedAmount: number;
    providerStatus: 'CONFIRMED_PAID' | 'PENDING' | 'NOT_FOUND';
    statementDate: string; notes?: string;
  }, actorId: string) {
    if (!Number.isSafeInteger(input.reportedAmount) || input.reportedAmount < 0) {
      throw new ConflictException('Le montant relevé doit être un entier FCFA positif ou nul.');
    }
    const reference = input.providerReference.trim();
    if (!reference) throw new ConflictException('La référence opérateur est obligatoire.');
    const statementDate = new Date(input.statementDate);
    if (Number.isNaN(statementDate.getTime())) throw new ConflictException('Date du relevé invalide.');
    return this.prisma.$transaction(async (tx) => {
      const payout = await tx.merchantPayout.findUnique({ where: { id: payoutId } });
      if (!payout) throw new NotFoundException('Reversement introuvable.');
      const amountMatches = Number(payout.amount.toFixed(0)) === input.reportedAmount;
      const referenceMatches = !payout.providerReference || payout.providerReference === reference;
      const reconciliationStatus = input.providerStatus === 'CONFIRMED_PAID' && amountMatches && referenceMatches
        ? 'MATCHED'
        : input.providerStatus === 'PENDING' ? 'PENDING'
        : 'MISMATCH';
      const reason = (input.notes?.trim() || 'Rapprochement manuel à partir du relevé opérateur.').slice(0, 1000);
      const audit = await tx.merchantPayoutAudit.create({
        data: {
          payoutId, actorId, action: 'PAYOUT_RECONCILIATION_RECORDED', reason,
          details: {
            reconciliationStatus,
            provider: payout.provider,
            providerReference: reference,
            expectedProviderReference: payout.providerReference,
            expectedAmount: Number(payout.amount.toFixed(0)),
            reportedAmount: input.reportedAmount,
            providerStatus: input.providerStatus,
            statementDate: statementDate.toISOString(),
            recordedAt: new Date().toISOString(),
          },
        },
      });
      return { audit, reconciliationStatus, payoutStatusUnchanged: payout.status };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  /** First administrator records an independent review; no money/status changes occur here. */
  async reviewManualPayout(payoutId: string, reason: string, actorId: string) {
    const normalizedReason = reason.trim();
    if (normalizedReason.length < 5) throw new ConflictException('Un motif d’au moins 5 caractères est obligatoire.');
    return this.prisma.$transaction(async (tx) => {
      const payout = await tx.merchantPayout.findUnique({ where: { id: payoutId } });
      if (!payout) throw new NotFoundException('Reversement introuvable.');
      if (payout.mode !== MerchantPayoutMode.MANUAL || payout.status !== MerchantPayoutStatus.REQUESTED) {
        throw new ConflictException('Ce reversement ne peut pas être examiné manuellement.');
      }
      if (payout.requestedById === actorId) {
        throw new ConflictException('Le demandeur ne peut pas examiner son propre reversement.');
      }
      const priorReview = await tx.merchantPayoutAudit.findFirst({
        where: { payoutId, action: 'MANUAL_PAYOUT_REVIEWED' },
        orderBy: { createdAt: 'desc' },
      });
      if (priorReview) throw new ConflictException('Ce reversement a déjà été examiné et attend une décision par un autre administrateur.');
      await tx.merchantPayoutAudit.create({
        data: { payoutId, actorId, action: 'MANUAL_PAYOUT_REVIEWED', reason: normalizedReason },
      });
      return { id: payoutId, reviewRecorded: true };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  /** A second administrator records the externally verified outcome. */
  async resolveManualPayout(payoutId: string, succeeded: boolean, reason: string, actorId: string) {
    const result = await this.prisma.$transaction(async (tx) => {
      const payout = await tx.merchantPayout.findUnique({ where: { id: payoutId } });
      if (!payout) throw new NotFoundException('Reversement introuvable.');
      if (payout.mode !== MerchantPayoutMode.MANUAL || payout.status !== MerchantPayoutStatus.REQUESTED) {
        throw new ConflictException('Ce reversement ne peut pas être traité manuellement.');
      }
      const normalizedReason = reason.trim();
      if (normalizedReason.length < 5) throw new ConflictException('Un motif d’au moins 5 caractères est obligatoire.');
      if (payout.requestedById === actorId) {
        throw new ConflictException('Le demandeur ne peut pas traiter son propre reversement.');
      }
      const review = await tx.merchantPayoutAudit.findFirst({
        where: { payoutId, action: 'MANUAL_PAYOUT_REVIEWED' },
        orderBy: { createdAt: 'desc' },
      });
      if (!review) throw new ConflictException('Un premier examen par un administrateur est obligatoire.');
      if (review.actorId === actorId) {
        throw new ConflictException('La décision finale doit être prise par un administrateur différent de celui qui a examiné le reversement.');
      }
      if (succeeded) {
        const journalId = randomUUID();
        for (const entry of [
          { account: LedgerAccount.PAYOUT_CLEARING, direction: LedgerDirection.DEBIT, suffix: 'clearing-settlement' },
          { account: LedgerAccount.CASH_BANK, direction: LedgerDirection.CREDIT, suffix: 'cash-bank-settlement' },
        ]) {
          await tx.ledgerEntry.create({
            data: {
              journalId, walletId: payout.walletId, shopId: payout.shopId,
              merchantPayoutId: payout.id, type: LedgerEntryType.MERCHANT_PAYOUT,
              account: entry.account, direction: entry.direction,
              amount: payout.amount, currency: payout.currency,
              idempotencyKey: `payout:${payout.id}:${entry.suffix}`,
              metadata: { settlement: 'MANUAL_ADMIN_CONFIRMED' },
            },
          });
        }
        const changed = await tx.merchantPayout.updateMany({
          where: { id: payoutId, status: MerchantPayoutStatus.REQUESTED },
          data: { status: MerchantPayoutStatus.SUCCEEDED, processedAt: new Date() },
        });
        if (changed.count !== 1) throw new ConflictException('Le reversement a déjà été traité.');
        const updated = await tx.merchantPayout.findUnique({ where: { id: payoutId } });
        if (!updated) throw new NotFoundException('Reversement introuvable après traitement.');
        await tx.merchantPayoutAudit.create({ data: { payoutId, actorId, action: 'MANUAL_PAYOUT_SUCCEEDED', reason: normalizedReason } });
        return updated;
      }

      const wallet = await tx.merchantWallet.findUniqueOrThrow({ where: { id: payout.walletId } });
      await tx.merchantWallet.update({
        where: { id: wallet.id },
        data: { availableBalance: { increment: payout.amount } },
      });
      const journalId = randomUUID();
      for (const entry of [
        { account: LedgerAccount.PAYOUT_CLEARING, direction: LedgerDirection.DEBIT, suffix: 'clearing-reversal' },
        { account: LedgerAccount.MERCHANT_AVAILABLE, direction: LedgerDirection.CREDIT, suffix: 'available-reversal' },
      ]) {
        await tx.ledgerEntry.create({
          data: {
            journalId, walletId: wallet.id, shopId: payout.shopId,
            merchantPayoutId: payout.id, type: LedgerEntryType.PAYOUT_REVERSAL,
            account: entry.account, direction: entry.direction,
            amount: payout.amount,
            idempotencyKey: `payout:${payout.id}:${entry.suffix}`,
          },
        });
      }
      const updated = await tx.merchantPayout.update({
        where: { id: payoutId },
        data: { status: MerchantPayoutStatus.FAILED, failureReason: normalizedReason, processedAt: new Date() },
      });
      await tx.merchantPayoutAudit.create({ data: { payoutId, actorId, action: 'MANUAL_PAYOUT_FAILED', reason: normalizedReason } });
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    const shop = await this.prisma.shop.findUnique({ where: { id: result.shopId }, select: { userId: true } });
    if (shop) {
      await this.prisma.notification.create({
        data: {
          userId: shop.userId,
          type: result.status === MerchantPayoutStatus.SUCCEEDED ? 'PAYOUT_SUCCEEDED' : 'PAYOUT_FAILED',
          title: result.status === MerchantPayoutStatus.SUCCEEDED ? 'Reversement effectué' : 'Reversement refusé',
          message: result.status === MerchantPayoutStatus.SUCCEEDED
            ? 'Votre demande de reversement a été exécutée.'
            : `Votre demande de reversement a échoué : ${result.failureReason ?? 'motif communiqué par l’administration'}.`,
          link: '/?view=merchant-space',
        },
      });
    }
    return result;
  }

  private parsePayoutCsv(buffer: Buffer) {
    const lines = buffer.toString('utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) throw new BadRequestException('Le relevé CSV est vide.');
    const parse = (line: string) => { const out: string[] = []; let value = '', quoted = false; for (let i=0;i<line.length;i++){const c=line[i];if(c==='"'&&quoted&&line[i+1]==='"'){value+='"';i++;}else if(c==='"')quoted=!quoted;else if((c===','||c===';'||c==='\t')&&!quoted){out.push(value.trim());value='';}else value+=c;}out.push(value.trim());return out;};
    const headers=parse(lines[0]).map(v=>v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,''));
    const col=(names:string[])=>headers.findIndex(h=>names.includes(h));
    const ref=col(['reference','providerreference','transactionid','transactionreference','externalid','idtransaction']),date=col(['date','transactiondate','datetime','dateoperation']),amount=col(['amount','montant','transactionamount']),status=col(['status','statut','etat','transactionstatus']),phone=col(['phone','telephone','msisdn','numero','destination']),currency=col(['currency','devise']);
    if([ref,date,amount,status].some(v=>v<0))throw new BadRequestException('Colonnes obligatoires : référence, date, montant et statut.');
    return lines.slice(1).map((line,index)=>{const cells=parse(line),v=(i:number)=>i<0?'':(cells[i]??'').trim(),raw=Object.fromEntries(headers.map((h,i)=>[h,cells[i]??'']));const d=new Date(v(date)),n=Number(v(amount).replace(/\s/g,'').replace(/,(?=\d{1,2}$)/,'.'));if(!v(ref)||Number.isNaN(d.getTime())||!Number.isFinite(n)||n<0)throw new BadRequestException('Donnée invalide à la ligne '+(index+2)+'.');const cur=(v(currency)||'XOF').toUpperCase();if(cur!=='XOF')throw new BadRequestException('Seule la devise XOF est acceptée.');return {rowNumber:index+2,providerReference:v(ref),transactionDate:d,amount:n,providerStatus:v(status),phone:v(phone)||null,currency:cur,rawData:raw};});
  }

  async importPayoutStatement(provider: PaymentProvider, file: {buffer:Buffer;originalname:string;size:number}, actorId: string) {
    if(!file?.buffer?.length)throw new BadRequestException('Fichier CSV obligatoire.');
    if(file.size>5*1024*1024)throw new BadRequestException('Fichier trop volumineux (5 Mo maximum).');
    if(!file.originalname.toLowerCase().endsWith('.csv'))throw new BadRequestException('Format accepté : CSV uniquement.');
    const fileHash=createHash('sha256').update(file.buffer).digest('hex');
    if(await this.prisma.payoutReconciliationBatch.findUnique({where:{provider_fileHash:{provider,fileHash}}}))throw new ConflictException('Ce relevé a déjà été importé.');
    const rows=this.parsePayoutCsv(file.buffer),seen=new Set<string>(),prepared:any[]=[];
    for(const row of rows){
      const key=row.providerReference.toLowerCase(),duplicate=seen.has(key);seen.add(key);
      const settled=/success|paid|settled|completed|successful|effectue|reussi|succes/i.test(row.providerStatus);
      if(!settled){prepared.push({...row,status:'NOT_SETTLED',merchantPayoutId:null,difference:null});continue;}
      if(duplicate){prepared.push({...row,status:'DUPLICATE',merchantPayoutId:null,difference:null});continue;}
      const found=await this.prisma.merchantPayout.findMany({where:{provider,OR:[{providerReference:row.providerReference},{externalPayoutId:row.providerReference}]},select:{id:true,amount:true,currency:true},take:2});
      if(found.length!==1){prepared.push({...row,status:found.length?'DUPLICATE':'MISSING_INTERNAL',merchantPayoutId:null,difference:null});continue;}
      const payout=found[0],delta=Number((row.amount-Number(payout.amount)).toFixed(2)),matched=Math.abs(delta)<0.005&&payout.currency===row.currency;
      prepared.push({...row,status:matched?'MATCHED':'AMOUNT_MISMATCH',merchantPayoutId:payout.id,difference:delta===0?null:new Prisma.Decimal(delta.toFixed(2))});
    }
    const dates=rows.map(r=>r.transactionDate),matchedRows=prepared.filter(r=>r.status==='MATCHED').length;
    const totalAmount=prepared.filter(r=>!['NOT_SETTLED','DUPLICATE'].includes(r.status)).reduce((sum,r)=>sum+r.amount,0);
    return this.prisma.payoutReconciliationBatch.create({data:{provider,fileName:file.originalname.slice(0,255),fileHash,periodStart:new Date(Math.min(...dates.map(d=>d.getTime()))),periodEnd:new Date(Math.max(...dates.map(d=>d.getTime()))),totalRows:prepared.length,matchedRows,exceptionRows:prepared.length-matchedRows,totalAmount:new Prisma.Decimal(totalAmount.toFixed(2)),createdById:actorId,lines:{create:prepared.map(r=>({rowNumber:r.rowNumber,providerReference:r.providerReference,transactionDate:r.transactionDate,amount:new Prisma.Decimal(r.amount.toFixed(2)),currency:r.currency,providerStatus:r.providerStatus,phone:r.phone,status:r.status,difference:r.difference,merchantPayoutId:r.merchantPayoutId,rawData:r.rawData}))}},include:{createdBy:{select:{id:true,name:true}}}});
  }

  listPayoutReconciliationBatches(){return this.prisma.payoutReconciliationBatch.findMany({orderBy:{createdAt:'desc'},take:50,include:{createdBy:{select:{id:true,name:true}}}});}
  async payoutReconciliationBatchDetail(id:string){const batch=await this.prisma.payoutReconciliationBatch.findUnique({where:{id},include:{createdBy:{select:{id:true,name:true}},lines:{orderBy:{rowNumber:'asc'},include:{merchantPayout:{select:{id:true,amount:true,status:true,providerReference:true,destinationPhone:true,shop:{select:{name:true}}}}}}}});if(!batch)throw new NotFoundException('Import introuvable.');return batch;}

}
