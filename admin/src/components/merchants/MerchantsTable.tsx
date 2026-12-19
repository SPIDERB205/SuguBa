import type { MerchantShop } from '../../types/merchants.types';
import MerchantActionButtons from './MerchantActionButtons';

export default function MerchantsTable({ shops, ownerNames, onView, onEdit, onDeactivate }: {
  shops: MerchantShop[];
  ownerNames: Record<string, string>;
  onView: (shop: MerchantShop) => void;
  onEdit: (shop: MerchantShop) => void;
  onDeactivate: (shop: MerchantShop) => void;
}) {
  return (
    <div className="table-wrap merchants-table-wrap">
      <table className="merchants-table">
        <thead>
          <tr>
            <th scope="col">Boutique</th>
            <th scope="col">Propriétaire</th>
            <th scope="col">Zone</th>
            <th scope="col">Vérification</th>
            <th scope="col">Publication</th>
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {shops.length === 0 ? (
            <tr><td colSpan={6}><div className="empty-state">Aucune boutique ne correspond à ces filtres.</div></td></tr>
          ) : shops.map((shop) => (
            <tr key={shop.id}>
              <td><strong>{shop.name}</strong><small className="cell-subtitle">{shop.slug}</small></td>
              <td>{ownerNames[shop.userId] ?? shop.userId.slice(0, 8)}</td>
              <td>{shop.region} / {shop.neighborhood}</td>
              <td><span className={`merchant-state ${shop.isVerified ? 'is-valid' : 'is-pending'}`}><i aria-hidden="true" />{shop.isVerified ? 'Vérifiée' : 'À vérifier'}</span></td>
              <td><span className={`merchant-state ${shop.isPublished ? 'is-published' : 'is-unpublished'}`}><i aria-hidden="true" />{shop.isPublished ? 'Publiée' : 'Non publiée'}</span></td>
              <td><MerchantActionButtons onView={() => onView(shop)} onEdit={() => onEdit(shop)} onDeactivate={() => onDeactivate(shop)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
