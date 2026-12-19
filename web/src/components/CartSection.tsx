import type { CartLine, View } from '../types/marketplace';
import { lineTotal, money, variantLabel } from '../utils/marketplace';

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
  onQuantityChange: (variantId: string, delta: number) => void;
  onRemove: (variantId: string) => void;
  onDeliveryAddressChange: (value: string) => void;
  onDeliveryNeighborhoodChange: (value: string) => void;
  onDeliveryNotesChange: (value: string) => void;
  onUseCurrentLocation: () => void;
  onClearLocation: () => void;
  onCheckout: () => void;
  onViewOrders: () => void;
  onResume: () => void;
  onLogin: () => void;
};

export default function CartSection({
  view,
  cart,
  total,
  shopCount,
  submitting,
  token,
  deliveryAddress,
  deliveryNeighborhood,
  deliveryLatitude,
  deliveryLongitude,
  deliveryNotes,
  uncertain,
  uncertainShop,
  onQuantityChange,
  onRemove,
  onDeliveryAddressChange,
  onDeliveryNeighborhoodChange,
  onDeliveryNotesChange,
  onUseCurrentLocation,
  onClearLocation,
  onCheckout,
  onViewOrders,
  onResume,
  onLogin,
}: CartSectionProps) {
  if (view !== 'cart') return null;

  return (
    <main className="section-block">
      <div className="section-head"><div><p className="eyebrow">Votre sélection</p><h3>Panier</h3></div></div>
      {cart.length === 0 ? <p>Votre panier est vide.</p> : (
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
          <p className="muted">Les prix et stocks seront vérifiés lors de la commande. En cas de changement, retirez les articles concernés et ajoutez-les à nouveau après actualisation du catalogue. Paiement à la livraison.</p>
          <label className="field">Adresse de livraison *
            <textarea required minLength={5} maxLength={500} value={deliveryAddress} disabled={submitting} placeholder="Rue, porte, repère et indications pour trouver le client" onChange={(event) => onDeliveryAddressChange(event.target.value)} />
          </label>
          <label className="field">Quartier / commune (facultatif)
            <input maxLength={120} value={deliveryNeighborhood} disabled={submitting} placeholder="Ex. : ACI 2000, Bamako" onChange={(event) => onDeliveryNeighborhoodChange(event.target.value)} />
          </label>
          <div className="field">
            <button type="button" className="secondary-button" disabled={submitting} onClick={onUseCurrentLocation}>Ajouter ma position GPS (facultatif)</button>
            {deliveryLatitude !== null && deliveryLongitude !== null && <div className="muted">
              <small>Position enregistrée : {deliveryLatitude.toFixed(6)}, {deliveryLongitude.toFixed(6)}</small>
              <button type="button" className="text-button" disabled={submitting} onClick={onClearLocation}>Retirer le point GPS</button>
            </div>}
          </div>
          <label className="field">Instructions complémentaires (facultatif)
            <textarea maxLength={1000} value={deliveryNotes} disabled={submitting} placeholder="Appeler à l’arrivée, couleur du portail…" onChange={(event) => onDeliveryNotesChange(event.target.value)} />
          </label>
          {shopCount > 1 && <p className="muted">Votre panier sera regroupé dans un seul checkout, avec une commande par boutique et la même adresse de livraison.</p>}
          {token && <button className="primary-button" type="button" disabled={submitting || uncertain || deliveryAddress.trim().length < 5} onClick={onCheckout}>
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
