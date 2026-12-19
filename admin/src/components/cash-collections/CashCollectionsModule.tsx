import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../../services/api';

type CashStatus = 'PENDING' | 'DECLARED' | 'VERIFIED' | 'PARTIAL' | 'DISPUTED' | 'REMITTED' | 'CANCELLED';
type Collection = {
  id: string; orderId: string; driverId: string; expectedAmount: string | number;
  collectedAmount: string | number | null; remittedAmount: string | number | null;
  currency: string; status: CashStatus; declaredAt?: string | null; verifiedAt?: string | null;
  remittedAt?: string | null; disputedAt?: string | null; createdAt: string;
  order: { id: string; status: string; paymentMethod: string; totalAmount: string | number; createdAt: string; shop?: { id: string; name: string } };
  driver: { id: string; name: string; phone?: string | null };
  verifier?: { id: string; name: string } | null;
  receiver?: { id: string; name: string } | null;
};
type CollectionDetail = Collection & {
  discrepancyReason?: string | null; driverNote?: string | null;
  order: Collection['order'] & { subtotalProducts: string | number; discountAmount: string | number; deliveryFee: string | number; paidAt?: string | null; deliveredAt?: string | null; audits: Array<{id:string;action:string;reason:string|null;details?:{reviewAction?:string}|null;createdAt:string;actor:{id:string;name:string}}> };
  disputer?: { id: string; name: string } | null;
  adjustments: Array<{ id: string; amount: string | number; reason: string; reference?: string | null; createdAt: string; recordedBy: { name: string } }>;
  ledgerEntries: Array<{ id: string; journalId: string; type: string; account: string; direction: string; amount: string | number; currency: string; createdAt: string }>;
};
type Page = { items: Collection[]; pagination: { page: number; limit: number; total: number; totalPages: number } };
const statuses: CashStatus[] = ['PENDING','DECLARED','VERIFIED','PARTIAL','DISPUTED','REMITTED','CANCELLED'];
const labels: Record<CashStatus,string> = { PENDING:'En attente', DECLARED:'Déclarée', VERIFIED:'Vérifiée', PARTIAL:'Partielle', DISPUTED:'En litige', REMITTED:'Remise reçue', CANCELLED:'Annulée' };
const money = new Intl.NumberFormat('fr-FR',{style:'currency',currency:'XOF',maximumFractionDigits:0});
const amount = (value: string | number | null | undefined) => value == null ? '—' : money.format(Number(value));
const date = (value?: string | null) => value ? new Date(value).toLocaleString('fr-FR') : '—';

