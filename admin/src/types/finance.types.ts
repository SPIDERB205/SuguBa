export type FinanceSummary = {
  earnedPlatformCommission: number | string;
  platformEscrow: number | string;
  merchantPending: number | string;
  merchantAvailable: number | string;
  providerVolumes: Array<{ provider: string; _sum: { amount: number | string | null }; _count: { _all: number } }>;
};
export type FinancePage<T> = { items: T[]; pagination: { page: number; limit: number; total: number; totalPages: number } };
export type CommissionRecord = {
  id: string; orderId: string; shopId: string; commissionRateBps: number; commissionBase: number | string;
  grossPlatformCommission: number | string; netPlatformAmount: number | string; netMerchantAmount: number | string;
  status: string; createdAt: string; earnedAt: string | null; shop: { name: string };
};
export type MerchantBalance = {
  id: string; shopId: string; currency: string; pendingBalance: number | string; availableBalance: number | string;
  debtBalance: number | string; updatedAt: string; shop: { name: string; region: string; neighborhood: string };
};
export type FinanceLedgerEntry = {
  id: string; journalId: string; shopId: string | null; orderId: string | null; expenseId?: string | null; type: string; account: string;
  direction: string; amount: number | string; currency: string; idempotencyKey: string; createdAt: string;
  shop: { name: string } | null;
};
export type AdminPayoutSummary = Record<'REQUESTED'|'PROCESSING'|'SUCCEEDED'|'FAILED'|'CANCELLED',{count:number;amount:number}> & {walletPending:number;walletAvailable:number};
export type AdminPayoutPage = {items:AdminPayout[];pagination:{page:number;limit:number;total:number;totalPages:number};summary:AdminPayoutSummary};
export type AdminPayout = {
  id: string; mode: string; provider: string | null; amount: number | string; currency: string;
  destinationPhone: string; status: string; providerReference: string | null; processedAt: string | null;
  failureReason: string | null; createdAt: string; shop: { name: string };
  audits: Array<{ id:string; actorId:string; action: string; reason: string; details?:unknown; createdAt: string; actor: { name: string } }>;
};

export type ExpenseCategory='OPERATIONS'|'TRANSPORT'|'EQUIPMENT'|'MARKETING'|'SALARIES'|'UTILITIES'|'RENT'|'MAINTENANCE'|'OTHER';
export type ExpenseStatus='DRAFT'|'PENDING_APPROVAL'|'APPROVED'|'REJECTED'|'PAID'|'CANCELLED';
export type ExpensePaymentMethod='CASH'|'BANK_TRANSFER'|'MOBILE_MONEY'|'CARD';
export type ExpenseAction='SUBMIT'|'APPROVE'|'REJECT'|'PAY';
export type ExpenseAttachment={id:string;url:string;originalName:string;mimeType:string;size:number;createdAt:string};
export type Expense={id:string;title:string;description:string|null;category:ExpenseCategory;amount:number|string;currency:string;vendor:string|null;reference:string|null;expenseDate:string;status:ExpenseStatus;createdById:string;submittedAt:string|null;approvedById:string|null;approvedAt:string|null;rejectionReason:string|null;paidById:string|null;paidAt:string|null;paymentMethod:ExpensePaymentMethod|null;paymentReference:string|null;createdAt:string;updatedAt:string;createdBy:{id:string;name:string};approvedBy:{id:string;name:string}|null;paidBy:{id:string;name:string}|null;attachments:ExpenseAttachment[];approvals?:Array<{id:string;decision:string;comment:string|null;createdAt:string;actor:{id:string;name:string}}>;audits?:Array<{id:string;action:string;fromStatus:ExpenseStatus|null;toStatus:ExpenseStatus|null;note:string|null;createdAt:string;actor:{id:string;name:string}}>;};
export type ExpensePage={items:Expense[];pagination:{page:number;limit:number;total:number;totalPages:number}};
export type ExpenseDashboard={byStatus:Array<{status:ExpenseStatus;_count:{_all:number};_sum:{amount:number|string|null}}>;paidAmount:number|string;paidCount:number;pendingAmount:number|string;pendingCount:number};
export type CreateExpenseInput={title:string;description?:string;category:ExpenseCategory;amount:number;vendor?:string;reference?:string;expenseDate:string};

