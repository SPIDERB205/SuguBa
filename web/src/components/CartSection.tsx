import { useState } from 'react';
import type { CartLine, View } from '../types/marketplace';
import { lineTotal, money, variantLabel } from '../utils/marketplace';
import type { CheckoutPaymentProvider, PaymentOperator, PaymentStep } from '../hooks/useCheckout';

type CartSectionProps = {
  view: View;
  cart: CartLine[];
  total: number;
  shopCount: number;
  submitting: boolean;
  token: string;
  deliveryAddress: string;
  deliveryNeighborhood: string;
  deliveryLatitude: number | null;
  deliveryLongitude: number | null;
  deliveryNotes: string;
  uncertain: boolean;
  uncertainShop: string;
  paymentOperators: PaymentOperator[];
  paymentStep: PaymentStep | null;
  paymentSubmitting: boolean;
  onQuantityChange: (variantId: string, delta: number) => void;
  onRemove: (variantId: string) => void;
  onDeliveryAddressChange: (value: string) => void;
  onDeliveryNeighborhoodChange: (value: string) => void;
  onDeliveryNotesChange: (value: string) => void;
  onUseCurrentLocation: () => void;
  onClearLocation: () => void;
  onCheckout: (paymentMethod: 'CASH_ON_DELIVERY' | 'MOBILE_MONEY', provider?: CheckoutPaymentProvider) => void;
  onSubmitPayment: (input: { payerPhone: string; transactionReference: string; proof: File }) => void;
  onViewOrders: () => void;
  onResume: () => void;
  onLogin: () => void;
};

function PaymentMark({ code }: { code: 'CASH_ON_DELIVERY' | CheckoutPaymentProvider }) {
  if (code === 'CASH_ON_DELIVERY') {
    return <span className="payment-mark payment-mark-cash" aria-hidden="true">
      <svg viewBox="0 0 32 32" role="presentation"><rect x="3" y="8" width="26" height="17" rx="3" /><circle cx="16" cy="16.5" r="4.5" /><path d="M7 12h2m14 0h2M7 21h2m14 0h2" /></svg>
    </span>;
  }
  const marks = {
    ORANGE_MONEY: { text: 'OM', className: 'payment-mark-orange' },
    MOOV_MONEY: { text: 'M', className: 'payment-mark-moov' },
    WAVE: { text: 'W', className: 'payment-mark-wave' },
  } as const;
  const mark = marks[code];
  return <span className={`payment-mark ${mark.className}`} aria-hidden="true">{mark.text}</span>;
}

const PROVIDERS: Array<{ code: CheckoutPaymentProvider; label: string }> = [
  { code: 'ORANGE_MONEY', label: 'Orange Money' },
  { code: 'MOOV_MONEY', label: 'Moov Money' },
  { code: 'WAVE', label: 'Wave' },
];

