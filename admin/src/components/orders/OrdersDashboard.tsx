import type { OrdersDashboardData } from './types/orders.types';
import { orderMoney } from './types/orders.types';

export default function OrdersDashboard({ data }: { data: OrdersDashboardData | null }) {
  if (!data) return <section className="orders-kpis orders-kpis-empty" aria-label="Indicateurs des commandes"><p>Les indicateurs des commandes sont momentanément indisponibles.</p></section>;
  return (
    <section className="orders-kpis" aria-label={`Indicateurs des commandes sur ${data.periodDays} jours`}>
      <article className="stat-card"><span>Commandes</span><strong>{data.totalOrders}</strong><small>Sur les {data.periodDays} derniers jours</small></article>
      <article className="stat-card"><span>À traiter / non payées</span><strong>{data.unpaidOrders}</strong><small>{data.byStatus.PENDING ?? 0} en attente</small></article>
      <article className="stat-card"><span>En livraison</span><strong>{data.byStatus.DELIVERING ?? 0}</strong><small>{data.byStatus.CONFIRMED ?? 0} confirmée(s)</small></article>
      <article className="stat-card"><span>Montant encaissé</span><strong>{orderMoney.format(data.paidAmount)}</strong><small>{data.paidOrders} paiement(s) confirmé(s)</small></article>
    </section>
  );
}
