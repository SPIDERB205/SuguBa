import { useEffect, useMemo, useState } from 'react';
import type { Product, Page, Shop, View, Variant } from '../types/marketplace';
import { money } from '../utils/marketplace';
import { marketImages } from '../constants/marketplace';
import { Pagination } from './shared';

type Props = {
  view: View;
  shop: Shop | null;
  products: Page<Product> | null;
  loading: boolean;
  error: string;
  followed: Set<string>;
  categoryId: string;
  search: string;
  productSort: string;
  onProductSortChange: (sort: string) => void;
  onHome: () => void;
  onShops: () => void;
  onFollow: (shopId: string) => void;
  onContact: (shopId: string) => void;
  onCategoryChange: (id: string) => void;
  onSearchChange: (value: string) => void;
  onPageChange: (page: number) => void;
  onOpenProduct: (product: Product) => void;
  onAddToCart: (product: Product, variant: Variant) => void;
};


const SHOP_DAYS = [
  ['monday', 'Lun'], ['tuesday', 'Mar'], ['wednesday', 'Mer'],
  ['thursday', 'Jeu'], ['friday', 'Ven'], ['saturday', 'Sam'], ['sunday', 'Dim'],
] as const;

const API_BASE_URL = (import.meta as ImportMeta & { env?: Record<string, string> }).env
  ?.VITE_API_BASE_URL ?? 'http://localhost:3000/api/v1';

function resolveShopMediaUrl(value: string): string {
  // Some legacy records stored Markdown links instead of their raw href.
  const markdownLink = value.trim().match(/^\[(.*?)\]\((https?:\/\/.*?)\)$/i);
  if (markdownLink) value = markdownLink[2];
  const rawUrl = value.trim();
  if (!rawUrl) return '';
  if (/^(data:|blob:)/i.test(rawUrl)) return rawUrl;

  try {
    // VITE_API_BASE_URL may be absolute (production) or relative (for example /api/v1).
    // Resolve both forms against the current Web origin before building media URLs.
    const configuredApi = new URL(API_BASE_URL, window.location.origin);
    const parsed = new URL(rawUrl, configuredApi.origin);

    // Old uploads can contain localhost even when the Web app is opened from another device.
    // In that case, use the API host configured for this Web deployment.
    if (['localhost', '127.0.0.1', '0.0.0.0'].includes(parsed.hostname)) {
      parsed.protocol = configuredApi.protocol;
      parsed.host = configuredApi.host;
    }

    // Uploaded files are served by Nest at /uploads, not under the /api/v1 prefix.
    parsed.pathname = parsed.pathname.replace(/^\/api\/v1(?=\/uploads\/)/, '');
    return parsed.toString();
  } catch {
    // Keep relative paths usable instead of returning an invalid/empty URL.
    return rawUrl.startsWith('/') ? new URL(rawUrl, window.location.origin).toString() : rawUrl;
  }
}


type PublicDayHours = { closed?: boolean; intervals?: Array<{ open: string; close: string }> };

function formatShopHours(weeklyHours?: Record<string, PublicDayHours> | null, fallback?: string | null): string {
  if (!weeklyHours) return fallback?.trim() || 'Horaires non renseignés';
  const entries = SHOP_DAYS.map(([key, label], index) => {
    const hours = weeklyHours[key];
    if (!hours) return { key, label, index, value: 'Non défini' };
    if (hours.closed) return { key, label, index, value: 'Fermé' };
    const intervals = hours.intervals ?? [];
    const value = intervals.length
      ? intervals.map(({ open, close }) => `${open.replace(':', 'h')}–${close.replace(':', 'h')}`).join(' / ')
      : 'Non défini';
    return { key, label, index, value };
  }).filter((day) => day.value !== 'Non défini');

  if (!entries.length) return 'Horaires non renseignés';
  const groups: Array<{ start: string; end: string; value: string; startIndex: number; endIndex: number }> = [];
  for (const day of entries) {
    const last = groups[groups.length - 1];
    if (last && last.value === day.value && last.endIndex === day.index - 1) {
      last.end = day.label;
      last.endIndex = day.index;
    } else {
      groups.push({ start: day.label, end: day.label, value: day.value, startIndex: day.index, endIndex: day.index });
    }
  }
  return groups.map((group) => {
    const days = group.startIndex === group.endIndex ? group.start : `${group.start}-${group.end}`;
    return `${days}: ${group.value}`;
  }).join(' · ');
}

