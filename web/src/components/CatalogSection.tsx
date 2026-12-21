import { useState } from 'react';
import type { Category, Page, Product, Variant, View } from '../types/marketplace';
import { money } from '../utils/marketplace';
import { marketImages } from '../constants/marketplace';
import { Pagination } from './shared';

type CatalogSort = 'recommended' | 'newest' | 'name' | 'price_asc' | 'price_desc' | 'best_selling' | 'promotions';
type CatalogLayout = 'grid' | 'list';

type CatalogSectionProps = {
  view: View;
  products: Page<Product> | null;
  categories: Category[];
  loading: boolean;
  error: string;
  categoryId: string;
  minPrice: number;
  maxPrice: number | '';
  region: string;
  neighborhood: string;
  minRating: number | '';
  inStockOnly: boolean;
  sort: CatalogSort;
  selectedVariants: Record<string, string>;
  submitting: boolean;
  onCategoryChange: (id: string) => void;
  onResetFilters: () => void;
  onMinPriceChange: (value: number) => void;
  onMaxPriceChange: (value: number | '') => void;
  onRegionChange: (value: string) => void;
  onNeighborhoodChange: (value: string) => void;
  onMinRatingChange: (value: number | '') => void;
  onInStockChange: (value: boolean) => void;
  onSortChange: (value: CatalogSort) => void;
  onPageChange: (page: number) => void;
  onOpenProduct: (product: Product) => void;
  onOpenShop: (shopId: string) => void;
  onAddToCart: (product: Product, variant: Variant) => void;
};