export default function CashCollectionsModule() {
  const [status,setStatus] = useState('');
  const [driverId,setDriverId] = useState('');
  const [search,setSearch] = useState('');
  const [page,setPage] = useState(1);
  const [data,setData] = useState<Page|null>(null);
  const [selected,setSelected] = useState<CollectionDetail|null>(null);
  const [loading,setLoading] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [reason,setReason] = useState('');
  const [adjustment,setAdjustment] = useState({amount:'',reason:'',reference:''});
  const [remittance,setRemittance] = useState({amount:'',reference:''});
  const [reviewAction,setReviewAction] = useState<'ACKNOWLEDGED'|'INVESTIGATION_OPENED'|'RESOLVED'>('INVESTIGATION_OPENED');
  const [reviewNote,setReviewNote] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const params = new URLSearchParams({page:String(page),limit:'20'});
    if(status) params.set('status',status);
    if(driverId.trim()) params.set('driverId',driverId.trim());
    if(search.trim()) params.set('search',search.trim());
    try { setData(await apiRequest<Page>(`/delivery/orders/cash-collections?${params.toString()}`)); }
    catch(e) { setError(e instanceof Error ? e.message : 'Chargement des collectes impossible.'); }
    finally { setLoading(false); }
  },[status,driverId,search,page]);

  useEffect(()=>{void load();},[load]);
  useEffect(()=>{setPage(1);},[status,driverId,search]);

  const open = async (item: Collection) => {
    setError('');
    try {
      const detail = await apiRequest<CollectionDetail>(`/delivery/orders/cash-collections/${item.id}`);
      setSelected(detail);
      setReason('');
      setAdjustment({amount:'',reason:'',reference:''});
      setRemittance({amount:String(Number(detail.expectedAmount)),reference:''});
    } catch(e) { setError(e instanceof Error ? e.message : 'Détail indisponible.'); }
  };

  const act = async (path:string, body?:Record<string,unknown>, success='Opération enregistrée.') => {
    if(!selected) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await apiRequest(`/delivery/orders/cash-collections/${selected.id}/${path}`,{
        method:'POST', ...(body ? {body:JSON.stringify(body)} : {}),
      });
      const refreshed = await apiRequest<CollectionDetail>(`/delivery/orders/cash-collections/${selected.id}`);
      setSelected(refreshed); setNotice(success); await load();
    } catch(e) { setError(e instanceof Error ? e.message : 'Opération impossible.'); }
    finally { setBusy(false); }
  };

  const canVerify = selected?.status === 'DECLARED' && Number(selected.collectedAmount) === Number(selected.expectedAmount);
  const canAdjust = selected?.status === 'PARTIAL' || selected?.status === 'DISPUTED';
  const canDispute = selected?.status === 'PARTIAL' || selected?.status === 'DECLARED';
  const canRemit = selected?.status === 'VERIFIED';

  return <section className="panel content-panel cash-collections-module">
    <div className="panel-heading">
      <div><span className="eyebrow">Trésorerie · Paiement à la livraison</span><h2>Encaissements COD</h2><p className="muted">Suivi des espèces déclarées par les livreurs, vérifiées puis remises à SuguBa.</p></div>
      <button type="button" className="secondary-btn" onClick={()=>void load()} disabled={loading}>{loading?'Actualisation…':'Actualiser'}</button>
    </div>
    <div className="cash-collection-filters">
      <label>Statut<select value={status} onChange={e=>setStatus(e.target.value)}><option value="">Tous les statuts</option>{statuses.map(s=><option key={s} value={s}>{labels[s]}</option>)}</select></label>
      <label>Filtrer par livreur<input aria-label="Identifiant UUID du livreur" placeholder="UUID du livreur" value={driverId} onChange={e=>setDriverId(e.target.value)} /></label>
      <label>Recherche<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Commande, collecte, boutique, livreur…" /></label>
    </div>
    {error&&<div className="error-box" role="alert">{error}</div>}
    {notice&&<div className="success-box" role="status">{notice}</div>}
    <div className="table-wrapper"><table className="data-table"><thead><tr><th>Commande / Boutique</th><th>Livreur</th><th>Attendu</th><th>Déclaré</th><th>Remis</th><th>Statut</th><th>Créée le</th><th></th></tr></thead>
      <tbody>{loading&&!data?<tr><td colSpan={8}>Chargement…</td></tr>:data?.items.length?data.items.map(item=><tr key={item.id}>
        <td><strong>{item.orderId.slice(0,8)}</strong><small>{item.order?.shop?.name??'Boutique'}</small></td>
        <td>{item.driver?.name??item.driverId}<small>{item.driver?.phone??''}</small></td>
        <td>{amount(item.expectedAmount)}</td><td>{amount(item.collectedAmount)}</td><td>{amount(item.remittedAmount)}</td>
        <td><span className={`cash-status status-${item.status.toLowerCase()}`}>{labels[item.status]}</span></td><td>{date(item.createdAt)}</td>
        <td><button type="button" className="table-action" onClick={()=>void open(item)}>Détails</button></td>
      </tr>):<tr><td colSpan={8}>Aucune collecte trouvée.</td></tr>}</tbody></table></div>
    <div className="pagination-row"><button className="ghost-btn" disabled={!data||page<=1||loading} onClick={()=>setPage(p=>p-1)}>Précédent</button><span>Page {data?.pagination.page??page} / {data?.pagination.totalPages??1} · {data?.pagination.total??0} collecte(s)</span><button className="ghost-btn" disabled={!data||page>=(data.pagination.totalPages||1)||loading} onClick={()=>setPage(p=>p+1)}>Suivant</button></div>

    {selected&&<div className="cash-collection-detail">
      <div className="cash-detail-heading"><div><span className="eyebrow">Dossier de collecte</span><h3>Commande {selected.orderId.slice(0,8)}</h3><p className="muted">{selected.order?.shop?.name??'Boutique'} · {selected.driver?.name??selected.driverId}</p></div><button type="button" className="ghost-btn" onClick={()=>setSelected(null)}>Fermer</button></div>
      <div className="cash-detail-metrics">
        <div><span>Montant attendu</span><strong>{amount(selected.expectedAmount)}</strong></div>
        <div><span>Déclaré par le livreur</span><strong>{amount(selected.collectedAmount)}</strong></div>
        <div><span>Remis à SuguBa</span><strong>{amount(selected.remittedAmount)}</strong></div>
        <div><span>Écart restant</span><strong>{amount(Math.max(0,Number(selected.expectedAmount)-Number(selected.collectedAmount??0)))}</strong></div>
      </div>
      <dl className="detail-grid"><dt>Statut de commande</dt><dd>{selected.order.status}</dd><dt>Statut collecte</dt><dd>{labels[selected.status]}</dd><dt>Déclarée le</dt><dd>{date(selected.declaredAt)}</dd><dt>Vérifiée le</dt><dd>{date(selected.verifiedAt)} {selected.verifier?.name??''}</dd><dt>Remise reçue le</dt><dd>{date(selected.remittedAt)} {selected.receiver?.name??''}</dd><dt>Motif / écart</dt><dd>{selected.discrepancyReason??'—'}</dd><dt>Note livreur</dt><dd>{selected.driverNote??'—'}</dd></dl>

      <div className="cash-action-grid">
        {canVerify&&<div className="cash-action-card"><h4>Vérifier la déclaration</h4><p>Confirmer que le montant déclaré correspond à la somme attendue. Cette étape prépare la remise, elle ne marque pas encore la commande comme payée.</p><button className="primary-btn" type="button" disabled={busy} onClick={()=>void act('verify',undefined,'Déclaration vérifiée.')}>Vérifier</button></div>}
        {canDispute&&<div className="cash-action-card"><h4>Mettre en litige</h4><label>Motif<textarea value={reason} onChange={e=>setReason(e.target.value)} minLength={5} maxLength={500} /></label><button className="secondary-btn" type="button" disabled={busy||reason.trim().length<5} onClick={()=>void act('dispute',{reason:reason.trim()},'Collecte mise en litige.')}>Signaler un litige</button></div>}
        {canAdjust&&<div className="cash-action-card"><h4>Régulariser un écart</h4><label>Montant complémentaire (FCFA)<input type="number" min="1" step="1" value={adjustment.amount} onChange={e=>setAdjustment({...adjustment,amount:e.target.value})}/></label><label>Motif obligatoire<textarea value={adjustment.reason} onChange={e=>setAdjustment({...adjustment,reason:e.target.value})}/></label><label>Référence (facultative)<input value={adjustment.reference} onChange={e=>setAdjustment({...adjustment,reference:e.target.value})}/></label><button className="secondary-btn" type="button" disabled={busy||!Number.isSafeInteger(Number(adjustment.amount))||Number(adjustment.amount)<=0||adjustment.reason.trim().length<5} onClick={()=>void act('adjustments',{amount:Number(adjustment.amount),reason:adjustment.reason.trim(),reference:adjustment.reference.trim()||undefined},'Régularisation enregistrée.')}>Enregistrer la régularisation</button></div>}
        {canRemit&&<div className="cash-action-card cash-remittance-card"><h4>Confirmer la remise des espèces</h4><p>À utiliser uniquement après réception physique et comptage des espèces par SuguBa. Le montant doit être exact.</p><label>Montant reçu (FCFA)<input type="number" min="1" step="1" value={remittance.amount} onChange={e=>setRemittance({...remittance,amount:e.target.value})}/></label><label>Référence du reçu (facultative)<input value={remittance.reference} onChange={e=>setRemittance({...remittance,reference:e.target.value})}/></label><button className="primary-btn" type="button" disabled={busy||Number(remittance.amount)!==Number(selected.expectedAmount)} onClick={()=>void act('remittance',{amount:Number(remittance.amount),reference:remittance.reference.trim()||undefined},'Remise enregistrée : les fonds ont été comptabilisés.')}>Confirmer la réception des espèces</button></div>}
      </div>
      <section className="cash-review-history">
        <h4>Suivi et historique d’audit</h4>
        <p className="muted">Les notes sont ajoutées à l’historique de la commande. Elles ne modifient jamais les écritures comptables et ne font pas disparaître une anomalie détectée.</p>
        <div className="cash-review-form">
          <label>Action de suivi<select value={reviewAction} onChange={e=>setReviewAction(e.target.value as typeof reviewAction)}>
            <option value="INVESTIGATION_OPENED">Ouvrir / poursuivre l’investigation</option>
            <option value="ACKNOWLEDGED">Anomalie prise en compte</option>
            <option value="RESOLVED" disabled={['PENDING','PARTIAL','DISPUTED'].includes(selected.status)}>Clôturer le suivi (après régularisation)</option>
          </select></label>
          <label>Note de suivi<textarea value={reviewNote} maxLength={500} onChange={e=>setReviewNote(e.target.value)} placeholder="Contexte, vérification effectuée, justificatif consulté…" /></label>
          <button type="button" className="secondary-btn" disabled={busy||reviewNote.trim().length<5||(reviewAction==='RESOLVED'&&['PENDING','PARTIAL','DISPUTED'].includes(selected.status))} onClick={()=>void act('review-notes',{action:reviewAction,note:reviewNote.trim()},'Note ajoutée à l’historique d’audit.').then(()=>setReviewNote(''))}>Ajouter à l’audit</button>
        </div>
        {selected.order.audits?.length?<div className="cash-review-events">{selected.order.audits.map(event=><article className="finance-audit" key={event.id}>
          <strong>{event.details?.reviewAction==='RESOLVED'?'Suivi clôturé':event.details?.reviewAction==='ACKNOWLEDGED'?'Anomalie prise en compte':'Investigation ouverte / poursuivie'}</strong>
          <span>{event.actor.name} · {date(event.createdAt)}</span><p>{event.reason??'—'}</p>
        </article>)}</div>:<p className="muted">Aucune note de suivi pour cette collecte.</p>}
      </section>
      <h4>Historique des régularisations</h4>{selected.adjustments.length?<div className="table-wrapper"><table className="data-table"><thead><tr><th>Date</th><th>Montant</th><th>Motif</th><th>Référence</th><th>Enregistré par</th></tr></thead><tbody>{selected.adjustments.map(a=><tr key={a.id}><td>{date(a.createdAt)}</td><td>{amount(a.amount)}</td><td>{a.reason}</td><td>{a.reference??'—'}</td><td>{a.recordedBy.name}</td></tr>)}</tbody></table></div>:<p className="muted">Aucune régularisation.</p>}
      <h4>Journal comptable associé</h4>{selected.ledgerEntries.length?<div className="table-wrapper"><table className="data-table"><thead><tr><th>Date</th><th>Journal</th><th>Compte</th><th>Sens</th><th>Montant</th></tr></thead><tbody>{selected.ledgerEntries.map(e=><tr key={e.id}><td>{date(e.createdAt)}</td><td>{e.journalId}</td><td>{e.account}</td><td>{e.direction}</td><td>{amount(e.amount)}</td></tr>)}</tbody></table></div>:<p className="muted">Aucune écriture comptable liée à ce stade.</p>}
    </div>}
  </section>;
}
