import type { Category, Page, Product, Variant, View } from '../types/marketplace';
import { money } from '../utils/marketplace';
import { marketImages } from '../constants/marketplace';
import { Pagination } from './shared';

type CatalogSort = 'recommended' | 'newest' | 'name' | 'price_asc' | 'price_desc' | 'promotions';

type CatalogSectionProps = {
  view: View;
  products: Page<Product> | null;
  categories: Category[];
  loading: boolean;
  error: string;
  categoryId: string;
  minPrice: number;
  maxPrice: number | '';
  inStockOnly: boolean;
  sort: CatalogSort;
  selectedVariants: Record<string, string>;
  submitting: boolean;
  onCategoryChange: (id: string) => void;
  onResetFilters: () => void;
  onMinPriceChange: (value: number) => void;
  onMaxPriceChange: (value: number | '') => void;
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
  inStockOnly,
  sort,
  selectedVariants,
  submitting,
  onCategoryChange,
  onResetFilters,
  onMinPriceChange,
  onMaxPriceChange,
  onInStockChange,
  onSortChange,
  onPageChange,
  onOpenProduct,
  onOpenShop,
  onAddToCart,
}: CatalogSectionProps) {
  if (view !== 'catalog') return null;

  return (
    <main className="catalog-page">
      <section className="catalog-heading">
        <span>TOUTES LES CATÉGORIES</span>
        <h1>Catalogue SuguBa — Tout Bamako à portée de main</h1>
        <p>Plus de {products?.total ?? 0} produits · Made in Mali · livraison rapide, paiement à la demande.</p>
      </section>
      <div className="catalog-category-pills">
        <button type="button" className={!categoryId ? 'active' : ''} onClick={() => onCategoryChange('')}>Tous les produits <span>{products?.total ?? 0}</span></button>
        {categories.map((category) => <button type="button" className={categoryId === category.id ? 'active' : ''} key={category.id} onClick={() => onCategoryChange(category.id)}>{category.name} <span>{category._count.products}</span></button>)}
      </div>
      <div className="catalog-layout">
        <aside className="catalog-filters">
          <div className="filter-heading"><h3>Affiner la recherche</h3><button type="button" onClick={onResetFilters}>Réinitialiser</button></div>
          <h4>Catégories</h4>
          <label><input type="radio" name="catalog-category" checked={!categoryId} onChange={() => onCategoryChange('')} /><span>Toutes</span><small>{products?.total ?? 0}</small></label>
          {categories.map((category) => <label key={category.id}><input type="radio" name="catalog-category" checked={categoryId === category.id} onChange={() => onCategoryChange(category.id)} /><span>{category.name}</span><small>{category._count.products}</small></label>)}
          <hr />
          <h4>Prix (FCFA)</h4>
          <label className="price-input-label">Minimum<input type="number" min="0" max={maxPrice || undefined} step="1" inputMode="numeric" value={minPrice || ''} placeholder="Aucun minimum" onChange={(event) => onMinPriceChange(event.target.value === '' ? 0 : Math.max(0, Number(event.target.value)))} /></label>
          <label className="price-input-label">Maximum<input type="number" min={minPrice} max="100000000" step="1" inputMode="numeric" value={maxPrice} placeholder="Sans limite" onChange={(event) => onMaxPriceChange(event.target.value === '' ? '' : Math.min(100000000, Math.max(minPrice, Number(event.target.value))))} /></label>
          <hr />
          <h4>Disponibilité</h4>
          <label><input type="checkbox" checked={inStockOnly} onChange={(event) => onInStockChange(event.target.checked)} /><span>En stock uniquement</span></label>
          <div className="catalog-benefits"><strong>Achetez local, recevez vite</strong><p>Paiement à la livraison, boutiques vérifiées et sélection d’artisans maliens.</p></div>
        </aside>
        <section className="catalog-results">
          <div className="catalog-result-head"><div><strong>{products?.total ?? 0} produits</strong><span> trouvés à Bamako</span></div><div className="catalog-tools"><label>Trier par : <select value={sort} onChange={(event) => onSortChange(event.target.value as CatalogSort)}><option value="recommended">Recommandés</option><option value="newest">Plus récents</option><option value="name">Nom</option><option value="price_asc">Prix croissant</option><option value="price_desc">Prix décroissant</option><option value="promotions">En promotion</option></select></label><span className="view-toggle">▦</span><span className="view-toggle active">☷</span></div></div>
          {categoryId && <p className="selection-banner">Catégorie sélectionnée · {categories.find((category) => category.id === categoryId)?.name} <button type="button" onClick={() => onCategoryChange('')}>×</button></p>}
          {loading && <p>Chargement du catalogue…</p>}
          {error && <p className="error" role="alert">{error}</p>}
          {!loading && !error && products && (
            <>
              {products.items.length === 0 && <p className="empty-state">Aucun produit ne correspond à ces critères.</p>}
              <div className="catalog-product-grid">
                {products.items.map((product) => {
                  const available = product.variants.filter((variant) => variant.stockQty >= product.minOrderQty);
                  const selected = available.find((variant) => variant.id === selectedVariants[product.id]) ?? available[0];
                  return (
                    <article key={product.id} className="catalog-product-card">
                      <button type="button" className="catalog-product-image" onClick={() => onOpenProduct(product)}>
                        <img src={product.images[0]?.url || marketImages.textile} alt={product.name} loading="lazy" decoding="async" />
                        {product.promotion && <span className="catalog-promo-badge">{product.promotion.discountType === 'PERCENTAGE' ? `-${Number(product.promotion.discountValue)}%` : `-${money(product.promotion.discountValue)}`}</span>}
                        <span className="catalog-product-category">{product.category?.name ?? product.shopCategory?.name ?? 'Catalogue'}</span>
                      </button>
                      <h4><button type="button" onClick={() => onOpenProduct(product)}>{product.name}</button></h4>
                      <button type="button" className="catalog-shop-link" onClick={() => onOpenShop(product.shopId)}>{product.shop.name} {product.shop.isVerified ? '●' : ''}</button>
                      <p className="catalog-stock">{selected ? `${selected.stockQty} en stock` : 'Actuellement indisponible'}{product.ratingCount > 0 && <span> · ★ {product.ratingAverage} ({product.ratingCount})</span>}</p>
                      <div className="catalog-card-bottom">{selected && product.promotion?.discountType === 'PERCENTAGE' && Number(product.promotion.discountValue) > 0 ? <div className="catalog-promo-pricing"><strong>{money(Number(selected.price) * (1 - Number(product.promotion.discountValue) / 100))}</strong><del>{money(selected.price)}</del></div> : <strong>{selected ? money(selected.price) : 'Indisponible'}</strong>}<button type="button" disabled={!selected || submitting} onClick={() => selected && onAddToCart(product, selected)}>Ajouter au panier</button></div>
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
