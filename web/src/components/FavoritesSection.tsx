import type { ApiPage, Product } from '../types/marketplace';
import { Pagination } from './shared';

type FavoritesSectionProps = {
  token: string;
  favorites: ApiPage<Product> | null;
  error: string;
  onLogin: () => void;
  onOpenProduct: (product: Product) => void;
  onRemove: (productId: string) => void;
  onPageChange: (page: number) => void;
};

export default function FavoritesSection({
  token,
  favorites,
  error,
  onLogin,
  onOpenProduct,
  onRemove,
  onPageChange,
}: FavoritesSectionProps) {
  if (token && !favorites && !error) {
    return <main className="section-block"><h3>Mes favoris</h3><p>Chargement…</p></main>;
  }

  return (
    <main className="section-block">
      <h3>Mes favoris</h3>
      {!token ? (
        <button type="button" onClick={onLogin}>Se connecter</button>
      ) : (
        <>
          {error && <p role="alert">{error}</p>}
          {favorites && (
            <>
              {favorites.items.length === 0 && <p>Aucun favori sur cette page.</p>}
              <div className="product-grid">
                {favorites.items.map((product) => (
                  <article className="product-card" key={product.id}>
                    {product.images[0] && (
                      <img className="product-image" src={product.images[0].url} alt={product.name} />
                    )}
                    <h4>{product.name}</h4>
                    <button type="button" onClick={() => onOpenProduct(product)}>Voir le produit</button>
                    <button type="button" onClick={() => onRemove(product.id)}>Retirer</button>
                  </article>
                ))}
              </div>
              <Pagination
                page={favorites.page}
                total={favorites.total}
                pageSize={favorites.limit}
                onChange={onPageChange}
              />
            </>
          )}
        </>
      )}
    </main>
  );
}
