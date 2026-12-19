import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../../services/api';
import PaymentsDashboard from './PaymentsDashboard';
import PaymentFilters from './PaymentFilters';
import TransactionsTable from './TransactionsTable';
import TransactionDetails from './TransactionDetails';
import ManualPaymentsPanel from './ManualPaymentsPanel';
import PaymentProvidersPanel from './PaymentProvidersPanel';
import type { PaymentDashboardData, PaymentPage, PaymentTransaction, PaymentTransactionDetail } from './types/payments.types';

const initialFilters = { status: '', provider: '', from: '', to: '' };
type PaymentView = 'transactions' | 'manual' | 'providers';

export default function PaymentsModule({ search }: { search: string }) {
  const [filters, setFilters] = useState(initialFilters);
  const [page, setPage] = useState(1);
  const [dashboard, setDashboard] = useState<PaymentDashboardData | null>(null);
  const [days, setDays] = useState(30);
  const [items, setItems] = useState<PaymentTransaction[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [selected, setSelected] = useState<PaymentTransactionDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeView, setActiveView] = useState<PaymentView>('transactions');
  const [refunding, setRefunding] = useState(false);

  const loadDashboard = useCallback(async () => {
    try { setDashboard(await apiRequest<PaymentDashboardData>(`/admin/payments/dashboard?days=${days}`)); }
    catch { setDashboard(null); }
  }, [days]);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const params = new URLSearchParams({ page: String(page), limit: '20' });
    if (filters.status) params.set('status', filters.status);
    if (filters.provider) params.set('provider', filters.provider);
    if (filters.from) params.set('from', new Date(filters.from).toISOString());
    if (filters.to) params.set('to', new Date(`${filters.to}T23:59:59.999`).toISOString());
    if (search.trim()) params.set('search', search.trim());
    try {
      const result = await apiRequest<PaymentPage>(`/admin/payments?${params.toString()}`);
      setItems(result.items); setTotal(result.pagination.total); setPages(Math.max(1, result.pagination.totalPages));
    } catch (reason) {
      setItems([]); setTotal(0); setPages(1);
      setError(reason instanceof Error ? reason.message : 'Chargement des paiements impossible.');
    } finally { setLoading(false); }
  }, [page, filters, search]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void loadDashboard(); }, [loadDashboard]);
  useEffect(() => { setPage(1); }, [filters, search]);

  const open = async (item: PaymentTransaction) => {
    setDetailLoading(true);
    try { setSelected(await apiRequest<PaymentTransactionDetail>(`/admin/payments/${item.id}`)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Détail indisponible.'); }
    finally { setDetailLoading(false); }
  };

  const createRefund = async (input: { productAmount: number; deliveryAmount: number; reason: string; idempotencyKey: string }) => {
    if (!selected) return;
    setRefunding(true);
    try {
      await apiRequest(`/admin/orders/${selected.orderId}/refunds`, {
        method: 'POST',
        body: JSON.stringify(input),
      });
      const refreshed = await apiRequest<PaymentTransactionDetail>(`/admin/payments/${selected.id}`);
      setSelected(refreshed);
      await load();
      await loadDashboard();
    } finally {
      setRefunding(false);
    }
  };

  return <div className="payments-page">
    <PaymentsDashboard data={dashboard} days={days} onDaysChange={setDays} />
    <div className="payments-view-tabs" role="tablist" aria-label="Gestion des paiements">
      <button type="button" role="tab" aria-selected={activeView === 'transactions'} className={activeView === 'transactions' ? 'is-active' : ''} onClick={() => setActiveView('transactions')}>Transactions automatiques</button>
      <button type="button" role="tab" aria-selected={activeView === 'manual'} className={activeView === 'manual' ? 'is-active' : ''} onClick={() => setActiveView('manual')}>Déclarations manuelles</button>
      <button type="button" role="tab" aria-selected={activeView === 'providers'} className={activeView === 'providers' ? 'is-active' : ''} onClick={() => setActiveView('providers')}>Opérateurs</button>
    </div>
    {activeView === 'providers' ? <PaymentProvidersPanel />
      : activeView === 'manual' ? <ManualPaymentsPanel />
      : <div className="payments-layout">
        <section className="panel content-panel">
          <div className="panel-header"><div><p className="small-label">Historique des encaissements</p><h3>{total} transaction(s)</h3></div>
            <button className="ghost-btn" type="button" disabled={loading} onClick={() => { void load(); void loadDashboard(); }}>Actualiser</button>
          </div>
          <PaymentFilters value={filters} onChange={setFilters} />
          {error && <div className="error-box" role="alert">{error}</div>}
          <TransactionsTable items={items} loading={loading} onOpen={(item) => void open(item)} />
          <div className="pagination-row"><button className="ghost-btn" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>Précédent</button>
            <span>Page {page} / {pages}</span><button className="ghost-btn" disabled={page >= pages || loading} onClick={() => setPage((value) => value + 1)}>Suivant</button>
          </div>
        </section>
        <TransactionDetails transaction={selected} loading={detailLoading} onClose={() => setSelected(null)} onRefund={createRefund} refunding={refunding} />
      </div>}
  </div>;
}
