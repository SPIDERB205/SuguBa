import type { PaymentDashboardData } from './types/payments.types';

const money = (value: number | string | null | undefined) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'XOF', maximumFractionDigits: 0 }).format(Number(value ?? 0));
const providerLabels: Record<string, string> = { ORANGE_MONEY: 'Orange Money', WAVE: 'Wave', MOOV_MONEY: 'Moov Money' };

export default function PaymentsDashboard({ data, days, onDaysChange }: {
  data: PaymentDashboardData | null; days: number; onDaysChange: (days: number) => void;
}) {
  return <section className="payments-dashboard">
    <div className="panel-header"><div><p className="small-label">Suivi Mobile Money</p><h3>Vue d’ensemble des paiements</h3><p className="payments-period-caption">Activité sur les {days === 365 ? '12 derniers mois' : days + ' derniers jours'}</p></div>
      <label className="payment-period" htmlFor="payments-period">Période<select id="payments-period" value={days} onChange={(e) => onDaysChange(Number(e.target.value))}><option value={7}>7 jours</option><option value={30}>30 jours</option><option value={90}>90 jours</option><option value={365}>12 mois</option></select></label>
    </div>
    {!data ? <p className="muted payments-unavailable">Statistiques indisponibles pour le moment.</p> : <>
      <div className="payments-kpis">
        <article><span>Transactions</span><strong>{data.total.toLocaleString('fr-FR')}</strong><small>Tous statuts confondus</small></article>
        <article className="is-success"><span>Paiements confirmés</span><strong>{data.paid.toLocaleString('fr-FR')}</strong><small>Transactions payées</small></article>
        <article className="is-primary"><span>Montant encaissé</span><strong>{money(data.paidAmount)}</strong><small>En XOF</small></article>
        <article className="is-gold"><span>Frais Mobile Money</span><strong>{money(data.mobileMoneyFees)}</strong><small>Frais agrégés</small></article>
      </div>
      <div className="payments-status-line" aria-label="Répartition des statuts">
        <span>En attente <strong>{data.pending}</strong></span><span>En traitement <strong>{data.processing}</strong></span>
        <span>Échecs <strong>{data.failed}</strong></span><span>Annulés <strong>{data.cancelled}</strong></span>
      </div>
      <div className="payments-provider-list"><div className="payments-section-heading"><h4>Volumes confirmés par opérateur</h4><span>Transactions payées</span></div>
        {data.providerVolumes.length ? data.providerVolumes.map((item) => <div className="info-row" key={item.provider}>
          <strong>{providerLabels[item.provider] || item.provider.replace(/_/g,' ')}</strong><span>{money(item._sum.amount)} · {item._count._all.toLocaleString('fr-FR')} transaction(s)</span>
        </div>) : <p className="muted">Aucun paiement confirmé sur cette période.</p>}
      </div>
    </>}
  </section>;
}
