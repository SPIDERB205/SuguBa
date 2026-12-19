import type { Page, Shop, View } from '../types/marketplace';
import { categories, marketImages } from '../constants/marketplace';

type HomeSectionProps = {
  view: View;
  shops: Page<Shop> | null;
  onOpenCatalog: () => void;
  onOpenShops: () => void;
  onOpenShop: (shopId: string) => void;
};

export default function HomeSection({ view, shops, onOpenCatalog, onOpenShops, onOpenShop }: HomeSectionProps) {
  if (view !== 'home') return null;

  return (
    <main>
      <section className="home-hero">
        <div className="hero-copy">
          <span className="pill">✦ &nbsp; SUGUBA · BAMAKO</span>
          <h2>Des produits locaux,<br />à portée de clic.</h2>
          <p>Découvrez les meilleures boutiques et produits de Bamako, commandez en un instant et faites-vous livrer chez vous en toute sécurité.</p>
          <div className="cta-row">
            <button type="button" onClick={onOpenCatalog}>Explorer le catalogue <span>→</span></button>
            <button type="button" className="secondary" onClick={onOpenShops}>Découvrir les boutiques</button>
          </div>
          <ul className="feature-list">
            <li>Livraison en 90 min</li><li>+500 boutiques locales</li><li>Paiement sécurisé</li>
          </ul>
        </div>
        <div className="hero-collage" aria-label="Boutiques et livraison à Bamako">
          <div className="collage-main"><img src={marketImages.market} alt="Marchande locale sur son étal" /></div>
          <div className="collage-side"><img src={marketImages.delivery} alt="Livraison locale à Bamako" /></div>
          <span className="collage-caption caption-one"><b>01 ·</b> Boutiques locales<br />Le meilleur de nos boutiques</span>
          <span className="collage-caption caption-two"><b>02 ·</b> Commande simple<br />Le commerce près de vous</span>
          <span className="collage-badge">Livraison Express<br /><b>Bamako</b></span>
        </div>
      </section>
      <div className="home-columns">
        <section className="home-section">
          <div className="home-section-title"><h3>Catégories Populaires</h3><button type="button" onClick={onOpenCatalog}>Voir tout →</button></div>
          <div className="category-grid">
            {categories.map((category) => <button type="button" className="category-card" key={category.name} onClick={onOpenCatalog}>
              <img src={category.image} alt="" /><span>{category.name}</span>
            </button>)}
          </div>
        </section>
        <section className="home-section featured-shops">
          <div className="home-section-title"><h3>Boutiques à la une</h3><button type="button" onClick={onOpenShops}>Voir plus →</button></div>
          <div className="shop-preview-grid">
            {(shops?.items.length ? shops.items.slice(0, 3) : [
              { id: '', name: 'Alimentation du Marché', neighborhood: 'Quartier du Fleuve', region: 'Ouvert', isVerified: true, logoUrl: marketImages.market },
              { id: '', name: 'Élégance Malienne', neighborhood: 'Bamako', region: 'Ouvert', isVerified: true, logoUrl: marketImages.fashion },
              { id: '', name: 'Maison du Terroir', neighborhood: 'Badalabougou', region: 'Ouvert', isVerified: true, logoUrl: marketImages.grocery },
            ]).map((shop, index) => (
              <button type="button" className="shop-preview-card" key={`${shop.id}-${index}`} onClick={() => shop.id ? onOpenShop(shop.id) : onOpenShops()}>
                <img src={shop.logoUrl || marketImages.market} alt="" />
                <span className="open-badge">{shop.isVerified ? 'Vérifiée' : 'Disponible'}</span><span className="rating">{shop._count ? `${shop._count.followers} abonnés` : shop.region}</span>
                <strong>{shop.name}</strong><small>{shop.neighborhood} · {shop.region}</small>
              </button>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
