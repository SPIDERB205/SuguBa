import type {Order} from './types/orders.types';

export default function OrderActionButtons({
  order,
  canChangeStatus,
  canCancel,
  busy,
  onStatus,
  onCancelRequest,
}: {
  order: Order;
  canChangeStatus: boolean;
  canCancel: boolean;
  busy: boolean;
  onStatus: (status: string) => void;
  onCancelRequest: () => void;
}) {
  const isCashOnDelivery = order.paymentMethod === 'CASH_ON_DELIVERY';
  const canConfirmPendingOrder = order.status === 'PENDING' && (Boolean(order.paidAt) || isCashOnDelivery);

  return (
    <div className="order-actions">
      {canChangeStatus && canConfirmPendingOrder && (
        <button
          className="primary-btn order-action"
          disabled={busy}
          onClick={() => onStatus('CONFIRMED')}
        >
          {isCashOnDelivery ? 'Confirmer la commande COD' : 'Confirmer la commande payée'}
        </button>
      )}
      {canChangeStatus && order.status === 'CONFIRMED' && order.driver && (
        <button
          className="primary-btn order-action"
          disabled={busy}
          onClick={() => onStatus('DELIVERING')}
        >
          Démarrer la livraison
        </button>
      )}
      {canCancel && !order.paidAt && !['CANCELLED', 'DELIVERED'].includes(order.status) && (
        <button
          className="danger-btn order-action"
          disabled={busy}
          onClick={onCancelRequest}
        >
          Annuler avec motif
        </button>
      )}
      {order.status === 'DELIVERED' && (
        <p className="order-note">
          Livraison confirmée par le processus sécurisé. Aucun code OTP n’est modifiable ici.
        </p>
      )}
    </div>
  );
}
