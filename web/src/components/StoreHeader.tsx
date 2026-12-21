import { Brand } from './shared';
import type { User, View } from '../types/marketplace';

type StoreHeaderProps = {
  view: View;
  user: User | null;
  token: string;
  cartCount: number;
  catalogSearch: string;
  onHome: () => void;
  onSearchFocus: () => void;
  onSearchChange: (value: string) => void;
  onNavigate: (view: View) => void;
  onOpenMerchantRegistration: () => void;
  onOpenMerchantSpace: () => void;
};

const navigation: Array<{ key: View; label: string }> = [
  { key: 'home', label: 'Accueil' },
  { key: 'catalog', label: 'Catalogue' },
  { key: 'shops', label: 'Boutiques' },
  { key: 'orders', label: 'Mes commandes' },
  { key: 'favorites', label: 'Favoris' },
];

export default function StoreHeader({
  view,
  user,
  token,
  cartCount,
  catalogSearch,
  onHome,
  onSearchFocus,
  onSearchChange,
  onNavigate,
  onOpenMerchantRegistration,
  onOpenMerchantSpace,
}: StoreHeaderProps) {
  return (
    <header className="topbar">
      <div className="store-header-main">
        <button type="button" className="brand-button" onClick={onHome} aria-label="Retour à l’accueil">
          <Brand />
        </button>
        <label className="header-search">
          <span aria-hidden="true">⌕</span>
          <input
            aria-label={view === 'shops' ? 'Rechercher une boutique' : 'Rechercher un produit'}
            placeholder={view === 'shops' ? 'Rechercher une boutique (nom ou description)…' : 'Rechercher un produit…'}
            value={catalogSearch}
            onFocus={onSearchFocus}
            onChange={(event) => onSearchChange(event.target.value)}
          />
        </label>
        <div className="header-actions">
          <span className="header-location" aria-label="Zone desservie : Bamako, Mali"><span aria-hidden="true">⌖</span> Bamako, Mali</span>
          <button type="button" className="header-cart" onClick={() => onNavigate('cart')}><span aria-hidden="true">🛒</span><b>Panier</b> ({cartCount})</button>
          <button type="button" className="header-bell" onClick={() => onNavigate('messages')} aria-label="Messages" title="Messages">✉</button>
          <button type="button" className="account-button" onClick={() => onNavigate('account')}><span aria-hidden="true">👤</span><span><strong>{user?.name ?? 'Mon compte'}</strong><small>{token ? 'Client' : 'Connexion'}</small></span></button>
        </div>
      </div>
      <div className="store-header-nav">
        <nav aria-label="Navigation principale">
        {navigation.map((item) => (
          <button key={item.key} type="button" className={`nav-link ${view === item.key ? 'active' : ''}`}
            onClick={() => onNavigate(item.key)}>
            {item.label}
          </button>
        ))}
        </nav>
        <div className="merchant-actions">
          <button type="button" onClick={onOpenMerchantRegistration}>Devenir marchand</button>
          <button type="button" className="merchant-follow" onClick={onOpenMerchantSpace}>Espace marchand</button>
        </div>
      </div>
    </header>
  );
}
