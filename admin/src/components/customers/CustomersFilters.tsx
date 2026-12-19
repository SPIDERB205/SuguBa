export default function CustomersFilters({ status, onStatusChange, count, total }: {
  status: string; onStatusChange: (value: string) => void; count: number; total: number;
}) {
  return <div className="user-filters customer-filters">
    <label htmlFor="customer-status-filter">Statut du compte<select id="customer-status-filter" value={status} onChange={(event) => onStatusChange(event.target.value)}>
      <option value="">Tous les statuts</option><option value="ACTIVE">Actif</option><option value="PENDING">En attente</option><option value="SUSPENDED">Suspendu</option><option value="REFUSED">Refusé</option><option value="DELETED">Supprimé</option>
    </select></label>
    <span className="filter-result" aria-live="polite">{count} affiché(s) sur {total}</span>
  </div>;
}
