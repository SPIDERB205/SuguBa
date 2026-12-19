import { API_BASE, apiRequest } from './api';
import type { FinanceSummary, FinancePage, CommissionRecord, MerchantBalance, FinanceLedgerEntry, AdminPayout, AdminPayoutPage, Expense, ExpenseDashboard, ExpensePage, CreateExpenseInput, ExpensePaymentMethod, FinancePeriod, FinancePeriodChecklist, PaymentReconciliationBatch, PaymentReconciliationDetail, PayoutReconciliationBatch, PayoutReconciliationDetail } from '../types/finance.types';
function query(params:Record<string,string|number|undefined>){const search=new URLSearchParams();Object.entries(params).forEach(([key,value])=>{if(value!==undefined&&value!=='')search.set(key,String(value));});return search.toString();}
async function uploadExpenseAttachments(id:string,files:File[]){if(!files.length)return;const form=new FormData();files.forEach(file=>form.append('files',file));const token=localStorage.getItem('suguba-admin-token');if(!token)throw new Error('Session expirée.');const response=await fetch(`${API_BASE}/admin/expenses/${id}/attachments`,{method:'POST',headers:{Authorization:`Bearer ${token}`},body:form});const data=await response.json();if(!response.ok)throw new Error(data?.message??'Téléversement impossible.');return data as Expense;}
async function downloadExpenseAttachment(expenseId:string,attachmentId:string,fileName:string){const token=localStorage.getItem('suguba-admin-token');if(!token)throw new Error('Session expirée.');const response=await fetch(`${API_BASE}/admin/expenses/${expenseId}/attachments/${attachmentId}`,{headers:{Authorization:`Bearer ${token}`}});if(!response.ok)throw new Error('Téléchargement du justificatif impossible.');const url=URL.createObjectURL(await response.blob());const link=document.createElement('a');link.href=url;link.download=fileName;document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);}
export const financeApi={
 summary:(days:number)=>apiRequest<FinanceSummary>(`/admin/finance/summary?days=${days}`),
 commissionRate:()=>apiRequest<import('../types/finance.types').CommissionRateSettings>('/admin/finance/commission-rate'),
 updateCommissionRate:(rateBps:number,reason:string)=>apiRequest<import('../types/finance.types').CommissionRateSettings>('/admin/finance/commission-rate',{method:'POST',body:JSON.stringify({rateBps,reason})}),
 commissions:(page:number,limit:number,status='')=>apiRequest<FinancePage<CommissionRecord>>(`/admin/finance/commissions?${query({page,limit,status})}`),
 balances:(page:number,limit:number,search='')=>apiRequest<FinancePage<MerchantBalance>>(`/admin/finance/balances?${query({page,limit,search})}`),
 ledger:(page:number,limit:number,account='')=>apiRequest<FinancePage<FinanceLedgerEntry>>(`/admin/finance/ledger?${query({page,limit,account})}`),
 payouts:(page=1,limit=50,status='')=>apiRequest<AdminPayoutPage>(`/admin/payouts?${query({page,limit,status})}`),
 reconcilePayout:(id:string,input:{providerReference:string;reportedAmount:number;providerStatus:'CONFIRMED_PAID'|'PENDING'|'NOT_FOUND';statementDate:string;notes?:string})=>apiRequest<{reconciliationStatus:string;payoutStatusUnchanged:string}>(`/admin/payouts/${id}/reconcile`,{method:'POST',body:JSON.stringify(input)}),
 expenses:(params:{page:number;limit:number;status?:string;category?:string;q?:string})=>apiRequest<ExpensePage>(`/admin/expenses?${query(params)}`),
 expenseDashboard:()=>apiRequest<ExpenseDashboard>('/admin/expenses/dashboard'),
 expense:(id:string)=>apiRequest<Expense>(`/admin/expenses/${id}`),
 createExpense:(input:CreateExpenseInput)=>apiRequest<Expense>('/admin/expenses',{method:'POST',body:JSON.stringify(input)}),
 submitExpense:(id:string)=>apiRequest<Expense>(`/admin/expenses/${id}/submit`,{method:'POST'}),
 approveExpense:(id:string,comment?:string)=>apiRequest<Expense>(`/admin/expenses/${id}/approve`,{method:'POST',body:JSON.stringify({comment})}),
 rejectExpense:(id:string,reason:string)=>apiRequest<Expense>(`/admin/expenses/${id}/reject`,{method:'POST',body:JSON.stringify({reason})}),
 payExpense:(id:string,method:ExpensePaymentMethod,paymentReference:string)=>apiRequest<Expense>(`/admin/expenses/${id}/pay`,{method:'POST',body:JSON.stringify({method,paymentReference})}),
 reconciliationBatches:()=>apiRequest<PaymentReconciliationBatch[]>('/admin/payment-reconciliation'),
 reconciliationBatch:(id:string)=>apiRequest<PaymentReconciliationDetail>(`/admin/payment-reconciliation/${id}`),
 reconciliationCandidates:(id:string,q:string)=>apiRequest<import('../types/finance.types').PaymentReconciliationCandidate[]>(`/admin/payment-reconciliation/${id}/candidates?${query({q})}`),
 resolveReconciliationLine:(id:string,input:{decision:'MATCH'|'REJECT';reason:string;paymentTransactionId?:string})=>apiRequest<import('../types/finance.types').PaymentReconciliationDecision>(`/admin/payment-reconciliation/${id}/resolve`,{method:'POST',body:JSON.stringify(input)}),
 payoutReconciliationBatches:()=>apiRequest<PayoutReconciliationBatch[]>('/admin/payout-reconciliation'),
 payoutReconciliationBatch:(id:string)=>apiRequest<PayoutReconciliationDetail>(`/admin/payout-reconciliation/${id}`),
 importPayoutReconciliation:async(provider:string,file:File)=>{const form=new FormData();form.append('file',file);const token=localStorage.getItem('suguba-admin-token');if(!token)throw new Error('Session expirée.');const response=await fetch(`${API_BASE}/admin/payout-reconciliation/import?provider=${provider}`,{method:'POST',headers:{Authorization:`Bearer ${token}`},body:form});const data=await response.json();if(!response.ok)throw new Error(data?.message??'Import du relevé des reversements impossible.');return data as PayoutReconciliationBatch;},
 importReconciliation:async(provider:string,file:File)=>{const form=new FormData();form.append('file',file);const token=localStorage.getItem('suguba-admin-token');if(!token)throw new Error('Session expirée.');const response=await fetch(`${API_BASE}/admin/payment-reconciliation/import?provider=${provider}`,{method:'POST',headers:{Authorization:`Bearer ${token}`},body:form});const data=await response.json();if(!response.ok)throw new Error(data?.message??'Import du relevé impossible.');return data as PaymentReconciliationBatch;},
 financePeriods:()=>apiRequest<FinancePeriod[]>('/admin/finance/periods'),
 createFinancePeriod:(month:string)=>apiRequest<FinancePeriod>('/admin/finance/periods',{method:'POST',body:JSON.stringify({month})}),
 financePeriodChecklist:(id:string)=>apiRequest<FinancePeriodChecklist>(`/admin/finance/periods/${id}/checklist`),
 prepareFinancePeriod:(id:string)=>apiRequest<FinancePeriod>(`/admin/finance/periods/${id}/prepare`,{method:'POST'}),
 approveFinancePeriod:(id:string)=>apiRequest<FinancePeriod>(`/admin/finance/periods/${id}/approve`,{method:'POST'}),
 lockFinancePeriod:(id:string)=>apiRequest<FinancePeriod>(`/admin/finance/periods/${id}/lock`,{method:'POST'}),
 uploadExpenseAttachments,downloadExpenseAttachment,
};
