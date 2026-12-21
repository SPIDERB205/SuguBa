import { FormEvent, useCallback, useEffect, useState } from 'react';
import MerchantRegistration from './MerchantRegistration';
import AccountSection from './components/AccountSection';
import FavoritesSection from './components/FavoritesSection';
import MessagesSection from './components/MessagesSection';
import OrdersSection from './components/OrdersSection';
import CartSection from './components/CartSection';
import CatalogSection from './components/CatalogSection';
import ShopsSection from './components/ShopsSection';
import ProductDetailSection from './components/ProductDetailSection';
import HomeSection from './components/HomeSection';
import ShopDetailSection from './components/ShopDetailSection';
import MerchantPortal from './MerchantPortal';
import { ApiError, request } from './services/api/client';
import StoreHeader from './components/StoreHeader';
import { useCatalogData } from './hooks/useCatalogData';
import { useOrdersData } from './hooks/useOrdersData';
import { useShopData } from './hooks/useShopData';
import { useFavoritesData } from './hooks/useFavoritesData';
import { useMessagesData } from './hooks/useMessagesData';
import { useShopFollowData } from './hooks/useShopFollowData';
import { useGoogleSignIn } from './hooks/useGoogleSignIn';
import { useCheckout } from './hooks/useCheckout';
import { useCartData } from './hooks/useCartData';
import { useCustomerSession } from './hooks/useCustomerSession';
import type {
  Product, User, View, Conversation,
} from './types/marketplace';

