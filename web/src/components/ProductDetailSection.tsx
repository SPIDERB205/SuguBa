import type { Page, Product, Variant, View } from '../types/marketplace';
import { marketImages } from '../constants/marketplace';
import { lineTotal, money, variantLabel } from '../utils/marketplace';

type ProductDetailSectionProps = {
  view: View;
  product: Product | null;
  products: Page<Product> | null;
  selectedVariants: Record<string, string>;
  followedShops: Set<string>;
  submitting: boolean;
  detailQuantity: number;
  onViewHome: () => void;
  onViewCatalog: () => void;
  onFollowShop: (shopId: string) => void;
  onContactShop: (shopId: string) => void;
  onFavorite: (productId: string) => void;
  onVariantChange: (productId: string, variantId: string) => void;
  onQuantityChange: (quantity: number) => void;
  onAddToCart: (product: Product, variant: Variant, quantity: number) => void;
  onBuyNow: (product: Product, variant: Variant, quantity: number) => void;
  onOpenRelatedProduct: (product: Product) => void;
};

export default function ProductDetailSection({
  view,
  product,
  products,
  selectedVariants,
  followedShops,
  submitting,
  detailQuantity,
  onViewHome,
  onViewCatalog,
  onFollowShop,
  onContactShop,
  onFavorite,
  onVariantChange,
  onQuantityChange,
  onAddToCart,
  onBuyNow,
  onOpenRelatedProduct,
}: ProductDetailSectionProps) {
  if (view !== 'product' || !product) return null;

  const available = product.variants.filter((variant) => variant.stockQty >= product.minOrderQty);
  const variant = available.find((entry) => entry.id === selectedVariants[product.id]) ?? available[0];

  return (
    <main className="product-detail-page">
      <div className="breadcrumb"><button type="button" onClick={onViewHome}>Accueil</button><span>›</span><button type="button" onClick={onViewCatalog}>Catalogue</button><span>›</span><strong>{product.name}</strong></div>
      <section className="product-shop-banner">
        <img src={product.images[0]?.url || marketImages.textile} alt="" />
        <div><strong>{product.shop.name} <span>●</span></strong><p>{product.shop.neighborhood || 'Bamako'} · Livraison à confirmer · Boutique {product.shop.isVerified ? 'vérifiée' : 'locale'}</p><small>{product.shop.isVerified ? 'Vérifié' : 'En activité'}</small></div>
        <button type="button" onClick={() => onFollowShop(product.shopId)}>{followedShops.has(product.shopId) ? '✓ Boutique suivie' : '+ Suivre la boutique'}</button>
        <button type="button" className="outline" onClick={() => onContactShop(product.shopId)}>Contacter</button>
      </section>
      <div className="product-detail-grid">
        <section className="detail-gallery">
          <div className="main-product-image">
            <img src={product.images[0]?.url || marketImages.textile} alt={product.name} />
            <span>Produit local</span><button type="button" onClick={() => onFavorite(product.id)}>♡</button>
          </div>
          <div className="thumbnail-row">
            {(product.images.length ? product.images : [{ url: marketImages.textile }, { url: marketImages.fashion }]).slice(0, 5).map((image, index) =>
              <img key={`${image.url}-${index}`} src={image.url} alt={`${product.name} — photo ${index + 1}`} />
            )}
          </div>
        </section>
        <section className="product-purchase">
          <p className="product-seller">Vendu par <b>{product.shop.name}</b> · Bamako</p>
          <h2>{product.name}</h2>
          <div className="product-meta">{product.ratingCount > 0 ? <><span>★ {product.ratingAverage}</span><span>{product.ratingCount} avis</span></> : <span>Pas encore d’avis</span>}<i>{variant ? 'En stock' : 'Indisponible'}</i></div>
          <strong className="detail-price">{variant ? money(variant.price) : 'Indisponible'} <small>/ pièce</small></strong>
          <p className="detail-description">{product.description || 'Produit local sélectionné avec soin par nos marchands partenaires.'}</p>
          {variant && <>
            <label className="field">Longueur
              <select value={variant.id} onChange={(event) => onVariantChange(product.id, event.target.value)}>
                {available.map((entry) => <option key={entry.id} value={entry.id}>{variantLabel(entry)}</option>)}
              </select>
            </label>
            <p className="field-label">Quantité</p>
            <div className="detail-quantity">
              <button type="button" aria-label="Diminuer" onClick={() => onQuantityChange(Math.max(product.minOrderQty, detailQuantity - 1))}>−</button>
              <span>{detailQuantity}</span>
              <button type="button" aria-label="Augmenter" onClick={() => onQuantityChange(Math.min(variant.stockQty, detailQuantity + 1))}>+</button>
            </div>
            <button className="detail-add" type="button" disabled={submitting} onClick={() => onAddToCart(product, variant, detailQuantity)}>🛒 &nbsp; Ajouter au panier · {money(lineTotal(variant, detailQuantity))}</button>
            <div className="detail-secondary-actions"><button type="button" onClick={() => onBuyNow(product, variant, detailQuantity)}>⚡ Commander maintenant</button><button type="button" onClick={() => onFavorite(product.id)}>♡ Ajouter aux favoris</button></div>
            <ul className="purchase-benefits"><li>Paiement à la livraison ou Orange Money</li><li>Retour sous 24h si non conforme</li><li>Transaction sécurisée</li></ul>
          </>}
        </section>
      </div>
      <section className="product-information"><h3>Description</h3><p>{product.description || 'Produit authentique proposé par une boutique locale. Matière de qualité, sélectionnée avec soin et disponible immédiatement.'}</p><h4>Caractéristiques</h4><div className="spec-grid"><span>Matière<strong>{variant?.color || 'Coton'}</strong></span><span>Dimensions<strong>{variant?.size || 'Standard'}</strong></span><span>Origine<strong>Mali</strong></span><span>Stock<strong>{variant?.stockQty ?? 0} disponibles</strong></span></div></section>
      {products && products.items.length > 1 && <section className="related-products"><h3>Autres produits de la boutique</h3><div className="product-grid">{products.items.filter((item) => item.id !== product.id).slice(0, 4).map((relatedProduct) => <button type="button" className="related-card" key={relatedProduct.id} onClick={() => onOpenRelatedProduct(relatedProduct)}><img src={relatedProduct.images[0]?.url || marketImages.textile} alt="" /><strong>{relatedProduct.name}</strong><small>{relatedProduct.variants[0] ? money(relatedProduct.variants[0].price) : 'Indisponible'}</small></button>)}</div></section>}
    </main>
  );
}