const productPrice = (product: Product) => {
  const prices = product.variants.map((variant) => Number(variant.price)).filter(Number.isFinite);
  return prices.length ? Math.min(...prices) : 0;
};

const productPromotionPercent = (product: Product, promotions: NonNullable<Shop['promotions']>) => {
  const applicable = promotions.filter((promotion) =>
    promotion.discountType === 'PERCENTAGE' &&
    (promotion.productIds.length === 0 || promotion.productIds.includes(product.id)),
  );
  return applicable.reduce((best, promotion) => Math.max(best, Number(promotion.discountValue)), 0);
};

const formatProductCount = (count: number) => count.toLocaleString('fr-FR');

export default function ShopDetailSection({
  view, shop, products, loading, error, followed, categoryId, search, productSort, onProductSortChange,
  onHome, onShops, onFollow, onContact, onCategoryChange, onSearchChange,
  onPageChange, onOpenProduct, onAddToCart,
}: Props) {
  const [minimumPrice, setMinimumPrice] = useState('');
  const [maximumPrice, setMaximumPrice] = useState('');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [minimumRating, setMinimumRating] = useState(0);
  const [sortOrder, setSortOrder] = useState('server');
  const [activeTab, setActiveTab] = useState('all');
  const bannerImages = (shop?.bannerUrls?.length ? shop.bannerUrls : shop?.bannerUrl ? [shop.bannerUrl] : []).map(resolveShopMediaUrl).filter(Boolean);
  const [activeBanner, setActiveBanner] = useState(0);
  useEffect(() => {
    setActiveBanner(0);
    if (bannerImages.length < 2) return;
    const timer = window.setInterval(() => {
      setActiveBanner((current) => (current + 1) % bannerImages.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [shop?.id, bannerImages.length]);

  const visibleProducts = useMemo(() => {
    if (!products) return [];
    const filtered = products.items.filter((product) => {
      const price = productPrice(product);
      const available = product.variants.some((variant) => variant.stockQty > 0);
      const rating = product.ratingAverage ?? 0;
      const aboveMinimum = minimumPrice === '' || price >= Number(minimumPrice);
      const belowMaximum = maximumPrice === '' || price <= Number(maximumPrice);
      return aboveMinimum && belowMaximum && (!inStockOnly || available) && rating >= minimumRating;
    });
    return [...filtered].sort((a, b) => {
      if (sortOrder === 'server') return 0;
      if (sortOrder === 'price-asc') return productPrice(a) - productPrice(b);
      if (sortOrder === 'price-desc') return productPrice(b) - productPrice(a);
      if (sortOrder === 'rating') return (b.ratingAverage ?? 0) - (a.ratingAverage ?? 0);
      return b.ratingCount - a.ratingCount;
    });
  }, [products, minimumPrice, maximumPrice, inStockOnly, minimumRating, sortOrder]);
  const promotions = shop?.promotions ?? [];
  const allProductsCount = shop?._count?.products ?? products?.total ?? 0;
  const newProductsCount = shop?.newProductsCount ?? 0;
  const promotionProductsCount = shop?.promotionProductCount ?? 0;
  const sectionTitle = activeTab === 'new' ? 'Nouveautés' : activeTab === 'promotions' ? 'Promotions' : activeTab === 'best' ? 'Meilleures ventes' : 'Tous les produits';

  if (view !== 'shop') return null;

  return (
    <main className="shop-detail-page">
      <div className="breadcrumb"><button type="button" onClick={onHome}>Accueil</button><span>›</span><button type="button" onClick={onShops}>Boutiques</button><span>›</span><strong>{shop?.name || 'Boutique'}</strong></div>
      {loading && <p>Chargement de la boutique…</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {!loading && !error && shop && products && (
        <>
          <section className="shop-cover" aria-label={`Présentation de ${shop.name}`}>
            <div className={`shop-cover-image${bannerImages.length ? ' has-banner' : ''}`}>
              {bannerImages.length > 0 && <img key={bannerImages[activeBanner]} className="shop-cover-photo" src={bannerImages[activeBanner]} alt={`Bannière de ${shop.name}`} onLoad={(event) => { event.currentTarget.style.display = 'block'; }} onError={(event) => { event.currentTarget.style.display = 'none'; }} />}
            </div>
            <div className="shop-profile-card">
              <img className="shop-cover-logo" src={shop.logoUrl || marketImages.textile} alt={`Logo ${shop.name}`} />
              <div className="shop-profile-info">
                <h1>{shop.name} {shop.isVerified && <span className="shop-verified">● Boutique vérifiée</span>}</h1>
                <div className="shop-profile-tags"><span>{shop.region}</span><span>{shop.neighborhood}</span></div>
                <p>{shop.description || 'Découvrez les produits proposés par cette boutique locale.'}</p>
                <p className="shop-hours-summary">{formatShopHours(shop.weeklyHours, shop.openingHours)}</p>
              </div>
              <div className="shop-banner-actions">
                <button type="button" className="shop-follow-button" onClick={() => onFollow(shop.id)}>{followed.has(shop.id) ? '✓ Boutique suivie' : '+ Suivre la boutique'}</button>
                <button type="button" className="shop-contact-button" onClick={() => onContact(shop.id)}>Discuter avec le vendeur</button>
              </div>
              <div className="shop-stats">
                <span><b>{shop._count?.products ?? products.total}</b> Produits</span>
                <span><b>{shop._count?.followers ?? 0}</b> Abonnés</span>
                <span><b>{shop.shop_categories?.length ?? 0}</b> Catégories</span>
                <span><b>{shop.isVerified ? 'Vérifiée' : 'Active'}</b> Boutique</span>
              </div>
            </div>
          </section>
          <nav className="shop-section-nav" aria-label="Navigation de la boutique">
            <button type="button" className={activeTab === 'all' ? 'active' : ''} onClick={() => { setActiveTab('all'); onProductSortChange('recommended'); document.getElementById('shop-products')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>Tous les produits <span className="shop-nav-count">{formatProductCount(allProductsCount)}</span></button>
            <button type="button" className={activeTab === 'new' ? 'active' : ''} onClick={() => { setActiveTab('new'); onProductSortChange('newest'); document.getElementById('shop-products')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>Nouveautés <span className="shop-nav-count">{formatProductCount(newProductsCount)}</span></button>
            <button type="button" className={activeTab === 'promotions' ? 'active' : ''} onClick={() => { setActiveTab('promotions'); onProductSortChange('promotions'); document.getElementById('shop-products')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>Promotions <span className="shop-nav-count">{formatProductCount(promotionProductsCount)}</span></button>
            <button type="button" className={activeTab === 'best' ? 'active' : ''} onClick={() => { setActiveTab('best'); onProductSortChange('best_selling'); document.getElementById('shop-products')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>Meilleures ventes</button>
            <button type="button" className={activeTab === 'reviews' ? 'active' : ''} onClick={() => { setActiveTab('reviews'); document.getElementById('shop-reviews')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>Avis clients</button>
            <button type="button" className={activeTab === 'about' ? 'active' : ''} onClick={() => { setActiveTab('about'); document.getElementById('shop-about')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>À propos</button>
            <button type="button" className={activeTab === 'contact' ? 'active' : ''} onClick={() => { setActiveTab('contact'); document.getElementById('shop-contact')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>Contact</button>
          </nav>
          {!['reviews', 'about', 'contact'].includes(activeTab) && (
          <div className="shop-content-grid">
            <aside className="shop-filters" aria-label="Filtres des produits">
              <div className="shop-filter-heading"><h3>Catégories de la boutique</h3><button type="button" onClick={() => onCategoryChange('')}>Réinitialiser</button></div>
              <label><input type="radio" name="shop-category" checked={!categoryId} onChange={() => onCategoryChange('')} /> <span className="shop-filter-name">Tout</span><small>{shop._count?.products ?? products.total}</small></label>
              {(shop.shop_categories?.length ? shop.shop_categories.map((category) => ({ id: category.id, name: category.name, count: category._count.products })) : Array.from(new Map(products.items.flatMap((product) => product.category ? [[product.category.id, { id: product.category.id, name: product.category.name, count: products.items.filter((item) => item.category?.id === product.category?.id).length }]] : [])).values())).map((category) => <label key={category.id}><input type="radio" name="shop-category" checked={categoryId === category.id} onChange={() => onCategoryChange(category.id)} /><span className="shop-filter-name">{category.name}</span><small>{category.count}</small></label>)}
              <hr />
              <h3>Filtres</h3>
              <div className="shop-price-fields">
                <label>Prix minimum (FCFA)<input type="number" min="0" step="1" inputMode="numeric" placeholder="Min" value={minimumPrice} onChange={(event) => setMinimumPrice(event.target.value)} /></label>
                <label>Prix maximum (FCFA)<input type="number" min="0" step="1" inputMode="numeric" placeholder="Max" value={maximumPrice} onChange={(event) => setMaximumPrice(event.target.value)} /></label>
                {(minimumPrice !== '' || maximumPrice !== '') && <button type="button" className="shop-clear-rating" onClick={() => { setMinimumPrice(''); setMaximumPrice(''); }}>Effacer le prix</button>}
              </div>
              <hr />
              <h3>Disponibilité</h3>
              <label className="shop-filter-option"><input type="checkbox" checked={inStockOnly} onChange={(event) => setInStockOnly(event.target.checked)} /><span className="shop-filter-name">En stock</span></label>
              <hr />
              <h3>Évaluation</h3>
              {[4, 3, 2].map((rating) => <label className="shop-filter-option" key={rating}><input type="radio" name="shop-rating" checked={minimumRating === rating} onChange={() => setMinimumRating(rating)} /><span className="shop-filter-name shop-rating-stars">{'★'.repeat(rating)}{'☆'.repeat(5-rating)} <small>& et plus</small></span></label>)}
              {minimumRating > 0 && <button className="shop-clear-rating" type="button" onClick={() => setMinimumRating(0)}>Effacer l’évaluation</button>}
              <div className="shop-filter-note"><strong>Un achat en toute confiance</strong><p>Consultez les informations du vendeur et la disponibilité avant de commander.</p></div>
            </aside>
            <section className="shop-products-panel" id="shop-products">
              <div className="shop-products-head">
                <h2>{sectionTitle} <span>({formatProductCount(products.total)} produit{products.total > 1 ? 's' : ''})</span></h2>
                <div className="shop-products-tools">
                  <label className="shop-sort-label">Trier par
                    <select value={sortOrder} onChange={(event) => setSortOrder(event.target.value)}>
                      <option value="server">Ordre de la rubrique</option>
                      <option value="popular">Les plus populaires</option>
                      <option value="price-asc">Prix croissant</option>
                      <option value="price-desc">Prix décroissant</option>
                      <option value="rating">Meilleures évaluations</option>
                    </select>
                  </label>
                  <label className="shop-product-search"><span aria-hidden="true">⌕</span><input aria-label="Rechercher un produit dans la boutique" placeholder="Rechercher un article…" value={search} onChange={(event) => onSearchChange(event.target.value)} /></label>
                </div>
              </div>
              {visibleProducts.length === 0 && <p className="shop-empty-products">{activeTab === 'promotions' ? 'Aucune promotion active pour le moment.' : activeTab === 'new' ? 'Aucune nouveauté sur les 30 derniers jours.' : 'Aucun produit ne correspond à ces filtres.'}</p>}
              <div className="shop-catalog-grid">
                {visibleProducts.map((product) => {
                  const availableVariants = product.variants.filter((variant) => variant.stockQty >= product.minOrderQty);
                  const variant = availableVariants[0];
                  const promotionPercent = productPromotionPercent(product, promotions);
                  return (
                    <article className="shop-product-card" key={product.id}>
                      <button type="button" className="shop-product-image" onClick={() => onOpenProduct(product)}>
                        <img src={product.images[0]?.url || marketImages.textile} alt={product.name} />
                        {promotionPercent > 0 && <span className="shop-promo-badge">-{promotionPercent}%</span>}
                        {product.createdAt && Date.now() - new Date(product.createdAt).getTime() <= 30 * 24 * 60 * 60 * 1000 && <span className="product-badge">Nouveau</span>}
                      </button>
                      <h4>{product.name}</h4>
                      <p className="shop-product-rating"><span aria-label={`Note ${product.ratingAverage ?? 0} sur 5`}>★ {product.ratingAverage?.toFixed(1) ?? '—'}</span> <small>({product.ratingCount})</small></p>
                      {variant && promotionPercent > 0 ? (
                        <div className="shop-product-pricing">
                          <strong>{money(Number(variant.price) * (1 - promotionPercent / 100))}</strong>
                          <del>{money(variant.price)}</del>
                        </div>
                      ) : <strong>{variant ? money(variant.price) : 'Indisponible'}</strong>}
                      <button
                        type="button"
                        className="add-small"
                        onClick={() => availableVariants.length > 1 ? onOpenProduct(product) : variant && onAddToCart(product, variant)}
                        disabled={!variant}
                      >
                        {availableVariants.length > 1 ? 'Choisir une option' : 'Ajouter'}
                      </button>
                    </article>
                  );
                })}
              </div>
              <Pagination page={products.page} total={products.total} pageSize={products.pageSize} onChange={onPageChange} />
            </section>
          </div>
          )}
          {activeTab === 'reviews' && <section className="shop-information-section" id="shop-reviews">
            <div className="shop-information-heading"><div><span>LA COMMUNAUTÉ</span><h2>Avis clients</h2></div><strong>{shop.ratingAverage != null ? `★ ${shop.ratingAverage.toFixed(1)} / 5` : 'Pas encore notée'} <small>({shop.ratingCount ?? 0} avis)</small></strong></div>
            {shop.reviews?.length ? <div className="shop-reviews-list">{shop.reviews.map((review) => <article className="shop-review-card" key={review.id}><div><strong>{review.user.name}</strong><span>{'★'.repeat(review.rating)}{'☆'.repeat(5-review.rating)}</span></div><small>À propos de : {review.product.name} · {new Date(review.updatedAt).toLocaleDateString('fr-FR')}</small><p>{review.comment || 'Aucun commentaire.'}</p></article>)}</div> : <p className="shop-information-empty">Cette boutique n’a pas encore reçu d’avis clients.</p>}
          </section>}
          {activeTab === 'about' && <section className="shop-information-section" id="shop-about">
            <div className="shop-information-heading"><div><span>DÉCOUVRIR</span><h2>À propos de {shop.name}</h2></div></div>
            <p>{shop.description || 'Le vendeur n’a pas encore ajouté de présentation.'}</p>
            {shop.returnPolicy && <div className="shop-policy"><strong>Politique de retour</strong><p>{shop.returnPolicy}</p></div>}
            <div className="shop-about-meta"><span><strong>Localisation</strong>{[shop.neighborhood, shop.region].filter(Boolean).join(', ') || 'Non renseignée'}</span><span><strong>Horaires</strong>{shop.weeklyHours ? 'Voir le planning hebdomadaire' : 'Non renseignés'}</span><span><strong>Livraison</strong>{shop.deliveryFee != null ? `${money(shop.deliveryFee)} de frais` : 'À confirmer auprès du vendeur'}</span></div>
          </section>}
          {activeTab === 'contact' && <section className="shop-information-section" id="shop-contact">
            <div className="shop-information-heading"><div><span>ÉCHANGER AVEC LE VENDEUR</span><h2>Contact</h2></div></div>
            <div className="shop-contact-details"><span><strong>Téléphone</strong>{shop.shopPhone || 'Non renseigné'}</span><span><strong>WhatsApp</strong>{shop.whatsappPhone || 'Non renseigné'}</span><button type="button" className="shop-contact-button" onClick={() => onContact(shop.id)}>Discuter avec le vendeur</button></div>
          </section>}
        </>
      )}
    </main>
  );
}
