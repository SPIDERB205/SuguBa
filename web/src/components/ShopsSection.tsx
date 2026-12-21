import { useMemo, useState } from 'react';
import type { Page, Shop, View } from '../types/marketplace';
import { marketImages } from '../constants/marketplace';
import { money } from '../utils/marketplace';
import { Pagination } from './shared';

type ShopSort = 'name' | 'products' | 'followers';

type ShopsSectionProps = {
  view: View;
  shops: Page<Shop> | null;
  loading: boolean;
  error: string;
  search: string;
  neighborhood: string;
  verifiedOnly: boolean;
  onSearchChange: (value: string) => void;
  onNeighborhoodChange: (value: string) => void;
  onVerifiedOnlyChange: (value: boolean) => void;
  onRefresh: () => void;
  onOpenShop: (shopId: string) => void;
  onPageChange: (page: number) => void;
};

export default function ShopsSection({
  view,
  shops,
  loading,
  error,
  search,
  neighborhood,
  verifiedOnly,
  onSearchChange,
  onNeighborhoodChange,
  onVerifiedOnlyChange,
  onRefresh,
  onOpenShop,
  onPageChange,
}: ShopsSectionProps) {
  const [sort, setSort] = useState<ShopSort>('name');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const neighborhoods = useMemo(
    () => [...new Set((shops?.items ?? []).map((shop) => shop.neighborhood.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr')),
    [shops],
  );
  const visibleShops = useMemo(() => {
    const items = [...(shops?.items ?? [])];
    if (sort === 'products') return items.sort((a, b) => (b._count?.products ?? 0) - (a._count?.products ?? 0));
    if (sort === 'followers') return items.sort((a, b) => (b._count?.followers ?? 0) - (a._count?.followers ?? 0));
    return items.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }, [shops, sort]);
  const hasShopFilters = Boolean(search.trim() || neighborhood.trim() || verifiedOnly);

  if (view !== 'shops') return null;

  return (
    <main className="shops-discovery-page">
      <div className="market-breadcrumb"><span>Accueil</span><span aria-hidden="true">›</span><strong>Toutes les boutiques à Bamako</strong></div>
      <section className="shops-discovery-intro" aria-labelledby="shops-discovery-title">
        <div className="shops-discovery-heading">
          <div className="shops-discovery-copy">
            <h1 id="shops-discovery-title">Découvrez les boutiques locales à Bamako</h1>
            <p>Parcourez les commerces locaux et trouvez une boutique près de vous.</p>
          </div>
        </div>
        <nav className="shops-discovery-pills" aria-label="Raccourcis de boutiques et quartiers">
          <span className="shops-category-label">Explorer</span>
          <div className="shops-category-options">
            <button type="button" className={!neighborhood && !verifiedOnly ? 'active' : ''} onClick={() => { onNeighborhoodChange(''); onVerifiedOnlyChange(false); }}>
              Toutes les boutiques<span>{shops?.total ?? 0}</span>
            </button>
            <button type="button" className={verifiedOnly ? 'active' : ''} onClick={() => onVerifiedOnlyChange(!verifiedOnly)}>
              Vendeurs vérifiés
            </button>
            {neighborhoods.map((place) => (
              <button type="button" className={neighborhood === place ? 'active' : ''} key={place} onClick={() => onNeighborhoodChange(neighborhood === place ? '' : place)}>
                {place}
              </button>
            ))}
            {neighborhoods.length === 0 && <span className="market-category-empty">Aucun quartier disponible</span>}
          </div>
        </nav>
      </section>

      <button
        type="button"
        className="market-mobile-filter-toggle"
        aria-expanded={filtersOpen}
        aria-controls="shops-filter-panel"
        onClick={() => setFiltersOpen((open) => !open)}
      >
        {filtersOpen ? 'Masquer les filtres' : 'Afficher les filtres'}
      </button>
      <div className={`shops-discovery-layout${filtersOpen ? ' filters-open' : ''}`}>
        <aside id="shops-filter-panel" className="shops-discovery-filters" aria-label="Filtres des boutiques">
          <div className="market-filter-heading"><h2>Filtrer les boutiques</h2>
            <button type="button" onClick={() => { onNeighborhoodChange(''); onVerifiedOnlyChange(false); }}>Effacer</button>
          </div>
          <fieldset>
            <legend>Recherche par quartier</legend>
            <label className="market-text-filter">
              <span>Quartier (correspondance exacte)</span>
              <input type="text" maxLength={100} value={neighborhood} placeholder="Ex. Badalabougou" onChange={(event) => onNeighborhoodChange(event.target.value)} />
            </label>
            {neighborhoods.length > 0 && (
              <div className="shops-neighborhood-list">
                {neighborhoods.map((place) => (
                  <label key={place}>
                    <input type="radio" name="shops-neighborhood" checked={neighborhood === place} onChange={() => onNeighborhoodChange(place)} />
                    <span>{place}</span>
                  </label>
                ))}
              </div>
            )}
            {neighborhoods.length === 0 && <p className="market-filter-empty">Les quartiers apparaîtront ici lorsqu’ils seront renseignés.</p>}
          </fieldset>
          <hr />
          <fieldset>
            <legend>Vendeur</legend>
            <label className="market-filter-option">
              <input type="checkbox" checked={verifiedOnly} onChange={(event) => onVerifiedOnlyChange(event.target.checked)} />
              <span>Vendeur vérifié SuguBa</span>
            </label>
          </fieldset>
          <p className="shops-filter-note">Les boutiques sont classées alphabétiquement par le catalogue public. Les filtres appliqués ici correspondent aux options proposées par le serveur.</p>
        </aside>

        <section className="shops-discovery-results" aria-label="Boutiques disponibles">
          <div className="shops-results-toolbar">
            <div className="shops-results-count">
              <strong>{shops?.total ?? 0} boutique{shops?.total === 1 ? '' : 's'}</strong>
              <span>{verifiedOnly ? 'Vendeurs vérifiés' : 'dans le catalogue public'}</span>
            </div>
            <div className="shops-toolbar-controls">
              <button type="button" className="market-refresh-button" disabled={loading} onClick={onRefresh}>Actualiser</button>
              <label className="market-sort-label">Trier
                <select value={sort} onChange={(event) => setSort(event.target.value as ShopSort)}>
                  <option value="name">Nom (A à Z)</option>
                  <option value="products">Plus de produits</option>
                  <option value="followers">Plus d’abonnés</option>
                </select>
              </label>
            </div>
          </div>

          {loading && <p className="market-loading" role="status">Chargement des boutiques…</p>}
          {error && <p className="error" role="alert">{error}</p>}
          {!loading && !error && shops && (
            <>
              <div className="shops-discovery-grid">
                {shops.items.length === 0 ? (
                  <div className="market-empty-state market-empty-panel market-grid-empty" role="status">
                    <span className="market-empty-icon" aria-hidden="true">⌕</span>
                    <div className="market-empty-copy">
                      <h2>Aucune boutique à afficher</h2>
                      <p>{hasShopFilters
                        ? 'Essayez d’élargir votre recherche ou de modifier vos filtres.'
                        : 'Les boutiques publiques apparaîtront ici dès qu’elles seront disponibles.'}</p>
                    </div>
                    {hasShopFilters && (
                      <button
                        type="button"
                        className="market-empty-action"
                        onClick={() => {
                          onSearchChange('');
                          onNeighborhoodChange('');
                          onVerifiedOnlyChange(false);
                        }}
                      >
                        Effacer les filtres
                      </button>
                    )}
                  </div>
                ) : visibleShops.map((shop) => {
                  const rating = shop.ratingAverage;
                  const ratingCount = shop.ratingCount ?? 0;
                  const categories = shop.shop_categories ?? [];
                  return <article key={shop.id} className="shops-discovery-card">
                    <button type="button" className="shops-discovery-cover" onClick={() => onOpenShop(shop.id)} aria-label={`Visiter ${shop.name}`}>
                      <img src={shop.bannerUrl || shop.bannerUrls?.[0] || marketImages.market} alt="" loading="lazy" decoding="async" />
                      {shop.isVerified && <span className="shops-verified-badge"><span aria-hidden="true">✓</span> Vendeur vérifié SuguBa</span>}
                    </button>
                    <div className="shops-discovery-card-body">
                      <div className="shops-card-title-row">
                        {shop.logoUrl
                          ? <img className="shops-discovery-logo" src={shop.logoUrl} alt="" loading="lazy" decoding="async" />
                          : <span className="shops-discovery-logo shops-logo-fallback" aria-hidden="true">{shop.name.slice(0, 2).toUpperCase()}</span>}
                        <div>
                          <h2>{shop.name}</h2>
                          <p className="shops-card-location">{shop.neighborhood}{shop.region ? ` · ${shop.region}` : ''}</p>
                        </div>
                      </div>
                      <div className="shops-card-meta">
                        <span className="shops-card-rating">
                          <span aria-hidden="true">★</span>
                          {ratingCount > 0 && typeof rating === 'number'
                            ? <>{rating.toFixed(1)} ({ratingCount} avis)</>
                            : 'Pas encore d’avis'}
                        </span>
                        {shop.deliveryFee !== undefined && (
                          <span>{shop.deliveryFee === 0 ? 'Livraison gratuite' : `Livraison ${money(shop.deliveryFee)}`}</span>
                        )}
                      </div>
                      <p className="shops-card-description">{shop.description?.trim() || 'Découvrez les produits proposés par cette boutique locale.'}</p>
                      {(categories.length > 0 || (shop.promotionProductCount ?? 0) > 0) && (
                        <div className="shops-card-tags" aria-label="Catégories et offres">
                          {categories.slice(0, 2).map((category) => <span key={category.id}>{category.name}</span>)}
                          {(shop.promotionProductCount ?? 0) > 0 && <span className="shops-promotion-tag">Offres</span>}
                        </div>
                      )}
                      <div className="shops-card-stats">
                        {shop._count && <span><strong>{shop._count.products}</strong> produits</span>}
                        {shop._count && <span><strong>{shop._count.followers}</strong> abonnés</span>}
                      </div>
                      <button type="button" className="shops-visit-button" onClick={() => onOpenShop(shop.id)}>Visiter la boutique <span aria-hidden="true">→</span></button>
                    </div>
                  </article>
                })}
              </div>
              <Pagination page={shops.page} total={shops.total} pageSize={shops.pageSize} onChange={onPageChange} />
            </>
          )}
        </section>
      </div>
    </main>
  );
}
