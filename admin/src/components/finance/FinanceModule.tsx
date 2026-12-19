import { useCallback, useEffect, useState } from 'react';
import { financeApi } from '../../services/finance.api';
import type { FinanceSummary, FinancePage, CommissionRecord, MerchantBalance, FinanceLedgerEntry, AdminPayoutPage } from '../../types/finance.types';
import FinanceDashboard from './FinanceDashboard';
import FinancePeriodFilter from './FinancePeriodFilter';
import RevenueOverview from './RevenueOverview';
import CommissionManagement from './CommissionManagement';
import CommissionForm from './CommissionForm';
import MerchantBalances from './MerchantBalances';
import MerchantBalanceDetails from './MerchantBalanceDetails';
import ExpensesModule from './ExpensesModule';
import FinancialLedger from './FinancialLedger';
import LedgerEntryDetails from './LedgerEntryDetails';
import LedgerAdjustmentDialog from './LedgerAdjustmentDialog';
import FinancialReports from './FinancialReports';
import PeriodClosing from './PeriodClosing';
import FinanceAuditHistory from './FinanceAuditHistory';
import ReconciliationModule from './ReconciliationModule';
import PayoutsManagement from './PayoutsManagement';
import CodCashReconciliation from './CodCashReconciliation';

type Tab='overview'|'commissions'|'balances'|'expenses'|'ledger'|'reports'|'closing'|'reconciliation'|'cod-cash'|'payouts'|'audit';
const tabs:Array<{id:Tab;label:string}>=[{id:'overview',label:'Vue générale'},{id:'commissions',label:'Commissions'},{id:'balances',label:'Soldes commerçants'},{id:'expenses',label:'Dépenses'},{id:'ledger',label:'Journal comptable'},{id:'reports',label:'Rapports'},{id:'closing',label:'Clôture'},{id:'reconciliation',label:'Rapprochement Mobile Money'},{id:'cod-cash',label:'Rapprochement COD'},{id:'payouts',label:'Reversements'},{id:'audit',label:'Audit'}];
export default function FinanceModule(){
 const [tab,setTab]=useState<Tab>('overview'),[days,setDays]=useState(30),[summary,setSummary]=useState<FinanceSummary|null>(null);
 const [commissions,setCommissions]=useState<FinancePage<CommissionRecord>|null>(null),[balances,setBalances]=useState<FinancePage<MerchantBalance>|null>(null),[ledger,setLedger]=useState<FinancePage<FinanceLedgerEntry>|null>(null),[payouts,setPayouts]=useState<AdminPayoutPage|null>(null);
 const [balance,setBalance]=useState<MerchantBalance|null>(null),[entry,setEntry]=useState<FinanceLedgerEntry|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState('');
 const load=useCallback(async()=>{setLoading(true);setError('');try{const [s,c,b,l,p]=await Promise.all([financeApi.summary(days),financeApi.commissions(1,50),financeApi.balances(1,50),financeApi.ledger(1,50),financeApi.payouts()]);setSummary(s);setCommissions(c);setBalances(b);setLedger(l);setPayouts(p);}catch(e){setError(e instanceof Error?e.message:'Chargement financier impossible.');}finally{setLoading(false);}},[days]);
 useEffect(()=>{void load();},[load]);
 return <section className="panel content-panel finance-module">
  <div className="panel-heading"><div><span className="eyebrow">Pilotage financier · FCFA (XOF)</span><h2>Finances</h2><p className="muted">Commissions, portefeuilles, reversements et traçabilité comptable.</p></div><button className="secondary-btn" type="button" onClick={()=>void load()} disabled={loading}>{loading?'Actualisation…':'Actualiser'}</button></div>
  <nav className="finance-tabs" aria-label="Sections financières">{tabs.map(t=><button type="button" key={t.id} className={tab===t.id?'active':''} onClick={()=>setTab(t.id)}>{t.label}</button>)}</nav>
  {error&&<div className="error-box" role="alert">{error}</div>}{loading&&!summary&&<p className="muted">Chargement des données financières…</p>}
  {summary&&tab==='overview'&&<><FinancePeriodFilter value={days} onChange={setDays}/><FinanceDashboard data={summary}/><RevenueOverview data={summary}/></>}
  {tab==='commissions'&&<><CommissionManagement data={commissions}/><CommissionForm onSaved={()=>void load()}/></>}
  {tab==='balances'&&<><MerchantBalances data={balances} onSelect={setBalance}/><MerchantBalanceDetails item={balance} onClose={()=>setBalance(null)}/></>}
  {tab==='expenses'&&<ExpensesModule/>}
  {tab==='ledger'&&<><FinancialLedger data={ledger} onSelect={setEntry}/><LedgerEntryDetails item={entry} onClose={()=>setEntry(null)}/><LedgerAdjustmentDialog/></>}
  {tab==='reports'&&<FinancialReports/>}
  {tab==='closing'&&<PeriodClosing/>}
  {tab==='reconciliation'&&<ReconciliationModule/>}
  {tab==='cod-cash'&&<CodCashReconciliation/>}
  {tab==='payouts'&&<PayoutsManagement/>}
  {tab==='audit'&&<FinanceAuditHistory payouts={payouts?.items??[]}/>}
  <p className="finance-note">Consultation uniquement. Les remboursements sont gérés dans Transactions ; aucun ajustement de journal, paiement ou reversement n’est déclenché ici. Les dépenses disposent désormais d’un registre et d’un circuit d’approbation. La clôture comptable applique désormais une double validation et un verrouillage des écritures.</p>
 </section>;
}
