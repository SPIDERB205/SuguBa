import { useState } from 'react';
import type { FormEvent } from 'react';
import type { PaymentTransactionDetail } from './types/payments.types';
import PaymentStatusBadge from './PaymentStatusBadge';
import PaymentAuditHistory from './PaymentAuditHistory';
import FinancialLedger from './FinancialLedger';

const money = (value: number | string) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'XOF', maximumFractionDigits: 0 }).format(Number(value));
const providerLabels: Record<string, string> = { ORANGE_MONEY: 'Orange Money', WAVE: 'Wave', MOOV_MONEY: 'Moov Money' };

export default function TransactionDetails({ transaction, loading, onClose, onRefund, refunding }: {
  transaction: PaymentTransactionDetail | null; loading: boolean; onClose: () => void;
  onRefund: (input: { productAmount: number; deliveryAmount: number; reason: string; idempotencyKey: string }) => Promise<void>;
  refunding: boolean;
}) {
  const [productAmount, setProductAmount] = useState('0');
  const [deliveryAmount, setDeliveryAmount] = useState('0');
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState('');
  const [showRefundForm, setShowRefundForm] = useState(false);

  const submitRefund = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const product = Number(productAmount);
    const delivery = Number(deliveryAmount);
    if (!Number.isSafeInteger(product) || !Number.isSafeInteger(delivery) || product < 0 || delivery < 0 || product + delivery <= 0) {
      setFormError('Saisissez un montant entier positif pour les produits ou la livraison.');
      return;
    }
    setFormError('');
    try {
      await onRefund({ productAmount: product, deliveryAmount: delivery, reason: reason.trim(), idempotencyKey: crypto.randomUUID() });
      setProductAmount('0'); setDeliveryAmount('0'); setReason(''); setShowRefundForm(false);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Le remboursement n’a pas pu être créé.');
    }
  };

  const canRefund = transaction && ['PAID', 'PARTIALLY_REFUNDED'].includes(transaction.status);

  return <aside className="panel payment-detail-panel" aria-label="Détail de transaction" aria-busy={loading}>
    <div className="panel-header"><div><p className="small-label">Consultation</p><h3>Détail de transaction</h3></div><button className="ghost-btn" type="button" onClick={onClose} aria-label="Fermer le détail">Fermer</button></div>
    {loading && <p className="muted" role="status">Chargement du détail…</p>}
    {!loading && !transaction && <div className="payment-detail-empty"><p>Sélectionnez une transaction pour afficher son détail.</p><small>Les informations de paiement, les notifications opérateur et les écritures comptables apparaîtront ici.</small></div>}
    {!loading && transaction && <>
      <div className="payment-detail-heading"><div><span>Montant de la transaction</span><strong>{money(transaction.amount)}</strong></div><PaymentStatusBadge status={transaction.status} /></div>
      <dl className="detail-grid payment-detail-grid">
        <div><dt>Identifiant</dt><dd>{transaction.id}</dd></div><div><dt>Commande</dt><dd>{transaction.orderId}</dd></div>
        <div><dt>Client</dt><dd>{transaction.order.customer.name} · {transaction.order.customer.phone ?? '—'}</dd></div>
        <div><dt>Boutique</dt><dd>{transaction.order.shop.name}</dd></div><div><dt>Opérateur</dt><dd>{providerLabels[transaction.provider] || transaction.provider}</dd></div>
        <div><dt>Téléphone payé</dt><dd>{transaction.phone ?? '—'}</dd></div><div><dt>Référence opérateur</dt><dd>{transaction.providerReference ?? '—'}</dd></div>
        <div><dt>ID externe</dt><dd>{transaction.externalTransactionId ?? '—'}</dd></div>
        <div><dt>Frais Mobile Money</dt><dd>{money(transaction.mobileMoneyFee)}</dd></div>
        <div><dt>Payé le</dt><dd>{transaction.paidAt ? new Date(transaction.paidAt).toLocaleString('fr-FR') : '—'}</dd></div>
        <div><dt>Créé le</dt><dd>{new Date(transaction.createdAt).toLocaleString('fr-FR')}</dd></div>
      </dl>
      <PaymentAuditHistory transaction={transaction} />
      <FinancialLedger transaction={transaction} />
      <section className="payment-detail-section"><h4>Remboursements liés</h4>
        {transaction.refunds.length ? transaction.refunds.map((refund) => <div className="info-row" key={refund.id}>
          <span>{money(refund.amount)} · {refund.status}</span><small>{refund.reason ?? 'Sans motif'} · {new Date(refund.createdAt).toLocaleString('fr-FR')}</small>
        </div>) : <p className="muted">Aucun remboursement associé.</p>}
      </section>
      {canRefund && <section className="payment-refund-box">
        <div className="payment-refund-heading"><div><h4>Initier un remboursement</h4><p>Le remboursement sera envoyé à l’opérateur Mobile Money.</p></div>
          <button type="button" className="ghost-btn" onClick={() => { setShowRefundForm((value) => !value); setFormError(''); }}>{showRefundForm ? 'Annuler' : 'Nouveau remboursement'}</button>
        </div>
        {showRefundForm && <form className="payment-refund-form" onSubmit={(event) => void submitRefund(event)}>
          <label>Montant produits (FCFA)<input type="number" min="0" step="1" inputMode="numeric" value={productAmount} onChange={(event) => setProductAmount(event.target.value)} /></label>
          <label>Montant livraison (FCFA)<input type="number" min="0" step="1" inputMode="numeric" value={deliveryAmount} onChange={(event) => setDeliveryAmount(event.target.value)} /></label>
          <label className="payment-refund-reason">Motif (facultatif)<textarea rows={2} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Ex. : article indisponible, commande annulée…" /></label>
          <p className="payment-refund-note">Le backend vérifie les plafonds remboursables et l’idempotence. Si l’opérateur n’est pas configuré ou si son résultat est incertain, la demande ne sera pas relancée automatiquement.</p>
          {formError && <div className="error-box" role="alert">{formError}</div>}
          <button className="primary-btn" type="submit" disabled={refunding}>{refunding ? 'Traitement…' : 'Confirmer la demande'}</button>
        </form>}
      </section>}
      <p className="warning-box">Un remboursement Mobile Money n’est confirmé qu’après réponse du fournisseur. Une demande en traitement doit être rapprochée avant toute nouvelle tentative.</p>
    </>}
  </aside>;
}
