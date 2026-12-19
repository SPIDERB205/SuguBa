import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { PaymentProvider, PaymentTransactionStatus, Prisma, ReconciliationLineStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RequestUser } from '../common/types/request-user.type';

type CsvRow = { rowNumber:number; externalTransactionId:string|null; providerReference:string|null; transactionDate:Date; amount:number; currency:string; providerStatus:string; phone:string|null; rawData:Record<string,string> };
const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
function parseCsv(text:string):string[][] {
 const first=text.split(/\r?\n/,1)[0]??'';
 const delimiter=(first.match(/;/g)?.length??0)>(first.match(/,/g)?.length??0)?';':',';
 const rows:string[][]=[];let row:string[]=[],field='',quoted=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){field+='"';i++;}else quoted=!quoted;}else if(c===delimiter&&!quoted){row.push(field.trim());field='';}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field.trim());if(row.some(x=>x!==''))rows.push(row);row=[];field='';}else field+=c;}
 row.push(field.trim());if(row.some(x=>x!==''))rows.push(row);return rows;
}
function parseDate(value:string):Date {
 const s=value.trim();let d:Date;
 const m=s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
 if(m)d=new Date(Date.UTC(Number(m[3]),Number(m[2])-1,Number(m[1]),Number(m[4]??0),Number(m[5]??0),Number(m[6]??0)));
 else d=new Date(s);
 if(Number.isNaN(d.getTime()))throw new BadRequestException(`Date invalide dans le relevé : ${value}`);
 return d;
}
function parseAmount(value:string):number {
 let s=value.replace(/[\s\u00a0]/g,'').replace(/[FCFAfcfa]/g,'').replace(/XOF/gi,'').trim();
 if(s.includes(',')&&s.includes('.'))s=s.lastIndexOf(',')>s.lastIndexOf('.')?s.replace(/\./g,'').replace(',','.'):s.replace(/,/g,'');
 else if(s.includes(','))s=s.replace(',','.');
 const amount=Number(s);if(!Number.isFinite(amount)||amount<0||!Number.isSafeInteger(Math.round(amount*100)))throw new BadRequestException(`Montant invalide dans le relevé : ${value}`);
 return Math.round(amount*100)/100;
}
const settled=(s:string)=>['success','successful','completed','paid','succes','reussi','reussie','valide','validee','effectue','effectuee','confirmed'].includes(normalize(s));
@Injectable()
export class PaymentReconciliationService {
 constructor(private readonly prisma:PrismaService){}
 private rows(buffer:Buffer):CsvRow[] {
  const text=buffer.toString('utf8').replace(/^\uFEFF/,'');if(text.includes('\uFFFD'))throw new BadRequestException('Le fichier doit être encodé en UTF-8.');
  const matrix=parseCsv(text);if(matrix.length<2)throw new BadRequestException('Le relevé doit contenir une ligne d’en-tête et au moins une transaction.');
  if(matrix.length>20001)throw new BadRequestException('Maximum 20 000 lignes par import.');
  const headers=matrix[0].map(normalize);
  const find=(aliases:string[])=>headers.findIndex(h=>aliases.includes(h));
  const columns={id:find(['transactionid','idtransaction','externaltransactionid','transactionreference','id']),reference:find(['reference','providerreference','merchantreference','referencetransaction']),date:find(['date','transactiondate','datetime','dateoperation']),amount:find(['amount','montant','transactionamount']),currency:find(['currency','devise']),status:find(['status','statut','transactionstatus','etat']),phone:find(['phone','telephone','msisdn','numero'])};
  for(const key of ['date','amount','status'] as const)if(columns[key]<0)throw new BadRequestException(`Colonne obligatoire manquante : ${key}.`);
  return matrix.slice(1).map((cells,index)=>{
   const value=(i:number)=>i>=0?(cells[i]??'').trim():'';
   const rawData=Object.fromEntries(headers.map((h,i)=>[h,cells[i]??'']));
   const externalTransactionId=value(columns.id)||null,providerReference=value(columns.reference)||null;
   const currency=(value(columns.currency)||'XOF').toUpperCase();
   if(currency!=='XOF')throw new BadRequestException(`Devise non prise en charge à la ligne ${index+2} : ${currency}.`);
   return {rowNumber:index+2,externalTransactionId,providerReference,transactionDate:parseDate(value(columns.date)),amount:parseAmount(value(columns.amount)),currency,providerStatus:value(columns.status),phone:value(columns.phone)||null,rawData};
  });
 }
 async import(provider:PaymentProvider,file:{buffer:Buffer;originalname:string;size:number},actor:RequestUser){
  if(!file?.buffer?.length)throw new BadRequestException('Fichier CSV obligatoire.');
  if(file.size>5*1024*1024)throw new BadRequestException('Fichier trop volumineux (5 Mo maximum).');
  if(!file.originalname.toLowerCase().endsWith('.csv'))throw new BadRequestException('Format accepté : CSV uniquement.');
  const hash=createHash('sha256').update(file.buffer).digest('hex');
  if(await this.prisma.paymentReconciliationBatch.findUnique({where:{provider_fileHash:{provider,fileHash:hash}}}))throw new ConflictException('Ce relevé a déjà été importé pour cet opérateur.');
  const rows=this.rows(file.buffer),dates=rows.map(r=>r.transactionDate);
  const minDate=new Date(Math.min(...dates.map(d=>d.getTime()))),maxDate=new Date(Math.max(...dates.map(d=>d.getTime())));
  const seenIds=new Set<string>(),seenReferences=new Set<string>(),matchedPaymentIds=new Set<string>(),prepared:Array<any>=[];
  for(const row of rows){
   if(!settled(row.providerStatus)){prepared.push({...row,status:ReconciliationLineStatus.NOT_SETTLED,paymentTransactionId:null,difference:null});continue;}
   if(!row.externalTransactionId&&!row.providerReference){
    prepared.push({...row,status:ReconciliationLineStatus.MISSING_INTERNAL,paymentTransactionId:null,difference:null});
    continue;
   }
   const normalizedId=row.externalTransactionId?.trim().toLowerCase();
   const normalizedReference=row.providerReference?.trim().toLowerCase();
   if((normalizedId&&seenIds.has(normalizedId))||(normalizedReference&&seenReferences.has(normalizedReference))){
    prepared.push({...row,status:ReconciliationLineStatus.DUPLICATE,paymentTransactionId:null,difference:null});
    continue;
   }
   if(normalizedId)seenIds.add(normalizedId);
   if(normalizedReference)seenReferences.add(normalizedReference);
   const priorLine=await this.prisma.paymentReconciliationLine.findFirst({
    where:{
     batch:{is:{provider}},
     OR:[
      ...(row.externalTransactionId?[{externalTransactionId:row.externalTransactionId}]:[]),
      ...(row.providerReference?[{providerReference:row.providerReference}]:[])
     ]
    },
    select:{id:true}
   });
   if(priorLine){
    prepared.push({...row,status:ReconciliationLineStatus.DUPLICATE,paymentTransactionId:null,difference:null});
    continue;
   }
   const byId=row.externalTransactionId
    ? await this.prisma.paymentTransaction.findMany({
      where:{provider,externalTransactionId:row.externalTransactionId},
      take:2,select:{id:true,amount:true,currency:true,status:true}
     })
    : [];
   const byReference=row.providerReference
    ? await this.prisma.paymentTransaction.findMany({
      where:{provider,providerReference:row.providerReference},
      take:2,select:{id:true,amount:true,currency:true,status:true}
     })
    : [];
   const idPayment=byId.length===1?byId[0]:null;
   const referencePayment=byReference.length===1?byReference[0]:null;
   const hasBothIdentifiers=Boolean(row.externalTransactionId&&row.providerReference);
   const ambiguous=byId.length>1||byReference.length>1||
    (hasBothIdentifiers&&(!idPayment||!referencePayment||idPayment.id!==referencePayment.id));
   if(ambiguous){
    prepared.push({...row,status:ReconciliationLineStatus.AMOUNT_MISMATCH,paymentTransactionId:null,difference:null});
    continue;
   }
   const payment=idPayment??referencePayment;
   if(!payment){prepared.push({...row,status:ReconciliationLineStatus.MISSING_INTERNAL,paymentTransactionId:null,difference:null});continue;}
   if(matchedPaymentIds.has(payment.id)){
    prepared.push({...row,status:ReconciliationLineStatus.DUPLICATE,paymentTransactionId:null,difference:null});
    continue;
   }
   matchedPaymentIds.add(payment.id);
   const delta=Number((row.amount-Number(payment.amount)).toFixed(2));
   const ok=Math.abs(delta)<0.005&&payment.currency===row.currency&&payment.status===PaymentTransactionStatus.PAID;
   prepared.push({...row,status:ok?ReconciliationLineStatus.MATCHED:ReconciliationLineStatus.AMOUNT_MISMATCH,paymentTransactionId:payment.id,difference:delta===0?null:new Prisma.Decimal(delta.toFixed(2))});
  }
  const matchedRows=prepared.filter(x=>x.status===ReconciliationLineStatus.MATCHED).length;
  const exceptionRows=prepared.length-matchedRows;
  const totalAmount=prepared.filter(x=>x.status!==ReconciliationLineStatus.NOT_SETTLED&&x.status!==ReconciliationLineStatus.DUPLICATE).reduce((sum,x)=>sum+x.amount,0);
  const batch=await this.prisma.paymentReconciliationBatch.create({data:{
   id:randomUUID(),provider,fileName:file.originalname.slice(0,255),fileHash:hash,periodStart:minDate,periodEnd:maxDate,totalRows:prepared.length,matchedRows,exceptionRows,totalAmount:new Prisma.Decimal(totalAmount.toFixed(2)),createdById:actor.id,
   lines:{create:prepared.map(x=>({rowNumber:x.rowNumber,externalTransactionId:x.externalTransactionId,providerReference:x.providerReference,transactionDate:x.transactionDate,amount:new Prisma.Decimal(x.amount.toFixed(2)),currency:x.currency,providerStatus:x.providerStatus,phone:x.phone,status:x.status,difference:x.difference,paymentTransactionId:x.paymentTransactionId,rawData:x.rawData}))}
  },include:{createdBy:{select:{id:true,name:true}}}});
  return batch;
 }
 async candidates(lineId:string,search:string){
  const line=await this.prisma.paymentReconciliationLine.findUnique({where:{id:lineId},include:{batch:true}});
  if(!line)throw new NotFoundException('Ligne de rapprochement introuvable.');
  if(line.status===ReconciliationLineStatus.MATCHED)throw new ConflictException('Cette ligne est déjà rapprochée.');
  const term=search.trim();
  if(term.length<3)throw new BadRequestException('Saisissez au moins 3 caractères pour rechercher une transaction.');
  const payments=await this.prisma.paymentTransaction.findMany({
   where:{provider:line.batch.provider,status:PaymentTransactionStatus.PAID,currency:line.currency,amount:line.amount,
    OR:[{id:term},{externalTransactionId:{contains:term,mode:'insensitive'}},{providerReference:{contains:term,mode:'insensitive'}}],
    reconciliationLines:{none:{id:{not:line.id}}}
   },
   select:{id:true,provider:true,status:true,amount:true,currency:true,externalTransactionId:true,providerReference:true,paidAt:true,createdAt:true,order:{select:{id:true}}},
   orderBy:{paidAt:'desc'},take:10
  });
  return payments.filter(payment=>
   (!line.externalTransactionId||line.externalTransactionId===payment.externalTransactionId)&&
   (!line.providerReference||line.providerReference===payment.providerReference)
  );
 }

