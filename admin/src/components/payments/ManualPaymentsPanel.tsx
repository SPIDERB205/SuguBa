import { useCallback, useEffect, useState } from 'react';
import { API_BASE, apiRequest } from '../../services/api';

type ManualStatus = 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED';
type ManualProvider = 'ORANGE_MONEY' | 'MOOV_MONEY' | 'WAVE';
type ManualPayment = {
  id: string;
  provider: ManualProvider;
  amount: number | string;
  currency: string;
  payerPhone: string;
  transactionReference: string;
  status: ManualStatus;
  submittedAt: string;
  reviewedAt: string | null;
  rejectionReason: string | null;
  orderId: string | null;
  orderGroupId: string | null;
  customer: { id: string; name: string; phone: string | null };
};
type ManualPaymentDetail = ManualPayment & {
  reviewer?: { id: string; name: string } | null;
  order?: { id: string; status: string; totalAmount: number | string; shop: { id: string; name: string } } | null;
  orderGroup?: {
    id: string; status: string; totalAmount: number | string;
    orders: Array<{ id: string; status: string; totalAmount: number | string; shop: { id: string; name: string } }>;
  } | null;
};
type ManualPage = { items: ManualPayment[]; pagination: { page: number; limit: number; total: number; totalPages: number } };

const money = (value: number | string) => new Intl.NumberFormat('fr-FR', {
  style: 'currency', currency: 'XOF', maximumFractionDigits: 0,
}).format(Number(value));
const providers: Record<ManualProvider, string> = {
  ORANGE_MONEY: 'Orange Money', MOOV_MONEY: 'Moov Money', WAVE: 'Wave',
};
const statuses: Record<ManualStatus, string> = {
  PENDING_REVIEW: 'À vérifier', APPROVED: 'Approuvé', REJECTED: 'Rejeté',
};

