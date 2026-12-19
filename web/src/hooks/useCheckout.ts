import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { ApiError, request } from '../services/api/client';
import { buildCheckoutPayload } from '../utils/checkout';
import type { CartLine } from '../types/marketplace';

type UseCheckoutOptions = {
  token: string;
  cart: CartLine[];
  deliveryAddress: string;
  deliveryNeighborhood: string;
  deliveryLatitude: number | null;
  deliveryLongitude: number | null;
  deliveryNotes: string;
  requireSession: () => Promise<boolean>;
  setCart: Dispatch<SetStateAction<CartLine[]>>;
  setError: Dispatch<SetStateAction<string>>;
  setNotice: Dispatch<SetStateAction<string>>;
};

export function useCheckout({
  token,
  cart,
  deliveryAddress,
  deliveryNeighborhood,
  deliveryLatitude,
  deliveryLongitude,
  deliveryNotes,
  requireSession,
  setCart,
  setError,
  setNotice,
}: UseCheckoutOptions) {
  const [submitting, setSubmitting] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [uncertainShop, setUncertainShop] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState('');

  useEffect(() => {
    setIdempotencyKey('');
    setUncertain(false);
    setUncertainShop('');
  }, [cart, deliveryAddress, deliveryNeighborhood, deliveryLatitude, deliveryLongitude, deliveryNotes]);

  const checkout = async () => {
    if (!token || submitting || uncertain || !cart.length || deliveryAddress.trim().length < 5) return;
    if (!await requireSession()) return;
    setSubmitting(true);
    setError('');
    setNotice('');
    const key = idempotencyKey || (typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `checkout-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    setIdempotencyKey(key);
    try {
      const payload = buildCheckoutPayload(cart, {
        deliveryAddress, deliveryNeighborhood, deliveryLatitude, deliveryLongitude, deliveryNotes,
      }, key);
      await request('/orders/checkout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      });
      setCart([]);
      setIdempotencyKey('');
      setUncertain(false);
      setUncertainShop('');
      setNotice('Commande enregistrée. Vos commandes par boutique partagent la même adresse de livraison. Consultez « Mes commandes » pour le suivi.');
    } catch (err) {
      if (!(err instanceof ApiError) || err.status >= 500) {
        setUncertain(true);
        setUncertainShop('votre panier');
        setError('Le résultat du checkout est incertain. Vérifiez « Mes commandes » avant de reprendre : la même clé de sécurité sera réutilisée pour éviter un doublon.');
      } else {
        setError(err instanceof Error ? err.message : 'Impossible de valider la commande.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return { checkout, submitting, uncertain, uncertainShop, setUncertain };
}