export type FinancePeriodStatus='OPEN'|'READY'|'APPROVED'|'LOCKED';
export type FinancePeriod={
 id:string;periodKey:string;startsAt:string;endsAt:string;status:FinancePeriodStatus;debitTotal:number|string;creditTotal:number|string;
 createdAt:string;approvedAt:string|null;lockedAt:string|null;
 createdBy:{id:string;name:string};approvedBy:{id:string;name:string}|null;lockedBy:{id:string;name:string}|null;
 audits?:Array<{id:string;action:string;createdAt:string;actor:{id:string;name:string};details?:unknown}>;
};
export type FinancePeriodChecklist={
 periodId:string;canPrepare:boolean;unbalancedJournals:number;
 totals:{debit:number;credit:number;entries:number;journals:number};
 unresolved:{pendingPayments:number;pendingRefunds:number;pendingPayouts:number;pendingExpenses:number};
 checks:Array<{key:string;label:string;count:number;blocking:boolean}>;
};

export type ReconciliationLineStatus='MATCHED'|'AMOUNT_MISMATCH'|'MISSING_INTERNAL'|'DUPLICATE'|'NOT_SETTLED';
export type PaymentReconciliationBatch={id:string;provider:'ORANGE_MONEY'|'WAVE'|'MOOV_MONEY';fileName:string;periodStart:string;periodEnd:string;totalRows:number;matchedRows:number;exceptionRows:number;totalAmount:number|string;createdAt:string;createdBy:{id:string;name:string}};
export type PaymentReconciliationDecision={id:string;decision:'MATCH'|'REJECT';reason:string;previousStatus:ReconciliationLineStatus;paymentTransactionId:string|null;createdAt:string;actor:{id:string;name:string}};
export type PaymentReconciliationDetail=PaymentReconciliationBatch&{lines:Array<{id:string;rowNumber:number;externalTransactionId:string|null;providerReference:string|null;transactionDate:string;amount:number|string;currency:string;providerStatus:string;phone:string|null;status:ReconciliationLineStatus;difference:number|string|null;paymentTransaction:{id:string;providerReference:string|null;externalTransactionId:string|null;status:string;amount:number|string;order:{id:string}}|null;decisions:PaymentReconciliationDecision[]}>};

export type CommissionRateAudit = { id:string; previousRateBps:number; newRateBps:number; changedById:string; reason:string|null; createdAt:string };
export type CommissionRateSettings = { rateBps:number; updatedAt:string; history:CommissionRateAudit[] };

export type PayoutReconciliationStatus='MATCHED'|'AMOUNT_MISMATCH'|'MISSING_INTERNAL'|'DUPLICATE'|'NOT_SETTLED';
export type PayoutReconciliationBatch={id:string;provider:'ORANGE_MONEY'|'WAVE'|'MOOV_MONEY';fileName:string;periodStart:string;periodEnd:string;totalRows:number;matchedRows:number;exceptionRows:number;totalAmount:number|string;createdAt:string;createdBy:{id:string;name:string}};
export type PayoutReconciliationDetail=PayoutReconciliationBatch&{lines:Array<{id:string;rowNumber:number;providerReference:string|null;transactionDate:string;amount:number|string;currency:string;providerStatus:string;phone:string|null;status:PayoutReconciliationStatus;difference:number|string|null;merchantPayout:{id:string;amount:number|string;status:string;providerReference:string|null;destinationPhone:string;shop:{name:string}}|null}>};

export type PaymentReconciliationCandidate={id:string;provider:string;status:string;amount:number|string;currency:string;externalTransactionId:string|null;providerReference:string|null;paidAt:string|null;createdAt:string;order:{id:string}|null};