export default function ManualPaymentsPanel() {
  const [status, setStatus] = useState('PENDING_REVIEW');
  const [provider, setProvider] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<ManualPage | null>(null);
  const [selected, setSelected] = useState<ManualPaymentDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ page: String(page), limit: '20' });
    if (status) params.set('status', status);
    if (provider) params.set('provider', provider);
    try {
      setResult(await apiRequest<ManualPage>(`/payments/manual/admin/queue?${params.toString()}`));
    } catch (reason) {
      setResult(null);
      setError(reason instanceof Error ? reason.message : 'Chargement des déclarations impossible.');
    } finally {
      setLoading(false);
    }
  }, [page, status, provider]);

  useEffect(() => { void load(); }, [load]);

  const openDetail = async (item: ManualPayment) => {
    setDetailLoading(true);
    setError('');
    try {
      setSelected(await apiRequest<ManualPaymentDetail>(`/payments/manual/admin/${item.id}`));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Détail indisponible.');
    } finally {
      setDetailLoading(false);
    }
  };

  const openProof = async (item: ManualPayment) => {
    try {
      const token = localStorage.getItem('suguba-admin-token');
      if (!token) throw new Error('Session expirée. Reconnectez-vous.');
      const response = await fetch(`${API_BASE}/payments/manual/${item.id}/proof`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error('Impossible de récupérer la preuve de paiement.');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `preuve-paiement-${item.id.slice(0, 8)}`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Téléchargement impossible.');
    }
  };

  const review = async (decision: 'approve' | 'reject') => {
    if (!selected) return;
    let reason: string | undefined;
    if (decision === 'reject') {
      reason = window.prompt('Motif du rejet (5 à 500 caractères)')?.trim();
      if (!reason) return;
      if (reason.length < 5 || reason.length > 500) {
        setError('Le motif doit contenir entre 5 et 500 caractères.');
        return;
      }
    } else if (!window.confirm('Confirmer la validation de ce paiement ? Cette action confirme également les commandes associées.')) {
      return;
    }

    setActionLoading(true);
    setError('');
    setNotice('');
    try {
      await apiRequest(
        `/payments/manual/admin/${selected.id}/${decision}`,
        decision === 'approve'
          ? { method: 'POST' }
          : { method: 'POST', body: JSON.stringify({ reason }), headers: { 'Content-Type': 'application/json' } },
      );
      setNotice(decision === 'approve' ? 'Paiement approuvé et commandes confirmées.' : 'Déclaration rejetée.');
      setSelected(null);
      await load();
    } catch (errorReason) {
      setError(errorReason instanceof Error ? errorReason.message : 'La décision n’a pas pu être enregistrée.');
    } finally {
      setActionLoading(false);
    }
  };

  const pagination = result?.pagination;
  return <section className="panel manual-payments-panel">
    <div className="panel-header">
      <div><p className="small-label">Paiement hors API opérateur</p><h3>Déclarations manuelles</h3>
        <p className="muted">Contrôle des références et des justificatifs transmis par les clients.</p>
      </div>
      <button type="button" className="ghost-btn" disabled={loading} onClick={() => void load()}>Actualiser</button>
    </div>
    <div className="manual-payment-filters">
      <label>État de vérification
        <select value={status} onChange={(event) => { setPage(1); setStatus(event.target.value); }}>
          <option value="">Tous les états</option>
          <option value="PENDING_REVIEW">À vérifier</option>
          <option value="APPROVED">Approuvés</option>
          <option value="REJECTED">Rejetés</option>
        </select>
      </label>
      <label>Opérateur
        <select value={provider} onChange={(event) => { setPage(1); setProvider(event.target.value); }}>
          <option value="">Tous les opérateurs</option>
          <option value="ORANGE_MONEY">Orange Money</option>
          <option value="MOOV_MONEY">Moov Money</option>
          <option value="WAVE">Wave</option>
        </select>
      </label>
    </div>
    {error && <div className="error-box" role="alert">{error}</div>}
    {notice && <div className="success-box" role="status">{notice}</div>}
    <div className="manual-payments-layout">
      <div className="manual-payments-list">
        {loading ? <div className="payments-table-state">Chargement des déclarations…</div>
          : !result?.items.length ? <div className="payments-table-state">Aucune déclaration pour ces filtres.</div>
          : <div className="table-wrap"><table className="data-table">
            <thead><tr><th>Client</th><th>Opérateur / référence</th><th>Montant</th><th>État</th><th>Soumis le</th><th /></tr></thead>
            <tbody>{result.items.map((item) => <tr key={item.id}>
              <td><strong>{item.customer?.name ?? 'Client'}</strong><small className="cell-subtitle">{item.payerPhone}</small></td>
              <td><strong>{providers[item.provider]}</strong><small className="cell-subtitle">{item.transactionReference}</small></td>
              <td className="payment-amount">{money(item.amount)}</td>
              <td><span className={`manual-status ${item.status.toLowerCase()}`}>{statuses[item.status]}</span></td>
              <td><time dateTime={item.submittedAt}>{new Date(item.submittedAt).toLocaleString('fr-FR')}</time></td>
              <td><button type="button" className="table-action" onClick={() => void openDetail(item)}>Examiner</button></td>
            </tr>)}</tbody>
          </table></div>}
        <div className="pagination-row">
          <button type="button" className="ghost-btn" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>Précédent</button>
          <span>{pagination ? `Page ${pagination.page} / ${Math.max(1, pagination.totalPages)} · ${pagination.total} déclaration(s)` : '—'}</span>
          <button type="button" className="ghost-btn" disabled={!pagination || page >= pagination.totalPages || loading} onClick={() => setPage((value) => value + 1)}>Suivant</button>
        </div>
      </div>
      <aside className="manual-payment-review">
        <div className="panel-header"><div><p className="small-label">Contrôle</p><h4>Détail de la déclaration</h4></div></div>
        {detailLoading ? <p className="muted">Chargement du détail…</p>
          : !selected ? <p className="muted">Sélectionnez une déclaration pour contrôler la preuve, le montant et la commande.</p>
          : <>
            <div className="manual-review-amount"><span>Montant déclaré</span><strong>{money(selected.amount)}</strong></div>
            <dl className="detail-grid">
              <div><dt>Client</dt><dd>{selected.customer?.name ?? '—'}</dd></div>
              <div><dt>Téléphone payeur</dt><dd>{selected.payerPhone}</dd></div>
              <div><dt>Opérateur</dt><dd>{providers[selected.provider]}</dd></div>
              <div><dt>Référence</dt><dd>{selected.transactionReference}</dd></div>
              <div><dt>Commande</dt><dd>{selected.order?.id ?? selected.orderGroup?.id ?? '—'}</dd></div>
              <div><dt>Montant attendu</dt><dd>{money(selected.order?.totalAmount ?? selected.orderGroup?.totalAmount ?? selected.amount)}</dd></div>
              <div><dt>Soumis le</dt><dd>{new Date(selected.submittedAt).toLocaleString('fr-FR')}</dd></div>
              <div><dt>Statut</dt><dd>{statuses[selected.status]}</dd></div>
            </dl>
            {selected.orderGroup?.orders?.length ? <section className="payment-detail-section">
              <h4>Répartition par boutique</h4>
              {selected.orderGroup.orders.map((order) => <div className="info-row" key={order.id}>
                <strong>{order.shop.name}</strong><span>{money(order.totalAmount)}</span>
              </div>)}
            </section> : selected.order?.shop ? <p className="muted">Boutique : {selected.order.shop.name}</p> : null}
            {selected.rejectionReason && <div className="warning-box">Motif du rejet : {selected.rejectionReason}</div>}
            <button type="button" className="ghost-btn" onClick={() => void openProof(selected)}>Télécharger la preuve</button>
            {selected.status === 'PENDING_REVIEW' && <div className="manual-review-actions">
              <button type="button" className="primary-btn" disabled={actionLoading} onClick={() => void review('approve')}>{actionLoading ? 'Traitement…' : 'Approuver le paiement'}</button>
              <button type="button" className="danger-btn" disabled={actionLoading} onClick={() => void review('reject')}>Rejeter la déclaration</button>
            </div>}
          </>}
      </aside>
    </div>
    <p className="warning-box">La validation est une opération comptable : vérifiez le crédit réel sur le compte marchand Orange Money, Moov Money ou Wave avant d’approuver. La preuve téléversée seule ne confirme pas la réception des fonds.</p>
  </section>;
}
