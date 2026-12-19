import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { ApiError, request } from '../services/api/client';
import { buildCheckoutPayload } from '../utils/checkout';
import type { CartLine } from '../types/marketplace';

export type CheckoutPaymentProvider = 'ORANGE_MONEY' | 'MOOV_MONEY' | 'WAVE';
export type PaymentOperator = { code: CheckoutPaymentProvider; label: string; phone: string; holderName: string; enabled: boolean };
export type PaymentStep = { groupId: string; amount: number | string; operator: PaymentOperator; instructions: string };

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
  const [paymentOperators, setPaymentOperators] = useState<PaymentOperator[]>([]);
  const [paymentInstructions, setPaymentInstructions] = useState('');
  const [paymentStep, setPaymentStep] = useState<PaymentStep | null>(null);
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    void request<{ operators: PaymentOperator[]; instructions: string }>('/payment-instructions/public')
      .then((result) => { if (active) { setPaymentOperators(result.operators); setPaymentInstructions(result.instructions); } })
      .catch(() => { if (active) setPaymentOperators([]); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    setIdempotencyKey('');
    setUncertain(false);
    setUncertainShop('');
  }, [cart, deliveryAddress, deliveryNeighborhood, deliveryLatitude, deliveryLongitude, deliveryNotes]);

  const checkout = async (paymentMethod: 'CASH_ON_DELIVERY' | 'MOBILE_MONEY', provider?: CheckoutPaymentProvider) => {
    const hasGps = deliveryLatitude !== null && deliveryLongitude !== null;
    if (!token || submitting || uncertain || !cart.length || (!hasGps && deliveryAddress.trim().length < 5)) return;
    const selectedOperator = provider ? paymentOperators.find((item) => item.code === provider) : undefined;
    if (paymentMethod === 'MOBILE_MONEY' && (!selectedOperator?.enabled || !selectedOperator.phone)) {
      setError('Cet opérateur Mobile Money n’est pas encore configuré. Choisissez un autre moyen de paiement ou contactez l’administration.');
      return;
    }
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
      }, key, paymentMethod);
      const created = await request<{ id: string; totalAmount: number | string }>('/orders/checkout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      });
      setCart([]);
      if (paymentMethod === 'MOBILE_MONEY' && selectedOperator) {
        setPaymentStep({ groupId: created.id, amount: created.totalAmount, operator: selectedOperator, instructions: paymentInstructions });
        setNotice('Commande créée. Effectuez le transfert Mobile Money puis envoyez la preuve de paiement ci-dessous.');
      } else {
        setPaymentStep(null);
        setNotice('Commande enregistrée. Le paiement en espèces sera effectué au livreur à la livraison. Consultez « Mes commandes » pour le suivi.');
      }
      setIdempotencyKey('');
      setUncertain(false);
      setUncertainShop('');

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

  const submitManualPayment = async (input: { payerPhone: string; transactionReference: string; proof: File }) => {
    if (!token || !paymentStep || paymentSubmitting) return;
    setPaymentSubmitting(true);
    setError('');
    const form = new FormData();
    form.append('provider', paymentStep.operator.code);
    form.append('payerPhone', input.payerPhone);
    form.append('transactionReference', input.transactionReference);
    form.append('idempotencyKey', typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : 'manual-' + Date.now() + '-' + Math.random().toString(36).slice(2));
    form.append('proof', input.proof);
    try {
      await request('/payments/manual/group/' + paymentStep.groupId, {
        method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form,
      });
      setPaymentStep(null);
      setNotice('Preuve envoyée. Votre paiement est en attente de vérification par SuguBa.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible d’envoyer la preuve de paiement.');
    } finally {
      setPaymentSubmitting(false);
    }
  };

  return { checkout, submitting, uncertain, uncertainShop, setUncertain, paymentOperators, paymentStep, paymentSubmitting, submitManualPayment };
}
