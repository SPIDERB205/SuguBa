import type { PaymentProvider, PaymentStatus } from './types/payments.types';

type Filters = { status: string; provider: string; from: string; to: string };
const statusLabels: Record<PaymentStatus, string> = {
  PENDING: 'En attente', PROCESSING: 'En traitement', PAID: 'Payé', FAILED: 'Échoué',
  CANCELLED: 'Annulé', REFUNDED: 'Remboursé', PARTIALLY_REFUNDED: 'Partiellement remboursé',
};
const providerLabels: Record<PaymentProvider, string> = {
  ORANGE_MONEY: 'Orange Money', WAVE: 'Wave', MOOV_MONEY: 'Moov Money',
};

export default function PaymentFilters({ value, onChange }: {
  value: Filters; onChange: (next: Filters) => void;
}) {
  const update = (key: keyof Filters, next: string) => onChange({ ...value, [key]: next });
  const hasFilters = Object.values(value).some(Boolean);
  return <div className="payment-filters" aria-label="Filtres des transactions">
    <label htmlFor="payment-status-filter">Statut<select id="payment-status-filter" value={value.status} onChange={(e) => update('status', e.target.value)}>
      <option value="">Tous les statuts</option>
      {(['PENDING','PROCESSING','PAID','FAILED','CANCELLED','REFUNDED','PARTIALLY_REFUNDED'] as PaymentStatus[]).map((status) => <option key={status} value={status}>{statusLabels[status]}</option>)}
    </select></label>
    <label htmlFor="payment-provider-filter">Opérateur<select id="payment-provider-filter" value={value.provider} onChange={(e) => update('provider', e.target.value)}>
      <option value="">Tous les opérateurs</option>
      {(['ORANGE_MONEY','WAVE','MOOV_MONEY'] as PaymentProvider[]).map((provider) => <option key={provider} value={provider}>{providerLabels[provider]}</option>)}
    </select></label>
    <label htmlFor="payment-from-filter">Du<input id="payment-from-filter" type="date" value={value.from} max={value.to || undefined} onChange={(e) => update('from', e.target.value)} /></label>
    <label htmlFor="payment-to-filter">Au<input id="payment-to-filter" type="date" value={value.to} min={value.from || undefined} onChange={(e) => update('to', e.target.value)} /></label>
    <button type="button" className="ghost-btn" disabled={!hasFilters} onClick={() => onChange({ status: '', provider: '', from: '', to: '' })}>Effacer les filtres</button>
  </div>;
}
