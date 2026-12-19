import type { Page, Shop, View } from '../types/marketplace';
import { Pagination } from './shared';

type ShopsSectionProps = {
  view: View;
  shops: Page<Shop> | null;
  loading: boolean;
  error: string;
  onRefresh: () => void;
  onOpenShop: (shopId: string) => void;
  onPageChange: (page: number) => void;
};

export default function ShopsSection({
  view,
  shops,
  loading,
  error,
  onRefresh,
  onOpenShop,
  onPageChange,
}: ShopsSectionProps) {
  if (view !== 'shops') return null;

  return (
    <main className="section-block">
      <div className="section-head">
        <div><p className="eyebrow">Boutiques</p><h3>Marchands disponibles</h3></div>
        <button type="button" disabled={loading} onClick={onRefresh}>Actualiser</button>
      </div>
      {loading && <p>Chargement des boutiques…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {!loading && !error && shops && (
        <>
          {shops.items.length === 0 && <p>Aucune boutique disponible pour le moment.</p>}
          <div className="shop-grid">
            {shops.items.map((shop) => (
              <article key={shop.id} className="shop-card">
                {shop.logoUrl ? <img className="shop-logo shop-logo-image" src={shop.logoUrl} alt={`Logo ${shop.name}`} loading="lazy" decoding="async" /> : <div className="shop-logo" aria-hidden="true">{shop.name.slice(0, 2).toUpperCase()}</div>}
                <div><h4>{shop.name}</h4><p>{shop.neighborhood}, {shop.region}</p>
                  {shop.isVerified && <p>Vérifiée</p>}
                  <button type="button" className="text-button" onClick={() => onOpenShop(shop.id)}>Voir la boutique</button></div>
              </article>
            ))}
          </div>
          <Pagination page={shops.page} total={shops.total} pageSize={shops.pageSize} onChange={onPageChange} />
        </>
      )}
    </main>
  );
}
