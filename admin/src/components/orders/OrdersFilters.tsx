import { orderStatuses, orderStatusLabels } from './types/orders.types';

export default function OrdersFilters({ status, onStatusChange, page, pages }: {
  status: string;
  onStatusChange: (value: string) => void;
  page: number;
  pages: number;
}) {
  return (
    <div className="user-filters orders-filters">
      <label htmlFor="orders-status-filter">Statut de la commande
        <select id="orders-status-filter" value={status} onChange={(event) => onStatusChange(event.target.value)}>
          <option value="">Tous les statuts</option>
          {orderStatuses.map((value) => <option key={value} value={value}>{orderStatusLabels[value]}</option>)}
        </select>
      </label>
      <span className="filter-result" aria-live="polite">Page {page} / {pages}</span>
    </div>
  );
}
