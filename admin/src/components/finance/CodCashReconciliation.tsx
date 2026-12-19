import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../../services/api';

type Status = 'PENDING'|'DECLARED'|'VERIFIED'|'PARTIAL'|'DISPUTED'|'REMITTED'|'CANCELLED';
type Row = {
  id:string; orderId:string; status:Status; createdAt:string; currency:string;
  shopName:string|null; driverName:string; expectedAmount:number; declaredAmount:number;
  adjustmentAmount:number; adjustedAmount:number; remittedAmount:number; outstandingAmount:number;
  ledgerEntryCount:number; findings:string[]; isConsistent:boolean;
};
type Report = {
  items:Row[];
  summary:{total:number;analyzed:number;consistent:number;withDiscrepancy:number;expectedAmount:number;declaredAmount:number;adjustedAmount:number;remittedAmount:number};
  pagination:{page:number;limit:number;total:number;totalPages:number};
};
const statuses:Status[]=['PENDING','DECLARED','VERIFIED','PARTIAL','DISPUTED','REMITTED','CANCELLED'];
const labels:Record<Status,string>={PENDING:'En attente',DECLARED:'Déclarée',VERIFIED:'Vérifiée',PARTIAL:'Partielle',DISPUTED:'En litige',REMITTED:'Remise reçue',CANCELLED:'Annulée'};
const money=new Intl.NumberFormat('fr-FR',{style:'currency',currency:'XOF',maximumFractionDigits:0});
const date=(value:string)=>new Date(value).toLocaleDateString('fr-FR');
export default function CodCashReconciliation(){
 const [status,setStatus]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState(''),[page,setPage]=useState(1);
 const [report,setReport]=useState<Report|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState('');
 const load=useCallback(async()=>{
  setLoading(true);setError('');
  const params=new URLSearchParams({page:String(page),limit:'50'});
  if(status)params.set('status',status);if(from)params.set('from',new Date(from+'T00:00:00').toISOString());if(to)params.set('to',new Date(to+'T23:59:59.999').toISOString());
  try{setReport(await apiRequest<Report>(`/delivery/orders/cash-collections/reconciliation?${params.toString()}`));}
  catch(e){setError(e instanceof Error?e.message:'Rapport de rapprochement indisponible.');}
  finally{setLoading(false);}
 },[status,from,to,page]);
 useEffect(()=>{void load();},[load]);
 useEffect(()=>{setPage(1);},[status,from,to]);
 const summary=report?.summary;
 return <div className="cod-reconciliation">
  <div className="panel-heading"><div><span className="eyebrow">Contrôle interne · Espèces COD</span><h3>Rapprochement des encaissements</h3><p className="muted">Comparaison des déclarations, régularisations, remises et écritures du grand livre. Rapport en lecture seule.</p></div><button type="button" className="secondary-btn" onClick={()=>void load()} disabled={loading}>{loading?'Analyse…':'Actualiser'}</button></div>
  <div className="cash-collection-filters">
   <label>Statut<select value={status} onChange={e=>setStatus(e.target.value)}><option value="">Tous les statuts</option>{statuses.map(s=><option key={s} value={s}>{labels[s]}</option>)}</select></label>
   <label>Du<input type="date" value={from} max={to||undefined} onChange={e=>setFrom(e.target.value)}/></label>
   <label>Au<input type="date" value={to} min={from||undefined} onChange={e=>setTo(e.target.value)}/></label>
  </div>
  {error&&<div className="error-box" role="alert">{error}</div>}
  {summary&&<div className="metric-grid cod-reconciliation-metrics">
   <div className="metric-card"><span>Collectes trouvées</span><strong>{summary.total}</strong></div>
   <div className="metric-card"><span>Sans anomalie · page analysée</span><strong>{summary.consistent}</strong></div>
   <div className="metric-card"><span>À examiner · page analysée</span><strong>{summary.withDiscrepancy}</strong></div>
   <div className="metric-card"><span>Montant attendu · page</span><strong>{money.format(summary.expectedAmount)}</strong></div>
   <div className="metric-card"><span>Montant déclaré · page</span><strong>{money.format(summary.declaredAmount)}</strong></div>
   <div className="metric-card"><span>Montant régularisé · page</span><strong>{money.format(summary.adjustedAmount)}</strong></div>
   <div className="metric-card"><span>Montant remis · page</span><strong>{money.format(summary.remittedAmount)}</strong></div>
  </div>}
  <div className="table-wrapper"><table className="data-table"><thead><tr><th>Commande / boutique</th><th>Livreur</th><th>Attendu</th><th>Déclaré initial</th><th>Régularisation</th><th>Ajusté</th><th>Remis</th><th>Écritures</th><th>Contrôle</th></tr></thead><tbody>
   {loading&&!report?<tr><td colSpan={9}>Analyse en cours…</td></tr>:report?.items.length?report.items.map(row=><tr key={row.id}>
    <td><strong>{row.orderId.slice(0,8)}</strong><small>{row.shopName??'Boutique'} · {date(row.createdAt)}</small></td>
    <td>{row.driverName}</td><td>{money.format(row.expectedAmount)}</td><td>{money.format(row.declaredAmount)}</td><td>{money.format(row.adjustmentAmount)}</td><td>{money.format(row.adjustedAmount)}</td><td>{money.format(row.remittedAmount)}</td><td>{row.ledgerEntryCount}</td>
    <td><span className={row.isConsistent?'cash-status status-remitted':'cash-status status-disputed'}>{row.isConsistent?'Conforme':`${row.findings.length} anomalie(s)`}</span>{row.findings.length>0&&<ul className="cod-reconciliation-findings">{row.findings.map((finding,i)=><li key={i}>{finding}</li>)}</ul>}</td>
   </tr>):<tr><td colSpan={9}>Aucune collecte sur cette période.</td></tr>}
  </tbody></table></div>
  <div className="pagination-row"><button className="ghost-btn" disabled={!report||page<=1||loading} onClick={()=>setPage(p=>p-1)}>Précédent</button><span>Page {report?.pagination.page??page} / {report?.pagination.totalPages??1}</span><button className="ghost-btn" disabled={!report||page>=(report.pagination.totalPages||1)||loading} onClick={()=>setPage(p=>p+1)}>Suivant</button></div>
  <p className="finance-note">Les anomalies sont signalées pour investigation. Ce rapport ne crée, ne corrige et ne supprime aucune écriture comptable. Une régularisation doit suivre le circuit de validation financière existant.</p>
 </div>;
}