export default function App() {
  const [view, setView] = useState<View>('home');
  const {
    products, setProducts, shopCategories, setShopCategories,
    productPage, setProductPage, catalogRefresh, setCatalogRefresh,
    catalogError, setCatalogError, catalogLoading, setCatalogLoading,
    selectedVariants, setSelectedVariants, catalogSearch, setCatalogSearch,
    catalogCategoryId, setCatalogCategoryId, catalogMinPrice, setCatalogMinPrice,
    catalogMaxPrice, setCatalogMaxPrice, catalogInStock, setCatalogInStock,
    catalogSort, setCatalogSort, catalogRegion, setCatalogRegion,
    catalogNeighborhood, setCatalogNeighborhood, catalogMinRating, setCatalogMinRating,
  } = useCatalogData();
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [selectedShopId, setSelectedShopId] = useState('');
  const {
    shops, shopDetail, shopProducts, shopProductsPage, setShopProductsPage,
    shopProductSearch, setShopProductSearch, shopCategoryId, setShopCategoryId,
    shopProductSort, setShopProductSort,
    shopDetailLoading, shopDetailError, shopPage, setShopPage,
    shopsRefresh, setShopsRefresh, shopsError, shopsLoading,
    shopsSearch, setShopsSearch, shopsNeighborhood, setShopsNeighborhood,
    shopsVerifiedOnly, setShopsVerifiedOnly,
  } = useShopData(view, selectedShopId);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [registering, setRegistering] = useState(false);
  const [name, setName] = useState('');
  const [detailQuantity, setDetailQuantity] = useState(1);
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryNeighborhood, setDeliveryNeighborhood] = useState('');
  const [deliveryLatitude, setDeliveryLatitude] = useState<number | null>(null);
  const [deliveryLongitude, setDeliveryLongitude] = useState<number | null>(null);
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [token, setToken] = useState('');
  const [user, setUser] = useState<User | null>(null);
  const { orders, setOrders, ordersLoading, ordersError, ordersPage, ordersTotal, setOrdersPage, loadOrders } =
    useOrdersData(view, token, user);
  const [loginLoading, setLoginLoading] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const { cart, setCart, addToCart, total, shopCount, cartCount } = useCartData(setError, setNotice);
  const { followedShops, setFollowedShops } =
    useShopFollowData(view, token, selectedShopId, selectedProduct?.shopId ?? '', setError);
  const [messageBody, setMessageBody] = useState('');
  const [sectionError, setSectionError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const { favorites, setFavorites, favoritesPage, setFavoritesPage } =
    useFavoritesData(token, view, refresh, setSectionError);
  const {
    conversations, setConversations, conversationPage, setConversationPage,
    conversationId, setConversationId, messages, setMessages, messagePage, setMessagePage,
  } = useMessagesData(token, view, refresh, setSectionError);
  const googleClientId = (import.meta as ImportMeta & { env?: Record<string, string> }).env?.VITE_GOOGLE_CLIENT_ID;

  const clearRelatedSessionData = useCallback(() => {
    setFavorites(null);
    setConversations(null);
    setMessages(null);
    setConversationId('');
  }, []);

  const {
    sessionToken,
    finishLogin,
    requireSession,
    login,
  } = useCustomerSession({
    token,
    identifier,
    password,
    registering,
    name,
    setToken,
    setUser,
    setLoginLoading,
    setPassword,
    setOrdersPage,
    setNotice,
    setError,
    setView,
    clearRelatedData: clearRelatedSessionData,
  });

  useGoogleSignIn(view, token, googleClientId, finishLogin, setError);

  useEffect(() => {
    const savedToken = window.localStorage.getItem('suguba.customer.access_token');
    if (!savedToken) return;
    let active = true;
    void request<{ user: User }>('/auth/me', {
      headers: { Authorization: `Bearer ${savedToken}` },
    }).then((result) => {
      if (active) finishLogin({ access_token: savedToken, user: result.user });
    }).catch((reason) => {
      if (!active) return;
      if (reason instanceof ApiError && reason.status === 401) {
        window.localStorage.removeItem('suguba.customer.access_token');
      } else {
        // Keep the saved session during temporary network/server failures.
        setError('Connexion au serveur impossible. Votre session est conservée ; réessayez lorsque le réseau revient.');
      }
    });
    return () => { active = false; };
  }, [finishLogin, setError]);




  const openShop = (id: string) => {
    setSelectedShopId(id);
    setShopProductsPage(1);
    setView('shop');
  };

  const { checkout, submitting, uncertain, uncertainShop, setUncertain, paymentOperators, paymentStep, paymentSubmitting, submitManualPayment } = useCheckout({
    token,
    cart,
    deliveryAddress,
    deliveryNeighborhood,
    deliveryLatitude,
    deliveryLongitude,
    deliveryNotes,
    requireSession,
    setCart,
    setError,
    setNotice,
  });

  const favorite = async (productId: string, remove = false) => {
    if (!await requireSession()) return;
    try {
      await request(`/favorites/${productId}`, {
        method: remove ? 'DELETE' : 'PUT',
        headers: { Authorization: `Bearer ${token}` },
      });
      setNotice(remove ? 'Produit retiré des favoris.' : 'Produit ajouté aux favoris.');
      setRefresh((value) => value + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action impossible.');
    }
  };

  const followShop = async (shopId: string) => {
    if (!await requireSession()) return;
    const following = followedShops.has(shopId);
    setError('');
    try {
      await request(`/catalog/shops/${shopId}/follow`, {
        method: following ? 'DELETE' : 'PUT',
        headers: { Authorization: `Bearer ${token}` },
      });
      setFollowedShops((current) => {
        const next = new Set(current);
        if (following) next.delete(shopId);
        else next.add(shopId);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Suivi de la boutique impossible.');
    }
  };

  const contactShop = async (shopId: string) => {
    if (!await requireSession()) return;
    try {
      const conversation = await request<Conversation>('/conversations', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ shopId }),
      });
      setConversationId(conversation.id);
      setMessagePage(1);
      setMessages(null);
      setView('messages');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Discussion indisponible.');
    }
  };

  const sendMessage = async (event: FormEvent) => {
    event.preventDefault();
    if (!messageBody.trim() || !await requireSession()) return;
    try {
      await request(`/conversations/${conversationId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ body: messageBody }),
      });
      setMessageBody('');
      setMessagePage(1);
      setRefresh((value) => value + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Envoi impossible.');
    }
  };

  return (
    <div className="page-shell storefront-shell">
      <StoreHeader
        view={view}
        user={user}
        token={token}
        cartCount={cartCount}
        catalogSearch={view === 'shops' ? shopsSearch : catalogSearch}
        onHome={() => setView('home')}
        onSearchFocus={() => { if (view !== 'shops') setView('catalog'); }}
        onSearchChange={(value) => {
          if (view === 'shops') { setShopsSearch(value); setShopPage(1); }
          else { setCatalogSearch(value); setProductPage(1); }
        }}
        onNavigate={(nextView) => { setView(nextView); setError(''); setNotice(''); }}
        onOpenMerchantRegistration={() => setView('merchant-register')}
        onOpenMerchantSpace={() => setView('merchant-space')}
      />

      {notice && <p className="feedback success" role="status">{notice}</p>}
      {error && <p className="feedback error" role="alert">{error}</p>}

      <HomeSection
        view={view}
        shops={shops}
        onOpenCatalog={() => setView('catalog')}
        onOpenShops={() => setView('shops')}
        onOpenShop={openShop}
      />

      <CatalogSection
        view={view}
        products={products}
        categories={shopCategories}
        loading={catalogLoading}
        error={catalogError}
        categoryId={catalogCategoryId}
        minPrice={catalogMinPrice}
        maxPrice={catalogMaxPrice}
        region={catalogRegion}
        neighborhood={catalogNeighborhood}
        minRating={catalogMinRating}
        inStockOnly={catalogInStock}
        sort={catalogSort}
        selectedVariants={selectedVariants}
        submitting={submitting}
        onCategoryChange={(id) => { setCatalogCategoryId(id); setProductPage(1); }}
        onResetFilters={() => {
          setCatalogCategoryId('');
          setCatalogMinPrice(0);
          setCatalogMaxPrice('');
          setCatalogRegion('');
          setCatalogNeighborhood('');
          setCatalogMinRating('');
          setCatalogInStock(false);
          setCatalogSearch('');
          setCatalogSort('recommended');
          setProductPage(1);
        }}
        onMinPriceChange={(value) => { setCatalogMinPrice(value); setProductPage(1); }}
        onMaxPriceChange={(value) => { setCatalogMaxPrice(value); setProductPage(1); }}
        onRegionChange={(value) => { setCatalogRegion(value); setProductPage(1); }}
        onNeighborhoodChange={(value) => { setCatalogNeighborhood(value); setProductPage(1); }}
        onMinRatingChange={(value) => { setCatalogMinRating(value); setProductPage(1); }}
        onInStockChange={(value) => { setCatalogInStock(value); setProductPage(1); }}
        onSortChange={(value) => { setCatalogSort(value); setProductPage(1); }}
        onPageChange={setProductPage}
        onOpenProduct={(product) => { setSelectedProduct(product); setDetailQuantity(product.minOrderQty); setView('product'); }}
        onOpenShop={openShop}
        onAddToCart={(product, variant) => void addToCart(product, variant)}
      />

      <ShopsSection
        view={view}
        shops={shops}
        loading={shopsLoading}
        error={shopsError}
        search={shopsSearch}
        neighborhood={shopsNeighborhood}
        verifiedOnly={shopsVerifiedOnly}
        onSearchChange={(value) => { setShopsSearch(value); setShopPage(1); }}
        onNeighborhoodChange={(value) => { setShopsNeighborhood(value); setShopPage(1); }}
        onVerifiedOnlyChange={(value) => { setShopsVerifiedOnly(value); setShopPage(1); }}
        onRefresh={() => setShopsRefresh((value) => value + 1)}
        onOpenShop={openShop}
        onPageChange={setShopPage}
      />

      <ProductDetailSection
        view={view}
        product={selectedProduct}
        products={products}
        selectedVariants={selectedVariants}
        followedShops={followedShops}
        submitting={submitting}
        detailQuantity={detailQuantity}
        onViewHome={() => setView('home')}
        onViewCatalog={() => setView('catalog')}
        onFollowShop={(shopId) => void followShop(shopId)}
        onContactShop={(shopId) => void contactShop(shopId)}
        onFavorite={(productId) => void favorite(productId)}
        onVariantChange={(productId, variantId) => {
          setSelectedVariants({ ...selectedVariants, [productId]: variantId });
          setDetailQuantity(selectedProduct?.minOrderQty ?? 1);
        }}
        onQuantityChange={setDetailQuantity}
        onAddToCart={(product, variant, quantity) => void addToCart(product, variant, quantity)}
        onBuyNow={(product, variant, quantity) => {
          addToCart(product, variant, quantity);
          setView('cart');
        }}
        onOpenRelatedProduct={(product) => {
          setSelectedProduct(product);
          setDetailQuantity(product.minOrderQty);
          setView('product');
        }}
      />

      <ShopDetailSection
        view={view}
        shop={shopDetail}
        products={shopProducts}
        loading={shopDetailLoading}
        error={shopDetailError}
        followed={followedShops}
        categoryId={shopCategoryId}
        search={shopProductSearch}
        productSort={shopProductSort}
        onProductSortChange={(sort) => { setShopProductSort(sort); setShopProductsPage(1); }}
        onHome={() => setView('home')}
        onShops={() => setView('shops')}
        onFollow={(shopId) => void followShop(shopId)}
        onContact={(shopId) => void contactShop(shopId)}
        onCategoryChange={(id) => { setShopCategoryId(id); setShopProductsPage(1); }}
        onSearchChange={(value) => { setShopProductSearch(value); setShopProductsPage(1); }}
        onPageChange={setShopProductsPage}
        onOpenProduct={(product) => { setSelectedProduct(product); setDetailQuantity(product.minOrderQty); setView('product'); }}
        onAddToCart={(product, variant) => void addToCart(product, variant)}
      />

      <CartSection
        view={view}
        cart={cart}
        total={total}
        shopCount={shopCount}
        submitting={submitting}
        token={token}
        deliveryAddress={deliveryAddress}
        deliveryNeighborhood={deliveryNeighborhood}
        deliveryLatitude={deliveryLatitude}
        deliveryLongitude={deliveryLongitude}
        deliveryNotes={deliveryNotes}
        uncertain={uncertain}
        uncertainShop={uncertainShop}
        paymentOperators={paymentOperators}
        paymentStep={paymentStep}
        paymentSubmitting={paymentSubmitting}
        onQuantityChange={(variantId, delta) => setCart((current) => current.map((item) =>
          item.variant.id === variantId ? { ...item, quantity: item.quantity + delta } : item
        ))}
        onRemove={(variantId) => setCart((current) => current.filter((item) => item.variant.id !== variantId))}
        onDeliveryAddressChange={setDeliveryAddress}
        onDeliveryNeighborhoodChange={setDeliveryNeighborhood}
        onDeliveryNotesChange={setDeliveryNotes}
        onClearLocation={() => { setDeliveryLatitude(null); setDeliveryLongitude(null); }}
        onUseCurrentLocation={() => {
          if (!navigator.geolocation) { setError('La géolocalisation n’est pas disponible sur cet appareil.'); return; }
          navigator.geolocation.getCurrentPosition(
            ({ coords }) => { setDeliveryLatitude(coords.latitude); setDeliveryLongitude(coords.longitude); setNotice('Position GPS ajoutée à la livraison.'); setError(''); },
            () => setError('Position GPS non récupérée. Vous pouvez continuer en saisissant uniquement l’adresse.'),
            { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
          );
        }}
        onCheckout={(paymentMethod, provider) => void checkout(paymentMethod, provider)}
        onSubmitPayment={(input) => void submitManualPayment(input)}
        onViewOrders={() => setView('orders')}
        onResume={() => setUncertain(false)}
        onLogin={() => setView('account')}
      />

      <OrdersSection
        view={view}
        token={token}
        orders={orders}
        loading={ordersLoading}
        error={ordersError}
        page={ordersPage}
        total={ordersTotal}
        onRefresh={() => void loadOrders()}
        onPageChange={setOrdersPage}
      />
      {view === 'account' && <AccountSection
        token={token}
        user={user}
        submitting={submitting}
        registering={registering}
        onRegisteringChange={setRegistering}
        name={name}
        onNameChange={setName}
        identifier={identifier}
        onIdentifierChange={setIdentifier}
        password={password}
        onPasswordChange={setPassword}
        loginLoading={loginLoading}
        onLogin={(event) => void login(event)}
        onLogout={() => {
          sessionToken.current = '';
          window.localStorage.removeItem('suguba.customer.access_token');
          setToken('');
          setUser(null);
          // Le panier est conservé localement lors de la déconnexion.
          setDeliveryAddress('');
          setDeliveryNeighborhood('');
          setDeliveryLatitude(null);
          setDeliveryLongitude(null);
          setDeliveryNotes('');
          setOrders([]);
          clearRelatedSessionData();
          setUncertain(false);
          setNotice('Déconnecté.');
        }}
        googleClientId={googleClientId}
      />}
          {view === 'merchant-space' && <MerchantPortal onBack={() => setView('account')} />}
      {view === 'merchant-register' && <MerchantRegistration
        onBack={() => setView('account')}
        onSuccess={(message) => { setNotice(message); setView('account'); }}
      />}
      {view === 'favorites' && (
      <FavoritesSection
        token={token}
        favorites={favorites}
        error={sectionError}
        onLogin={() => setView('account')}
        onOpenProduct={(product) => {
          setSelectedProduct(product);
          setDetailQuantity(product.minOrderQty);
          setView('product');
        }}
        onRemove={(productId) => void favorite(productId, true)}
        onPageChange={setFavoritesPage}
      />      )}
      {view === 'messages' && (
      <MessagesSection
        token={token}
        conversations={conversations}
        conversationPage={conversationPage}
        conversationId={conversationId}
        messages={messages}
        messagePage={messagePage}
        messageBody={messageBody}
        error={sectionError}
        onLogin={() => setView('account')}
        onRefresh={() => setRefresh((value) => value + 1)}
        onConversationSelect={(id) => { setConversationId(id); setMessages(null); setMessagePage(1); }}
        onConversationPageChange={setConversationPage}
        onMessagePageChange={setMessagePage}
        onMessageBodyChange={setMessageBody}
        onSendMessage={(event) => void sendMessage(event)}
      />      )}
    </div>
  );
}
