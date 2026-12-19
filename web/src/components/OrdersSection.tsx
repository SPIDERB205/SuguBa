import type { Order, View } from '../types/marketplace';
import { money } from '../utils/marketplace';
import { orderStatus } from '../constants/marketplace';
import { Pagination } from './shared';

type OrdersSectionProps = {
  view: View;
  token: string;
  orders: Order[];
  loading: boolean;
  error: string;
  page: number;
  total: number;
  onRefresh: () => void;
  onPageChange: (page: number) => void;
};

export default function OrdersSection({
  view,
  token,
  orders,
  loading,
  error,
  page,
  total,
  onRefresh,
  onPageChange,
}: OrdersSectionProps) {
  if (view !== 'orders') return null;

  return (
    <main className="section-block">
      <div className="section-head"><div><p className="eyebrow">Suivi</p><h3>Mes commandes</h3></div></div>
      {!token ? <p>Connectez-vous dans votre compte pour consulter vos commandes.</p> : (
        <>
          <button type="button" onClick={onRefresh} disabled={loading}>Actualiser</button>
          {loading && <p>Chargement des commandes…</p>}
          {error && <p className="error" role="alert">{error}</p>}
          {!loading && !error && orders.length === 0 && <p>Aucune commande sur cette page.</p>}
          {!loading && !error && orders.map((order) => (
            <article className="order-line" key={order.id}>
              <div><strong>{order.shop?.name ?? 'Boutique'}</strong><p className="muted">Commande {order.id}</p></div>
              <span>{orderStatus[order.status] ?? order.status}</span><strong>{money(order.totalAmount)}</strong>
            </article>
          ))}
          {!loading && !error && <Pagination page={page} total={total} pageSize={20} onChange={onPageChange} />}
        </>
      )}
    </main>
  );
}
