import type { PaymentTransaction } from './types/payments.types';
import PaymentStatusBadge from './PaymentStatusBadge';

const money = (value: number | string) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'XOF', maximumFractionDigits: 0 }).format(Number(value));
const providerLabels: Record<string, string> = { ORANGE_MONEY: 'Orange Money', WAVE: 'Wave', MOOV_MONEY: 'Moov Money' };

export default function TransactionsTable({ items, loading, onOpen }: {
  items: PaymentTransaction[]; loading: boolean; onOpen: (item: PaymentTransaction) => void;
}) {
  if (loading) return <div className="payments-table-state" role="status">Chargement des transactions…</div>;
  if (!items.length) return <div className="payments-table-state">Aucune transaction ne correspond aux filtres.</div>;
  return <div className="table-wrap payments-table-wrap"><table className="data-table payments-table">
    <thead><tr><th scope="col">Transaction</th><th scope="col">Client / boutique</th><th scope="col">Opérateur</th><th scope="col">Montant</th><th scope="col">Statut</th><th scope="col">Date</th><th scope="col"><span className="sr-only">Action</span></th></tr></thead>
    <tbody>{items.map((item) => <tr key={item.id}>
      <td><strong>{item.id.slice(0, 8)}</strong><small className="cell-subtitle">Commande {item.orderId.slice(0, 8)} · {item.phone ?? 'Téléphone inconnu'}</small></td>
      <td><strong>{item.order.customer.name}</strong><small className="cell-subtitle">{item.order.shop.name}</small></td>
      <td>{providerLabels[item.provider] || item.provider.replace(/_/g,' ')}</td><td className="payment-amount">{money(item.amount)}</td>
      <td><PaymentStatusBadge status={item.status} /></td>
      <td><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString('fr-FR')}</time></td>
      <td><button type="button" className="table-action payment-detail-action" aria-label={'Voir la transaction ' + item.id.slice(0, 8)} onClick={() => onOpen(item)}>Détails</button></td>
    </tr>)}</tbody>
  </table></div>;
}
