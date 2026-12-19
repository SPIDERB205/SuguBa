import type { Order } from './types/orders.types';
import { orderDate, orderMoney, orderStatusLabels } from './types/orders.types';

function statusClass(status: string) {
  if (status === 'DELIVERED') return 'delivered';
  if (status === 'CANCELLED' || status === 'REFUNDED') return 'cancelled';
  if (status === 'DELIVERING') return 'delivering';
  if (status === 'CONFIRMED') return 'confirmed';
  if (status === 'PARTIALLY_REFUNDED') return 'refunded';
  return 'pending';
}

export default function OrdersTable({ items, loading, onOpen }: {
  items: Order[];
  loading: boolean;
  onOpen: (order: Order) => void;
}) {
  return (
    <div className="table-wrap orders-table-wrap">
      <table className="orders-table">
        <thead><tr>
          <th scope="col">Commande</th>
          <th scope="col">Client / Boutique</th>
          <th scope="col">Total</th>
          <th scope="col">Paiement</th>
          <th scope="col">Statut</th>
          <th scope="col"><span className="sr-only">Actions</span></th>
        </tr></thead>
        <tbody>
          {items.length ? items.map((order) => (
            <tr key={order.id}>
              <td><strong>#{order.id.slice(0, 8)}</strong><small className="order-subtitle">{orderDate(order.createdAt)}</small></td>
              <td><strong>{order.customer?.name ?? 'Client inconnu'}</strong><small className="order-subtitle">{order.shop?.name ?? 'Boutique inconnue'}</small></td>
              <td className="order-amount">{orderMoney.format(Number(order.totalAmount))}</td>
              <td><span>{order.paymentMethod}</span><small className="order-subtitle">{order.paidAt ? 'Payée · ' + orderDate(order.paidAt) : 'Non confirmée'}</small></td>
              <td><span className={`order-status-pill ${statusClass(order.status)}`}><i aria-hidden="true" />{orderStatusLabels[order.status] ?? order.status}</span></td>
              <td><button type="button" className="ghost-btn order-open-btn" onClick={() => onOpen(order)} aria-label={`Voir la commande ${order.id.slice(0, 8)}`}>Détails</button></td>
            </tr>
          )) : (
            <tr><td colSpan={6} className="empty-cell">{loading ? 'Chargement des commandes…' : 'Aucune commande trouvée.'}</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
