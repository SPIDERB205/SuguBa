import type { Customer } from '../../types/customers.types';
import CustomerActions from './CustomerActions';

const statusLabels: Record<string, string> = {
  ACTIVE: 'Actif',
  PENDING: 'En attente',
  SUSPENDED: 'Suspendu',
  REFUSED: 'Refusé',
  DELETED: 'Supprimé',
};

export default function CustomersTable({ customers, onView, onEdit, onSuspend }: {
  customers: Customer[]; onView: (customer: Customer) => void; onEdit: (customer: Customer) => void; onSuspend: (customer: Customer) => void;
}) {
  return <div className="table-wrap customer-table-wrap"><table className="customer-table">
    <thead><tr>{['Client','Téléphone','E-mail','Commandes','Statut','Actions'].map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
    <tbody>{customers.length === 0 ? <tr><td colSpan={6}><div className="empty-state">Aucun client trouvé avec ces critères.</div></td></tr> : customers.map((customer) => {
      const status = customer.status || 'PENDING';
      return <tr key={customer.id}>
        <td><strong>{customer.name}</strong><small className="cell-subtitle">{customer.username || customer.id}</small></td>
        <td>{customer.phone || '—'}</td><td>{customer.email || '—'}</td><td>{customer._count?.customerOrders ?? '—'}</td>
        <td><span className={`status-pill customer-status ${status.toLowerCase()}`}>{statusLabels[status] || status}</span></td>
        <td><CustomerActions suspended={status === 'SUSPENDED'} onView={() => onView(customer)} onEdit={() => onEdit(customer)} onSuspend={() => onSuspend(customer)}/></td>
      </tr>;
    })}</tbody>
  </table></div>;
}