export default function CartSection({
  view, cart, total, shopCount, submitting, token,
  deliveryAddress, deliveryNeighborhood, deliveryLatitude, deliveryLongitude, deliveryNotes,
  uncertain, uncertainShop, paymentOperators, paymentStep, paymentSubmitting,
  onQuantityChange, onRemove, onDeliveryAddressChange, onDeliveryNeighborhoodChange,
  onDeliveryNotesChange, onUseCurrentLocation, onClearLocation, onCheckout, onSubmitPayment,
  onViewOrders, onResume, onLogin,
}: CartSectionProps) {
  const [paymentChoice, setPaymentChoice] = useState<'CASH_ON_DELIVERY' | CheckoutPaymentProvider>('CASH_ON_DELIVERY');
  const [payerPhone, setPayerPhone] = useState('');
  const [transactionReference, setTransactionReference] = useState('');
  const [proof, setProof] = useState<File | null>(null);
  const hasGps = deliveryLatitude !== null && deliveryLongitude !== null;
  const selectedOperator = paymentChoice === 'CASH_ON_DELIVERY' ? undefined : paymentOperators.find((operator) => operator.code === paymentChoice);
  if (view !== 'cart') return null;

  return (
    <main className="section-block">
      <div className="section-head"><div><p className="eyebrow">Votre sélection</p><h3>Panier</h3></div></div>

      {paymentStep && (
        <section className="settings-card" aria-labelledby="payment-proof-title">
          <h3 id="payment-proof-title">Terminer le paiement {paymentStep.operator.label}</h3>
          <p>Montant à transférer : <strong>{money(paymentStep.amount)}</strong></p>
          <p>Envoyez le montant au numéro : <strong>{paymentStep.operator.phone}</strong></p>
          {paymentStep.operator.holderName && <p>Nom du bénéficiaire : <strong>{paymentStep.operator.holderName}</strong></p>}
          <p>{paymentStep.instructions}</p>
          <form onSubmit={(event) => {
            event.preventDefault();
            if (!proof || payerPhone.trim().length < 8 || transactionReference.trim().length < 4) return;
            onSubmitPayment({ payerPhone, transactionReference, proof });
          }}>
            <label className="field">Numéro utilisé pour le transfert *
              <input required minLength={8} maxLength={20} value={payerPhone} onChange={(event) => setPayerPhone(event.target.value)} placeholder="Ex. : 70 00 00 00" />
            </label>
            <label className="field">Référence de la transaction *
              <input required minLength={4} maxLength={100} value={transactionReference} onChange={(event) => setTransactionReference(event.target.value)} />
            </label>
            <label className="field">Capture ou reçu du paiement * (JPG, PNG, WebP ou PDF, 5 Mo maximum)
              <input required type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(event) => setProof(event.target.files?.[0] ?? null)} />
            </label>
            <button className="primary-button" type="submit" disabled={paymentSubmitting || !proof}>
              {paymentSubmitting ? 'Envoi en cours…' : 'Envoyer la preuve de paiement'}
            </button>
          </form>
          <p className="muted">La commande restera en attente jusqu’à la vérification de votre paiement par SuguBa.</p>
        </section>
      )}

      {cart.length === 0 ? <p>{paymentStep ? 'Votre commande est créée. Terminez le paiement ci-dessus.' : 'Votre panier est vide.'}</p> : (
        <>
          <div className="cart-list">
            {cart.map((line) => (
              <div className="cart-line" key={line.variant.id}>
                <div><strong>{line.product.name}</strong><p className="muted">{line.product.shop.name} · {variantLabel(line.variant)} · Prix de base : {money(line.variant.price)} / unité</p></div>
                <div className="quantity" aria-label={`Quantité de ${line.product.name}`}>
                  <button type="button" aria-label={`Diminuer ${line.product.name}`} disabled={submitting || line.quantity <= line.product.minOrderQty}
                    onClick={() => onQuantityChange(line.variant.id, -1)}>−</button>
                  <span>{line.quantity}</span>
                  <button type="button" aria-label={`Augmenter ${line.product.name}`} disabled={submitting || line.quantity >= line.variant.stockQty}
                    onClick={() => onQuantityChange(line.variant.id, 1)}>+</button>
                </div>
                <strong>{money(lineTotal(line.variant, line.quantity))}</strong>
                <button type="button" className="text-button" disabled={submitting} onClick={() => onRemove(line.variant.id)}>Retirer</button>
              </div>
            ))}
          </div>
          <p className="cart-total">Total indicatif : <strong>{money(total)}</strong></p>
          <p className="muted">Les prix et stocks seront vérifiés lors de la commande.</p>

          <label className="field">Adresse de livraison {hasGps ? '(facultative avec GPS)' : '*' }
            <textarea required={!hasGps} minLength={hasGps ? undefined : 5} maxLength={500} value={deliveryAddress} disabled={submitting}
              placeholder={hasGps ? 'Vous pouvez ajouter un repère ou laisser vide : votre position GPS sera utilisée.' : 'Rue, porte, repère et indications pour trouver le client'}
              onChange={(event) => onDeliveryAddressChange(event.target.value)} />
          </label>
          <label className="field">Quartier / commune (facultatif)
            <input maxLength={120} value={deliveryNeighborhood} disabled={submitting} placeholder="Ex. : ACI 2000, Bamako" onChange={(event) => onDeliveryNeighborhoodChange(event.target.value)} />
          </label>
          <div className="field">
            <button type="button" className="secondary-button" disabled={submitting} onClick={onUseCurrentLocation}>Partager ma position GPS</button>
            {hasGps && <div className="muted">
              <small>Position enregistrée : {deliveryLatitude!.toFixed(6)}, {deliveryLongitude!.toFixed(6)}</small>
              <button type="button" className="text-button" disabled={submitting} onClick={onClearLocation}>Retirer le point GPS</button>
            </div>}
          </div>
          <label className="field">Instructions complémentaires (facultatif)
            <textarea maxLength={1000} value={deliveryNotes} disabled={submitting} placeholder="Appeler à l’arrivée, couleur du portail…" onChange={(event) => onDeliveryNotesChange(event.target.value)} />
          </label>

          <fieldset className="field payment-methods">
            <legend>Moyen de paiement *</legend>
            <label className={`payment-method-option ${paymentChoice === 'CASH_ON_DELIVERY' ? 'selected' : ''}`}>
              <input type="radio" name="checkout-payment" value="CASH_ON_DELIVERY" checked={paymentChoice === 'CASH_ON_DELIVERY'} onChange={() => setPaymentChoice('CASH_ON_DELIVERY')} />
              <PaymentMark code="CASH_ON_DELIVERY" />
              <span className="payment-method-copy"><strong>Espèces à la livraison</strong><small>Paiement directement au livreur</small></span>
            </label>
            {PROVIDERS.map((provider) => {
              const configured = paymentOperators.find((operator) => operator.code === provider.code);
              const enabled = Boolean(configured?.enabled && configured.phone);
              return <label key={provider.code} className={`payment-method-option ${paymentChoice === provider.code ? 'selected' : ''} ${!enabled ? 'unavailable' : ''}`}>
                <input type="radio" name="checkout-payment" value={provider.code}
                  checked={paymentChoice === provider.code} disabled={!enabled}
                  onChange={() => setPaymentChoice(provider.code)} />
                <PaymentMark code={provider.code} />
                <span className="payment-method-copy"><strong>{provider.label}</strong>
                  <small>{enabled ? 'Paiement mobile avec vérification manuelle' : 'Bientôt disponible'}</small>
                </span>
              </label>;
            })}
            {!paymentOperators.length && <p className="muted">Chargement des opérateurs ou instructions de paiement non configurées.</p>}
          </fieldset>
          {shopCount > 1 && <p className="muted">Votre panier sera regroupé dans un seul checkout, avec une commande par boutique et la même destination.</p>}
          {token && <button className="primary-button" type="button"
            disabled={submitting || uncertain || (!hasGps && deliveryAddress.trim().length < 5) || (paymentChoice !== 'CASH_ON_DELIVERY' && (!selectedOperator?.enabled || !selectedOperator.phone))}
            onClick={() => onCheckout(paymentChoice === 'CASH_ON_DELIVERY' ? 'CASH_ON_DELIVERY' : 'MOBILE_MONEY', paymentChoice === 'CASH_ON_DELIVERY' ? undefined : paymentChoice)}>
            {submitting ? 'Validation en cours…' : 'Valider la commande'}
          </button>}
        </>
      )}
      {uncertain && (
        <div className="feedback error">
          <p>La commande pour {uncertainShop} a peut-être été enregistrée. Vérifiez « Mes commandes » et retirez ses articles du panier si elle apparaît avant de reprendre.</p>
          <button type="button" onClick={onViewOrders}>Voir mes commandes</button>
          <button type="button" onClick={onResume}>J’ai vérifié, reprendre</button>
        </div>
      )}
      {cart.length > 0 && !token && <p className="muted">Connectez-vous pour commander.</p>}
      {!token && <button type="button" onClick={onLogin}>Se connecter</button>}
    </main>
  );
}
