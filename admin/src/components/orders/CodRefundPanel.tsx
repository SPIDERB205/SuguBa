import { useState } from 'react';
import type { FormEvent } from 'react';
import type { Order } from './types/orders.types';
import { orderDate, orderMoney } from './types/orders.types';

type Props = { order: Order; busy: boolean; onSubmit: (input: { productAmount: number; deliveryAmount: number; reason: string; reference: string; idempotencyKey: string }) => Promise<void> };

export default function CodRefundPanel({ order, busy, onSubmit }: Props) {
  const [productAmount, setProductAmount] = useState('0');
  const [deliveryAmount, setDeliveryAmount] = useState('0');
  const [reason, setReason] = useState('');
  const [reference, setReference] = useState('');
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const refunds = order.codRefunds ?? [];
  const refunded = refunds.reduce((sum, refund) => sum + Number(refund.amount), 0);
  const remaining = Math.max(0, Number(order.totalAmount) - refunded);
  const eligible = Boolean(order.paidAt) && order.cashCollection?.status === 'REMITTED' && ['DELIVERED', 'PARTIALLY_REFUNDED'].includes(order.status) && remaining > 0;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const product = Number(productAmount);
    const delivery = Number(deliveryAmount);
    if (!Number.isSafeInteger(product) || !Number.isSafeInteger(delivery) || product < 0 || delivery < 0 || product + delivery <= 0) { setError('Saisissez des montants entiers FCFA et un total supérieur à zéro.'); return; }
    if (product + delivery > remaining) { setError('Le montant dépasse le solde remboursable de la commande.'); return; }
    if (reason.trim().length < 5 || reference.trim().length < 4) { setError('Le motif doit contenir 5 caractères et la référence justificative 4 caractères minimum.'); return; }
    setError('');
    try {
      await onSubmit({ productAmount: product, deliveryAmount: delivery, reason: reason.trim(), reference: reference.trim(), idempotencyKey: crypto.randomUUID() });
      setProductAmount('0'); setDeliveryAmount('0'); setReason(''); setReference(''); setOpen(false);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Le remboursement COD n’a pas pu être enregistré.'); }
  };

  return <section className="cod-refund-panel">
    <div className="cod-refund-header"><div><p className="small-label">Remboursement espèces</p><h4>Remboursements COD</h4><p>À utiliser uniquement après remise effective de l’argent au client.</p></div><span className="cod-refund-total">{orderMoney.format(refunded)} remboursés</span></div>
    <div className="cod-refund-summary"><div><span>Montant commande</span><strong>{orderMoney.format(Number(order.totalAmount))}</strong></div><div><span>Solde théorique</span><strong>{orderMoney.format(remaining)}</strong></div><div><span>Opérations</span><strong>{refunds.length}</strong></div></div>
    {refunds.length ? <div className="cod-refund-list">{refunds.map(refund => <article key={refund.id}><div><strong>{orderMoney.format(Number(refund.amount))}</strong><span>{refund.reason}</span><small>Réf. {refund.reference} · {orderDate(refund.confirmedAt)}{refund.recordedBy?.name ? ` · ${refund.recordedBy.name}` : ''}</small></div><span className="cod-refund-confirmed">Enregistré</span></article>)}</div> : <p className="order-note">Aucun remboursement COD enregistré.</p>}
    {eligible && <><button type="button" className="ghost-btn cod-refund-toggle" disabled={busy} onClick={() => { setOpen(value => !value); setError(''); }}>{open ? 'Fermer le formulaire' : 'Enregistrer un remboursement COD'}</button>
      {open && <form className="cod-refund-form" onSubmit={event => void submit(event)}>
        <p className="cod-refund-warning">Confirmez d’abord que les espèces ont réellement été remises au client. Cette opération enregistre le remboursement et ses écritures comptables ; elle ne déclenche aucun transfert Mobile Money.</p>
        <label>Part produits (FCFA)<input type="number" min="0" step="1" value={productAmount} onChange={event => setProductAmount(event.target.value)} /></label>
        <label>Part livraison (FCFA)<input type="number" min="0" step="1" value={deliveryAmount} onChange={event => setDeliveryAmount(event.target.value)} /></label>
        <label>Référence justificative<input value={reference} onChange={event => setReference(event.target.value)} minLength={4} maxLength={120} required placeholder="Reçu, pièce ou référence interne" /></label>
        <label>Motif<textarea value={reason} onChange={event => setReason(event.target.value)} minLength={5} maxLength={500} required rows={2} placeholder="Expliquez le motif du remboursement" /></label>
        {error && <div className="error-box" role="alert">{error}</div>}
        <button className="primary-btn" type="submit" disabled={busy}>{busy ? 'Enregistrement…' : 'Confirmer le remboursement effectué'}</button>
      </form>}
    </>}
  </section>;
}