export default function CatalogSection({
  view,
  products,
  categories,
  loading,
  error,
  categoryId,
  minPrice,
  maxPrice,
  region,
  neighborhood,
  minRating,
  inStockOnly,
  sort,
  selectedVariants,
  submitting,
  onCategoryChange,
  onResetFilters,
  onMinPriceChange,
  onMaxPriceChange,
  onRegionChange,
  onNeighborhoodChange,
  onMinRatingChange,
  onInStockChange,
  onSortChange,
  onPageChange,
  onOpenProduct,
  onOpenShop,
  onAddToCart,
}: CatalogSectionProps) {
  const [layout, setLayout] = useState<CatalogLayout>('grid');
  const [filtersOpen, setFiltersOpen] = useState(false);

  if (view !== 'catalog') return null;

  const promotedCount = products?.items.filter((product) => Boolean(product.promotion)).length ?? 0;
  const ratingOptions = [4, 3, 2];

  return (
    <main className="catalog-page market-catalog-page">
      <div className="market-breadcrumb"><span>Accueil</span><span aria-hidden="true">›</span><strong>Catalogue de produits</strong></div>
      <section className="catalog-heading market-catalog-heading">
        <div className="market-catalog-heading-copy">
          <h1>Catalogue SuguBa — Tout Bamako à portée de main</h1>
          <p>Découvrez les produits proposés par les boutiques locales et filtrez selon vos besoins.</p>
        </div>
        <div className="market-catalog-category-band">
          <div className="catalog-category-pills market-category-pills" aria-label="Catégories du catalogue">
            <button type="button" className={!categoryId ? 'active' : ''} onClick={() => onCategoryChange('')}>
              Tous les produits <span>{products?.total ?? 0}</span>
            </button>
            {categories.map((category) => (
              <button type="button" className={categoryId === category.id ? 'active' : ''} key={category.id} onClick={() => onCategoryChange(category.id)}>
                {category.name} <span>{category._count.products}</span>
              </button>
            ))}
            {categories.length === 0 && <span className="market-category-empty">Aucune catégorie disponible</span>}
          </div>
        </div>
      </section>

      <button
        type="button"
        className="market-mobile-filter-toggle"
        aria-expanded={filtersOpen}
        aria-controls="catalog-filter-panel"
        onClick={() => setFiltersOpen((open) => !open)}
      >
        {filtersOpen ? 'Masquer les filtres' : 'Afficher les filtres'}
      </button>
      <div className={`catalog-layout market-catalog-layout${filtersOpen ? ' filters-open' : ''}`}>
        <aside id="catalog-filter-panel" className="catalog-filters market-catalog-filters" aria-label="Filtres du catalogue">
          <div className="filter-heading">
            <h2>Affiner la recherche</h2>
            <button type="button" onClick={onResetFilters}>Réinitialiser</button>
          </div>
          <fieldset>
            <legend>Catégories</legend>
            <label>
              <input type="radio" name="catalog-category" checked={!categoryId} onChange={() => onCategoryChange('')} />
              <span>Toutes</span><small>{products?.total ?? 0}</small>
            </label>
            {categories.map((category) => (
              <label key={category.id}>
                <input type="radio" name="catalog-category" checked={categoryId === category.id} onChange={() => onCategoryChange(category.id)} />
                <span>{category.name}</span><small>{category._count.products}</small>
              </label>
            ))}
            {categories.length === 0 && <p className="market-filter-empty">Aucune catégorie disponible pour le moment.</p>}
          </fieldset>
          <hr />
          <fieldset>
            <legend>Prix (FCFA)</legend>
            <div className="market-price-fields">
              <label>Minimum
                <input type="number" min="0" max={maxPrice || undefined} step="1" inputMode="numeric" value={minPrice || ''} placeholder="Sans minimum" onChange={(event) => onMinPriceChange(event.target.value === '' ? 0 : Math.max(0, Number(event.target.value)))} />
              </label>
              <label>Maximum
                <input type="number" min={minPrice} max="100000000" step="1" inputMode="numeric" value={maxPrice} placeholder="Sans limite" onChange={(event) => onMaxPriceChange(event.target.value === '' ? '' : Math.max(minPrice, Number(event.target.value)))} />
              </label>
            </div>
          </fieldset>
          <hr />
          <fieldset>
            <legend>Boutiques et quartiers</legend>
            <label className="market-text-filter">Région
              <input type="text" maxLength={100} value={region} placeholder="Ex. Bamako" onChange={(event) => onRegionChange(event.target.value)} />
            </label>
            <label className="market-text-filter">Quartier
              <input type="text" maxLength={100} value={neighborhood} placeholder="Ex. Badalabougou" onChange={(event) => onNeighborhoodChange(event.target.value)} />
            </label>
          </fieldset>
          <hr />
          <fieldset>
            <legend>Disponibilité et offres</legend>
            <label>
              <input type="checkbox" checked={inStockOnly} onChange={(event) => onInStockChange(event.target.checked)} />
              <span>En stock uniquement</span>
            </label>
            <label>
              <input type="checkbox" checked={sort === 'promotions'} onChange={(event) => onSortChange(event.target.checked ? 'promotions' : 'recommended')} />
              <span>Promotions actives</span>
            </label>
          </fieldset>
          <hr />
          <fieldset>
            <legend>Évaluation (note d’un avis)</legend>
            <label>
              <input type="radio" name="catalog-rating" checked={minRating === ''} onChange={() => onMinRatingChange('')} />
              <span>Toutes les notes</span>
            </label>
            {ratingOptions.map((rating) => (
              <label key={rating}>
                <input type="radio" name="catalog-rating" checked={minRating === rating} onChange={() => onMinRatingChange(rating)} />
                <span><span className="market-rating-stars">{'★'.repeat(rating)}{'☆'.repeat(5 - rating)}</span> et plus dans un avis</span>
              </label>
            ))}
          </fieldset>
          <div className="catalog-benefits market-catalog-note">
            <strong>Achetez local, en confiance</strong>
            <p>Consultez les informations des boutiques et la disponibilité avant de commander.</p>
          </div>
        </aside>

        <section className="catalog-results market-catalog-results" aria-label="Résultats du catalogue">
          <div className="catalog-result-head market-catalog-result-head">
            <div><strong>{products?.total ?? 0} produits</strong><span> dans le catalogue</span></div>
            <div className="catalog-tools market-catalog-tools">
              <label>Trier par
                <select value={sort === 'promotions' ? 'recommended' : sort} onChange={(event) => onSortChange(event.target.value as CatalogSort)}>
                  <option value="recommended">Recommandés</option>
                  <option value="newest">Plus récents</option>
                  <option value="best_selling">Meilleures ventes</option>
                  <option value="name">Nom</option>
                  <option value="price_asc">Prix croissant</option>
                  <option value="price_desc">Prix décroissant</option>
                </select>
              </label>
              <div className="market-view-toggle" role="group" aria-label="Disposition des produits">
                <button type="button" className={layout === 'grid' ? 'active' : ''} aria-label="Afficher en grille" aria-pressed={layout === 'grid'} onClick={() => setLayout('grid')}>▦</button>
                <button type="button" className={layout === 'list' ? 'active' : ''} aria-label="Afficher en liste" aria-pressed={layout === 'list'} onClick={() => setLayout('list')}>☷</button>
              </div>
            </div>
          </div>
          {promotedCount > 0
            ? (
              <div className="market-promotion-banner" role="status">
                <strong>Promotions actives</strong>
                <span>{promotedCount} produit{promotedCount > 1 ? 's' : ''} avec une promotion sur cette page.</span>
              </div>
            )
            : (
              <div className="market-promotion-banner market-promotion-placeholder" role="note">
                <strong>Offres locales</strong>
                <span>Les promotions publiées par les boutiques apparaîtront ici.</span>
              </div>
            )}
          {categoryId && (
            <p className="selection-banner">Catégorie sélectionnée · {categories.find((category) => category.id === categoryId)?.name}
              <button type="button" onClick={() => onCategoryChange('')} aria-label="Effacer le filtre de catégorie">×</button>
            </p>
          )}
          {loading && <p className="market-loading" role="status">Chargement du catalogue…</p>}
          {error && <p className="error" role="alert">{error}</p>}
          {!loading && !error && products && (
            <>
              <div className={`catalog-product-grid market-product-grid ${layout === 'list' ? 'is-list' : ''}`}>
                {products.items.length === 0 ? (
                  <div className="market-empty-state market-empty-panel market-grid-empty" role="status">
                    <span className="market-empty-icon" aria-hidden="true">⌕</span>
                    <div className="market-empty-copy">
                      <h2>Aucun produit à afficher</h2>
                      <p>Les produits publics apparaîtront ici dès qu’ils seront disponibles. Vous pouvez aussi modifier vos filtres.</p>
                    </div>
                    <button type="button" className="market-empty-action" onClick={onResetFilters}>Réinitialiser les filtres</button>
                  </div>
                ) : products.items.map((product) => {
                  const available = product.variants.filter((variant) => variant.stockQty >= product.minOrderQty);
                  const selected = available.find((variant) => variant.id === selectedVariants[product.id]) ?? available[0];
                  const needsVariantChoice = available.length > 1 && !available.some((variant) => variant.id === selectedVariants[product.id]);
                  const promotion = product.promotion;
                  const promotionalPrice = promotion?.discountType === 'PERCENTAGE' && selected
                    ? Math.max(0, Number(selected.price) * (1 - Number(promotion.discountValue) / 100))
                    : null;
                  return (
                    <article key={product.id} className="catalog-product-card market-product-card">
                      <button type="button" className="catalog-product-image market-product-image" onClick={() => onOpenProduct(product)}>
                        <img src={product.images[0]?.url || marketImages.textile} alt={product.name} loading="lazy" decoding="async" />
                        {promotion && <span className="catalog-promo-badge">{promotion.discountType === 'PERCENTAGE' ? `-${Number(promotion.discountValue)}%` : `-${money(promotion.discountValue)}`}</span>}
                        <span className="catalog-product-category">{product.category?.name ?? product.shopCategory?.name ?? 'Catalogue'}</span>
                      </button>
                      <div className="market-product-copy">
                        <h3><button type="button" onClick={() => onOpenProduct(product)}>{product.name}</button></h3>
                        <button type="button" className="catalog-shop-link" onClick={() => onOpenShop(product.shopId)}>
                          {product.shop.name}{product.shop.isVerified ? <span className="market-verified-mark" aria-label="Boutique vérifiée">✓</span> : null}
                        </button>
                        <p className="catalog-stock">
                          {selected ? `${selected.stockQty} en stock` : 'Actuellement indisponible'}
                          {product.ratingCount > 0
                            ? <span> · <span className="market-rating-stars">★</span> {product.ratingAverage ?? '—'} ({product.ratingCount})</span>
                            : <span> · Pas encore d’avis</span>}
                        </p>
                        <div className="catalog-card-bottom market-product-bottom">
                          {promotionalPrice !== null
                            ? <div className="catalog-promo-pricing"><strong>{money(promotionalPrice)}</strong><del>{money(selected!.price)}</del></div>
                            : <strong>{selected ? money(selected.price) : 'Indisponible'}</strong>}
                          <button
                            type="button"
                            disabled={!selected || (submitting && !needsVariantChoice)}
                            onClick={() => {
                              if (needsVariantChoice) onOpenProduct(product);
                              else if (selected) onAddToCart(product, selected);
                            }}
                          >
                            {needsVariantChoice ? 'Choisir une option' : 'Ajouter au panier'}
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
              <Pagination page={products.page} total={products.total} pageSize={products.pageSize} onChange={onPageChange} />
            </>
          )}
        </section>
      </div>
    </main>
  );
}
