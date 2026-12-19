import { useCallback, useEffect, useState } from 'react';
import { apiRequest, jsonOptions } from '../../services/api';
import type { Driver, Order, OrdersDashboardData, OrdersPageResult } from './types/orders.types';
import OrdersDashboard from './OrdersDashboard';
import OrdersFilters from './OrdersFilters';
import OrdersTable from './OrdersTable';
import OrderDetails from './OrderDetails';
import OrderCustomerPanel from './OrderCustomerPanel';
import OrderMerchantPanel from './OrderMerchantPanel';
import OrderItems from './OrderItems';
import OrderDeliveryPanel from './OrderDeliveryPanel';
import OrderTimeline from './OrderTimeline';
import OrderMap from './OrderMap';
import OrderPaymentPanel from './OrderPaymentPanel';
import OrderDisputePanel from './OrderDisputePanel';
import DriverAssignmentDialog from './DriverAssignmentDialog';
import OrderCancelDialog from './OrderCancelDialog';
import OrderActionButtons from './OrderActionButtons';
import CodRefundPanel from './CodRefundPanel';

type Props = { search: string; canAssignDriver: boolean; canChangeStatus: boolean; canCancel: boolean };

export default function OrdersModule({ search, canAssignDriver, canChangeStatus, canCancel }: Props) {
  const [items, setItems] = useState<Order[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [selected, setSelected] = useState<Order | null>(null);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [dashboard, setDashboard] = useState<OrdersDashboardData | null>(null);
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const params = new URLSearchParams({ page: String(page), limit: '20' });
    if (status) params.set('status', status);
    if (search.trim()) params.set('q', search.trim());
    try {
      const result = await apiRequest<OrdersPageResult>(`/orders?${params.toString()}`);
      setItems(result.items); setTotal(result.total);
      setSelected((current) => current ? result.items.find((item) => item.id === current.id) ?? current : null);
    } catch (reason) {
      setItems([]); setTotal(0);
      setError(reason instanceof Error ? reason.message : 'Chargement des commandes impossible.');
    } finally { setLoading(false); }
  }, [page, status, search]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setPage(1); }, [search, status]);
  useEffect(() => {
    apiRequest<OrdersDashboardData>('/orders/dashboard').then(setDashboard).catch(() => setDashboard(null));
  }, []);
  useEffect(() => {
    if (!canAssignDriver) return;
    apiRequest<{ items: Driver[] }>('/drivers/available-for-assignment')
      .then((result) => setDrivers(result.items))
      .catch(() => setDrivers([]));
  }, [canAssignDriver]);

  const open = async (order: Order) => {
    setSelected(order);
    try { setSelected(await apiRequest<Order>(`/orders/${order.id}`)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Détails indisponibles.'); }
  };

  const assign = async (driverId: string) => {
    if (!selected) return;
    setBusy(true); setError('');
    try {
      await apiRequest(`/orders/${selected.id}/driver`, jsonOptions('PATCH', { driverId: driverId || null }));
      await open(selected); await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Affectation impossible.'); }
    finally { setBusy(false); }
  };

  const recordCodRefund = async (input: { productAmount: number; deliveryAmount: number; reason: string; reference: string; idempotencyKey: string }) => {
    if (!selected) return;
    setBusy(true); setError('');
    try {
      await apiRequest(`/admin/orders/${selected.id}/cod-refunds`, jsonOptions('POST', input));
      await open(selected);
      await load();
    } catch (reasonError) {
      throw reasonError instanceof Error ? reasonError : new Error('Enregistrement du remboursement COD impossible.');
    } finally { setBusy(false); }
  };

  const changeStatus = async (next: string, reason?: string) => {
    if (!selected) return;
    const body: { status: string; reason?: string } = { status: next };
    if (reason) body.reason = reason;
    setBusy(true); setError('');
    try {
      await apiRequest(`/orders/${selected.id}/status`, jsonOptions('PATCH', body));
      setCancelDialogOpen(false);
      await open(selected); await load();
    } catch (reasonError) { setError(reasonError instanceof Error ? reasonError.message : 'Transition impossible.'); }
    finally { setBusy(false); }
  };

  const pages = Math.max(1, Math.ceil(total / 20));
  return <div className="orders-page">
    <OrdersDashboard data={dashboard} />
    <div className="module-grid orders-module">
      <section className="panel content-panel">
        <div className="panel-header"><div><p className="small-label">Opérations commerciales</p><h3>{total} commande(s)</h3></div><button className="ghost-btn" disabled={loading} onClick={() => void load()}>{loading ? 'Actualisation…' : 'Actualiser'}</button></div>
        <OrdersFilters status={status} onStatusChange={setStatus} page={page} pages={pages} />
        {error && <div className="error-box">{error}</div>}
        <OrdersTable items={items} loading={loading} onOpen={(order) => void open(order)} />
        <div className="pagination-row"><button className="ghost-btn" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>Précédent</button><span>{total} résultat(s)</span><button className="ghost-btn" disabled={page >= pages || loading} onClick={() => setPage((value) => value + 1)}>Suivant</button></div>
      </section>

      {selected && (
        <div className="modal-backdrop order-details-modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setSelected(null)}>
          <section className="modal-card order-details-modal" role="dialog" aria-modal="true" aria-labelledby="order-details-modal-title">
            <div className="modal-header">
              <h3 id="order-details-modal-title">Détails de la commande #{selected.id.slice(0, 8)}</h3>
              <button type="button" aria-label="Fermer les détails de la commande" onClick={() => setSelected(null)}>×</button>
            </div>
            <div className="modal-body">
              <OrderDetails order={selected}>
                {selected && <>
                  <dl className="detail-grid">
            <OrderCustomerPanel name={selected.customer?.name} />
            <OrderMerchantPanel name={selected.shop?.name} />
            <div><dt>Montant</dt><dd>{new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'XOF', maximumFractionDigits: 0 }).format(Number(selected.totalAmount))}</dd></div>
          </dl>
          <OrderItems items={selected.items ?? []} />
          <OrderPaymentPanel order={selected} />
          {canChangeStatus && selected.paymentMethod === 'CASH_ON_DELIVERY' && <CodRefundPanel order={selected} busy={busy} onSubmit={recordCodRefund} />}
          <OrderDeliveryPanel order={selected} />
          <OrderMap />
          <OrderDisputePanel claims={selected.claims} />
          <OrderTimeline audits={selected.audits} />
          {canAssignDriver && ['CONFIRMED', 'DELIVERING'].includes(selected.status) && !['CANCELLED', 'DELIVERED', 'REFUNDED', 'PARTIALLY_REFUNDED'].includes(selected.status) &&
            <DriverAssignmentDialog driverId={selected.driver?.id ?? ''} suggestedDriverId={selected.suggestedDriver?.id} drivers={drivers} busy={busy} onAssign={(driverId) => void assign(driverId)} />}
          <OrderActionButtons order={selected} canChangeStatus={canChangeStatus} canCancel={canCancel} busy={busy} onStatus={(next) => void changeStatus(next)} onCancelRequest={() => setCancelDialogOpen(true)} />
          {cancelDialogOpen && <OrderCancelDialog busy={busy} onCancel={(reason) => void changeStatus('CANCELLED', reason)} />}
                </>}
              </OrderDetails>
            </div>
          </section>
        </div>
      )}
    </div>
  </div>;
}
