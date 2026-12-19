import { useCallback, useEffect, useState } from 'react';
import { claimsApi } from '../../services/claims.api';
import { getUsers } from '../../services/users.api';
import type { User } from '../../types/users.types';
import type { Claim, ClaimCategory, ClaimPriority, ClaimStatus } from '../../types/claims.types';
import ClaimStatusBadge from './ClaimStatusBadge';
import ClaimDetails from './ClaimDetails';
import ClaimResolutionDialog from './ClaimResolutionDialog';
import '../../styles/claims.css';

const priorityLabels: Record<ClaimPriority, string> = { LOW: 'Faible', NORMAL: 'Normale', HIGH: 'Élevée', URGENT: 'Urgente' };
const categoryLabels: Record<ClaimCategory, string> = { ORDER: 'Commande', PAYMENT: 'Paiement', DELIVERY: 'Livraison', PRODUCT: 'Produit', OTHER: 'Autre' };

export default function ClaimsCenter({ compact = false, customerId, canManage = false, canAssign = false, search = '' }: { compact?: boolean; customerId?: string; canManage?: boolean; canAssign?: boolean; search?: string }) {
  const [claims, setClaims] = useState<Claim[]>([]);
  const [selected, setSelected] = useState<Claim | null>(null);
  const [admins, setAdmins] = useState<User[]>([]);
  const [loadingAdmins, setLoadingAdmins] = useState(false);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState<ClaimStatus | ''>('');
  const [priority, setPriority] = useState<ClaimPriority | ''>('');
  const [category, setCategory] = useState<ClaimCategory | ''>('');
  const [assigneeFilter, setAssigneeFilter] = useState('');
  const [resolving, setResolving] = useState<Claim | null>(null);
  const [message, setMessage] = useState('');
  const [internal, setInternal] = useState(false);
  const [sending, setSending] = useState(false);
  const [assigning, setAssigning] = useState(false);

  const openClaim = async (claim: Claim) => {
    setSelected(claim);
    setDetailLoading(true);
    setError('');
    try { setSelected(await claimsApi.get(claim.id)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Détails indisponibles.'); }
    finally { setDetailLoading(false); }
  };

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const result = await claimsApi.list({ page: 1, limit: 50, customerId, status: status || undefined, priority: priority || undefined, category: category || undefined, assignedToId: assigneeFilter || undefined, q: search });
      setClaims(result.items);
      setSelected(null);
    } catch (reason) {
      setClaims([]); setSelected(null); setError(reason instanceof Error ? reason.message : 'Chargement des réclamations impossible.');
    } finally { setLoading(false); }
  }, [customerId, status, priority, category, assigneeFilter, search]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!canAssign) { setAdmins([]); return; }
    let active = true;
    setLoadingAdmins(true);
    getUsers({ page: 1, limit: 100, role: 'ADMIN', status: 'ACTIVE' })
      .then((result) => { if (active) setAdmins(result.items); })
      .catch(() => { if (active) setAdmins([]); })
      .finally(() => { if (active) setLoadingAdmins(false); });
    return () => { active = false; };
  }, [canAssign]);

  const assignClaim = async (assignedToId: string) => {
    if (!selected || !canAssign) return;
    setAssigning(true); setError('');
    try {
      const updated = await claimsApi.assign(selected.id, assignedToId || null);
      setSelected(updated);
      setClaims((current) => current.map((item) => item.id === updated.id ? { ...item, assignedTo: updated.assignedTo, assignedToId: updated.assignedToId } : item));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Affectation impossible.');
    } finally { setAssigning(false); }
  };

  const sendMessage = async () => {
    if (!selected || !message.trim() || !canManage) return;
    setSending(true); setError('');
    try {
      const updated = await claimsApi.addMessage(selected.id, message.trim(), internal);
      setSelected(updated); setMessage(''); setInternal(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Envoi du message impossible.');
    } finally { setSending(false); }
  };

  return <section className={compact ? 'claims-center claims-center-compact' : 'panel content-panel claims-center'}>
    {!compact && <div className="panel-header"><div><p className="small-label">Support client</p><h3>Centre des réclamations</h3></div><button className="ghost-btn" type="button" onClick={() => void load()} disabled={loading}>Actualiser</button></div>}
    <div className="claims-toolbar">
      <label>Statut <select value={status} onChange={(event) => setStatus(event.target.value as ClaimStatus | '')}><option value="">Tous les statuts</option><option value="OPEN">Ouvertes</option><option value="IN_PROGRESS">En cours</option><option value="WAITING_CUSTOMER">En attente client</option><option value="RESOLVED">Résolues</option><option value="REJECTED">Rejetées</option><option value="CLOSED">Clôturées</option></select></label>
      <label>Priorité <select value={priority} onChange={(event) => setPriority(event.target.value as ClaimPriority | '')}><option value="">Toutes</option><option value="URGENT">Urgente</option><option value="HIGH">Élevée</option><option value="NORMAL">Normale</option><option value="LOW">Faible</option></select></label>
      <label>Catégorie <select value={category} onChange={(event) => setCategory(event.target.value as ClaimCategory | '')}><option value="">Toutes</option><option value="ORDER">Commande</option><option value="PAYMENT">Paiement</option><option value="DELIVERY">Livraison</option><option value="PRODUCT">Produit</option><option value="OTHER">Autre</option></select></label>
      {canAssign && <label>Responsable <select value={assigneeFilter} onChange={(event) => setAssigneeFilter(event.target.value)} disabled={loadingAdmins}><option value="">Tous les responsables</option><option value="UNASSIGNED">Non attribuées</option>{admins.map((admin) => <option key={admin.id} value={admin.id}>{admin.name}</option>)}</select></label>}
      <span>{claims.length} réclamation(s)</span>
    </div>
    {error && <div className="error-box" role="alert">{error}</div>}
    {loading ? <div className="empty-state">Chargement des réclamations…</div> : claims.length === 0 ? <div className="empty-state">Aucune réclamation ne correspond à ces filtres.</div> :
      <div className="claims-layout"><div className="claims-list">{claims.map((claim) => <button type="button" key={claim.id} className={selected?.id === claim.id ? 'claim-list-item selected' : 'claim-list-item'} onClick={() => void openClaim(claim)}>
        <strong>{claim.subject}</strong><span>{claim.customer?.name ?? claim.customerId}</span>
        <span className="claims-assignee">{claim.assignedTo?.name ?? 'Non attribuée'}</span>
        <span className={`claim-priority priority-${claim.priority.toLowerCase()}`}>{priorityLabels[claim.priority]} · {categoryLabels[claim.category]}</span>
        <ClaimStatusBadge status={claim.status}/><small>{new Date(claim.createdAt).toLocaleString('fr-FR')}</small>
      </button>)}</div>
      {selected && <div className="claim-detail-pane">{detailLoading ? <div className="empty-state">Chargement du dossier…</div> : <>
        <ClaimDetails claim={selected}/>
        {canAssign && <div className="claim-assignment"><label htmlFor="claim-assignee">Responsable du dossier</label><select id="claim-assignee" value={selected.assignedToId ?? ''} disabled={assigning || loadingAdmins} onChange={(event) => void assignClaim(event.target.value)}><option value="">Non attribuée</option>{admins.map((admin) => <option key={admin.id} value={admin.id}>{admin.name}{admin.id === selected.assignedToId ? ' (actuel)' : ''}</option>)}</select>{loadingAdmins && <small>Chargement des administrateurs…</small>}</div>}
        {selected.status !== 'CLOSED' && selected.status !== 'RESOLVED' && selected.status !== 'REJECTED' && canManage && <button className="primary-btn" type="button" onClick={() => setResolving(selected)}>Traiter la réclamation</button>}
        <section className="claim-conversation"><div className="claims-section-heading"><h4>Échanges</h4><span>{selected.messages?.length ?? 0} message(s)</span></div>
          {selected.messages?.length ? selected.messages.map((item) => <article className={item.isInternal ? 'claim-message internal' : 'claim-message'} key={item.id}><div><strong>{item.sender.name}</strong><span>{item.isInternal ? 'Note interne' : 'Message client'}</span></div><p>{item.body}</p><small>{new Date(item.createdAt).toLocaleString('fr-FR')}</small></article>) : <p className="claims-muted">Aucun échange pour le moment.</p>}
          {canManage && <div className="claim-message-form"><label htmlFor="claim-message">Ajouter un message ou une note</label><textarea id="claim-message" value={message} onChange={(event) => setMessage(event.target.value)} rows={3} maxLength={4000} placeholder="Écrire une réponse au client…"/><label className="claim-internal-toggle"><input type="checkbox" checked={internal} onChange={(event) => setInternal(event.target.checked)}/> Note interne (non visible par le client)</label><button className="primary-btn" type="button" onClick={() => void sendMessage()} disabled={sending || !message.trim()}>{sending ? 'Envoi…' : 'Envoyer'}</button></div>}
        </section>
        <section className="claim-history"><div className="claims-section-heading"><h4>Historique des actions</h4></div>{selected.audits?.length ? selected.audits.map((audit) => <p key={audit.id}><strong>{audit.actor.name}</strong> · {audit.action} · {new Date(audit.createdAt).toLocaleString('fr-FR')}{audit.note ? ' — ' + audit.note : ''}</p>) : <p className="claims-muted">Aucun événement d’historique.</p>}</section>
      </>}</div>}</div>}
    {resolving && <ClaimResolutionDialog claim={resolving} onClose={() => setResolving(null)} onResolved={async () => { setResolving(null); await load(); }}/> }
  </section>;
}
