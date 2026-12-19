import type { Customer } from '../../types/customers.types';

export default function CustomersDashboard({ customers, total }: { customers: Customer[]; total: number }) {
  const active = customers.filter((customer) => customer.status === 'ACTIVE').length;
  const suspended = customers.filter((customer) => customer.status === 'SUSPENDED').length;
  const orders = customers.reduce((sum, customer) => sum + (customer._count?.customerOrders ?? 0), 0);
  const metrics = [
    { label: 'Clients enregistrés', value: total, detail: 'Ensemble des résultats filtrés', tone: 'forest' },
    { label: 'Comptes actifs', value: active, detail: 'Sur la page affichée', tone: 'success' },
    { label: 'Comptes suspendus', value: suspended, detail: 'Sur la page affichée', tone: 'warning' },
    { label: 'Commandes associées', value: orders, detail: 'Sur la page affichée', tone: 'gold' },
  ];

  return <div className="stats-grid customer-stats" aria-label="Indicateurs clients">
    {metrics.map((metric) => <article className={`stat-card customer-stat-card ${metric.tone}`} key={metric.label}>
      <span>{metric.label}</span>
      <strong>{metric.value.toLocaleString('fr-FR')}</strong>
      <small>{metric.detail}</small>
    </article>)}
  </div>;
}
