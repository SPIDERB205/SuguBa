import type { Claim } from '../../types/claims.types';
import ClaimStatusBadge from './ClaimStatusBadge';

const categoryLabels: Record<Claim['category'], string> = {
  ORDER: 'Commande', PAYMENT: 'Paiement', DELIVERY: 'Livraison', PRODUCT: 'Produit', OTHER: 'Autre',
};
const priorityLabels: Record<Claim['priority'], string> = {
  LOW: 'Faible', NORMAL: 'Normale', HIGH: 'Élevée', URGENT: 'Urgente',
};

export default function ClaimDetails({ claim }: { claim: Claim }) {
  return <div className="claim-record-details">
    <div className="claim-record-heading"><div><span>Réclamation</span><h4>{claim.subject}</h4><small>Créée le {new Date(claim.createdAt).toLocaleString('fr-FR')}</small></div><ClaimStatusBadge status={claim.status}/></div>
    <dl className="detail-grid">
      <dt>Client</dt><dd>{claim.customer?.name ?? claim.customerId}</dd>
      <dt>Contact</dt><dd>{claim.customer?.phone || claim.customer?.email || '—'}</dd>
      <dt>Commande</dt><dd>{claim.order ? `#${claim.order.id.slice(0, 8)} · ${claim.order.status}` : claim.orderId || '—'}</dd>
      <dt>Catégorie</dt><dd>{categoryLabels[claim.category]}</dd>
      <dt>Priorité</dt><dd>{priorityLabels[claim.priority]}</dd>
      <dt>Responsable</dt><dd>{claim.assignedTo?.name ?? 'Non attribuée'}</dd>
      <dt>Description</dt><dd className="claim-description">{claim.description}</dd>
      {claim.resolution && <><dt>Résolution / motif</dt><dd className="claim-description">{claim.resolution}</dd></>}
      <dt>Dernière mise à jour</dt><dd>{new Date(claim.updatedAt).toLocaleString('fr-FR')}</dd>
    </dl>
  </div>;
}