 async resolveLine(lineId:string,input:{decision:'MATCH'|'REJECT';reason:string;paymentTransactionId?:string},actor:RequestUser){
  const reason=input.reason?.trim();
  if(!reason||reason.length<8||reason.length>1000)throw new BadRequestException('La justification doit contenir entre 8 et 1 000 caractères.');
  if(input.decision!=='MATCH'&&input.decision!=='REJECT')throw new BadRequestException('Décision invalide.');
  if(input.decision==='MATCH'&&!input.paymentTransactionId)throw new BadRequestException('Sélectionnez la transaction SuguBa à rapprocher.');
  try {
   return await this.prisma.$transaction(async tx=>{
   const line=await tx.paymentReconciliationLine.findUnique({where:{id:lineId},include:{batch:true}});
   if(!line)throw new NotFoundException('Ligne de rapprochement introuvable.');
   if(line.status===ReconciliationLineStatus.MATCHED)throw new ConflictException('Cette ligne est déjà rapprochée.');
   let paymentTransactionId:string|null=null;
   if(input.decision==='MATCH'){
    const payment=await tx.paymentTransaction.findUnique({where:{id:input.paymentTransactionId!}});
    if(!payment)throw new NotFoundException('Transaction SuguBa introuvable.');
    if(payment.provider!==line.batch.provider||payment.status!==PaymentTransactionStatus.PAID||payment.currency!==line.currency||Number(payment.amount)!==Number(line.amount))
     throw new ConflictException('Rapprochement refusé : opérateur, statut payé, devise ou montant différent.');
    if(line.externalTransactionId&&line.externalTransactionId!==payment.externalTransactionId)
     throw new ConflictException('L’identifiant de transaction opérateur ne correspond pas.');
    if(line.providerReference&&line.providerReference!==payment.providerReference)
     throw new ConflictException('La référence opérateur ne correspond pas.');
    const linked=await tx.paymentReconciliationLine.findFirst({where:{paymentTransactionId:payment.id,id:{not:line.id}},select:{id:true}});
    if(linked)throw new ConflictException('Cette transaction est déjà liée à une autre ligne de rapprochement.');
    paymentTransactionId=payment.id;
    const claimed=await tx.paymentReconciliationLine.updateMany({
     where:{id:line.id,status:{not:ReconciliationLineStatus.MATCHED}},
     data:{status:ReconciliationLineStatus.MATCHED,paymentTransactionId,difference:null}
    });
    if(claimed.count!==1)throw new ConflictException('Cette ligne vient d’être rapprochée par un autre administrateur.');
    await tx.paymentReconciliationBatch.update({
     where:{id:line.batchId},
     data:{matchedRows:{increment:1},exceptionRows:{decrement:1}}
    });
   }
   return tx.paymentReconciliationDecision.create({data:{lineId:line.id,actorId:actor.id,decision:input.decision,reason,previousStatus:line.status,paymentTransactionId},include:{actor:{select:{id:true,name:true}}}});
   });
  } catch (error) {
   if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    throw new ConflictException('Cette transaction est déjà liée à une autre ligne de rapprochement.');
   }
   throw error;
  }
 }

 list(){return this.prisma.paymentReconciliationBatch.findMany({orderBy:{createdAt:'desc'},take:50,include:{createdBy:{select:{id:true,name:true}}}});}
 async detail(id:string){const batch=await this.prisma.paymentReconciliationBatch.findUnique({where:{id},include:{createdBy:{select:{id:true,name:true}},lines:{orderBy:{rowNumber:'asc'},include:{paymentTransaction:{select:{id:true,providerReference:true,externalTransactionId:true,status:true,amount:true,order:{select:{id:true}}}},decisions:{orderBy:{createdAt:'desc' as const},include:{actor:{select:{id:true,name:true}}}}}}}});if(!batch)throw new NotFoundException('Import de rapprochement introuvable.');return batch;}
}
