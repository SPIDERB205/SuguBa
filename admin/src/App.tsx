import { FormEvent, ReactNode, useCallback, useEffect, useState } from 'react';
import { API_BASE, apiRequest, jsonOptions, uploadImages } from './services/api';
import { MfaRecoveryPanel, MfaSetupFields } from './components/settings/MfaEnrollmentPanel';
import AnalyticsModule from './components/analytics/AnalyticsModule';
import SettingsModule from './components/settings/SettingsModule';
import MerchantSettingsModule from './components/settings/MerchantSettingsModule';
import DriversModule from './components/drivers/DriversModule';
import OrdersModule from './components/orders/OrdersModule';
import DeliveryOperationsModule from './components/deliveries/DeliveryOperationsModule';
import FinanceModule from './components/finance/FinanceModule';
import PromotionsModule from './components/promotions/PromotionsModule';
import PaymentsModule from './components/payments/PaymentsModule';
import CashCollectionsModule from './components/cash-collections/CashCollectionsModule';
import UsersModule from './components/users/UsersModule';
import UsersDetails from './components/users/UserDetails';
import ModularUserForm from './components/users/UserForm';
import MerchantsModule from './components/merchants/MerchantsModule';
import CustomersModule from './components/customers/CustomersModule';
import ClaimsModule from './components/claims/ClaimsModule';
import NotificationsBell from './components/notifications/NotificationsBell';
import MerchantDetails from './components/merchants/MerchantDetails';
import MerchantDocumentsPanel from './components/merchants/MerchantDocumentsPanel';
import MerchantApprovalDialog from './components/merchants/MerchantApprovalDialog';
import {
  AuthProfileResponse,
  AuthUser,
  Category,
  Member,
  Order,
  Paginated,
  Product,
  PaymentInstructionSettings,
  Role,
  Shop,
  User,
  UserStatus,
} from './types';

type Section =
  | 'dashboard'
  | 'shops'
  | 'my-shop'
  | 'categories'
  | 'products'
  | 'members'
  | 'orders'
  | 'deliveries'
  | 'users'
  | 'customers'
  | 'claims'
  | 'drivers'
  | 'finance'
  | 'promotions'
  | 'payments'
  | 'cash-collections'
  | 'payment-settings'
  | 'profile'
  | 'settings';
type ModalState =
  | { kind: 'detail'; title: string; content: ReactNode }
  | { kind: 'form'; title: string; content: ReactNode }
  | null;

const PERMISSIONS = [
  'shops.view_shop',
  'shops.change_shop',
  'products.view_product',
  'products.add_product',
  'products.change_product',
  'products.delete_product',
  'messages.view_message',
  'messages.reply_message',
  'orders.view_order',
  'orders.change_order_status',
  'orders.cancel_order',
  'orders.assign_driver',
  'subscriptions.view_subscription',
];
const ORDER_STATUSES = ['PENDING', 'CONFIRMED', 'DELIVERING', 'DELIVERED', 'CANCELLED'];
const ROLES: Role[] = ['ADMIN', 'MERCHANT', 'CLIENT', 'DRIVER'];
const USER_STATUSES: UserStatus[] = ['ACTIVE', 'PENDING', 'SUSPENDED', 'REFUSED', 'DELETED'];
const MEMBER_ROLES = ['MANAGER', 'SALES_AGENT', 'CATALOG_AGENT'] as const;

const money = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'XOF',
  maximumFractionDigits: 0,
});

function isShopAvailable(shop?: Shop) {
  return Boolean(shop?.isPublished && shop?.isVerified);
}

function getShopUnavailableReason(shop?: Shop) {
  if (!shop) return 'boutique introuvable';
  if (!shop.isPublished) return 'boutique non publiée';
  if (!shop.isVerified) return 'boutique non vérifiée';
  return '';
}

function App() {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [profile, setProfile] = useState<AuthProfileResponse | null>(null);
  const [section, setSection] = useState<Section>('dashboard');
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [dashboardRefresh, setDashboardRefresh] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [login, setLogin] = useState({ identifier: '', password: '' });
  const [authMode, setAuthMode] = useState<'login' | 'forgot' | 'reset' | 'mfa-verify' | 'mfa-setup' | 'mfa-recovery'>(() =>
    new URLSearchParams(window.location.search).has('resetToken') ? 'reset' : 'login',
  );
  const [resetToken] = useState(() => new URLSearchParams(window.location.search).get('resetToken') ?? '');
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [mfaToken, setMfaToken] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaSecret, setMfaSecret] = useState('');
  const [mfaOtpauthUrl, setMfaOtpauthUrl] = useState('');
  const [mfaRecoveryCodes, setMfaRecoveryCodes] = useState<string[]>([]);
  const [mfaAccessToken, setMfaAccessToken] = useState('');
  const [shops, setShops] = useState<Shop[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [userTotal, setUserTotal] = useState(0);
  const [userPage, setUserPage] = useState(1);
  const [userRoleFilter, setUserRoleFilter] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState('');
  const [shopVerificationFilter, setShopVerificationFilter] = useState('');
  const [shopPublicationFilter, setShopPublicationFilter] = useState('');
  const [members, setMembers] = useState<Member[]>([]);
  const [selectedShopId, setSelectedShopId] = useState('');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [logoutSubmitting, setLogoutSubmitting] = useState(false);
  const [modal, setModal] = useState<ModalState>(null);

  const showError = (reason: unknown) => {
    setError(reason instanceof Error ? reason.message : 'Opération impossible.');
  };

  const loadProfile = useCallback(async (token: string | null) => {
    if (!token) {
      setLoading(false);
      return;
    }
    try {
      const data = await fetch(`${API_BASE}/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!data.ok) throw new Error('Session invalide ou expirée.');
      const result = (await data.json()) as AuthProfileResponse;
      setProfile(result);
      setCurrentUser({ ...result.user, permissions: result.user.permissions ?? result.permissions });
    } catch (reason) {
      localStorage.removeItem('suguba-admin-token');
      setCurrentUser(null);
      showError(reason);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadData = useCallback(async () => {
    if (!currentUser) return;

    const canViewShops = currentUser.permissions.includes('shops.view_shop');
    const canViewProducts = currentUser.permissions.includes('products.view_product');
    const canViewOrders = currentUser.permissions.includes('orders.view_order');

    // Ne demander que les ressources autorisées pour éviter les 403
    // sur les comptes spécialisés (ex. Finance) et ne pas élargir leurs droits.
    setWorking(true);
    try {
      const [shopResult, productResult, orderResult, categoryResult] = await Promise.allSettled([
        canViewShops
          ? apiRequest<Paginated<Shop>>('/shops?onlyPublished=false&limit=100')
          : Promise.resolve(null),
        canViewProducts
          ? apiRequest<Paginated<Product>>('/products/merchant?limit=100')
          : Promise.resolve(null),
        canViewOrders
          ? apiRequest<Paginated<Order>>('/orders?limit=100')
          : Promise.resolve(null),
        apiRequest<Category[]>('/categories'),
      ]);
      const failures: string[] = [];

      if (!canViewShops) {
        setShops([]);
        setSelectedShopId('');
      } else if (shopResult.status === 'fulfilled' && shopResult.value) {
        const availableShops = shopResult.value.items;
        setShops(availableShops);
        setSelectedShopId((current) => current || availableShops[0]?.id || '');
      } else {
        setShops([]);
        failures.push(`Boutiques : ${shopResult.status === 'rejected' && shopResult.reason instanceof Error ? shopResult.reason.message : 'chargement impossible'}`);
      }

      if (!canViewProducts) setProducts([]);
      else if (productResult.status === 'fulfilled' && productResult.value) setProducts(productResult.value.items);
      else {
        setProducts([]);
        failures.push(`Produits : ${productResult.status === 'rejected' && productResult.reason instanceof Error ? productResult.reason.message : 'chargement impossible'}`);
      }

      if (!canViewOrders) setOrders([]);
      else if (orderResult.status === 'fulfilled' && orderResult.value) setOrders(orderResult.value.items);
      else {
        setOrders([]);
        failures.push(`Commandes : ${orderResult.status === 'rejected' && orderResult.reason instanceof Error ? orderResult.reason.message : 'chargement impossible'}`);
      }

      if (categoryResult.status === 'fulfilled') setCategories(categoryResult.value);
      else {
        setCategories([]);
        failures.push(`Catégories : ${categoryResult.reason instanceof Error ? categoryResult.reason.message : 'chargement impossible'}`);
      }
      setError(failures.join(' · '));
    } catch (reason) {
      showError(reason);
    } finally {
      setWorking(false);
    }
  }, [currentUser]);

  const loadUsers = useCallback(async () => {
    if (currentUser?.role !== 'ADMIN' || !currentUser.permissions.includes('users.view_user')) {
      setUsers([]);
      setUserTotal(0);
      return;
    }
    const params = new URLSearchParams({ page: String(userPage), limit: '20' });
    if (search.trim()) params.set('q', search.trim());
    if (userRoleFilter) params.set('role', userRoleFilter);
    if (userStatusFilter) params.set('status', userStatusFilter);
    try {
      const result = await apiRequest<Paginated<User>>(`/users?${params.toString()}`);
      setUsers(result.items);
      setUserTotal(result.total);
    } catch (reason) {
      setUsers([]);
      setUserTotal(0);
      showError(reason);
    }
  }, [currentUser, userPage, search, userRoleFilter, userStatusFilter]);

  const loadMembers = useCallback(async () => {
    if (!selectedShopId) {
      setMembers([]);
      return;
    }
    try {
      setMembers(await apiRequest<Member[]>(`/shops/${selectedShopId}/members`));
    } catch (reason) {
      showError(reason);
    }
  }, [selectedShopId]);

  const handleLogout = async () => {
    if (logoutSubmitting) return;
    setLogoutSubmitting(true);
    let logoutError = '';
    try {
      if (localStorage.getItem('suguba-admin-token')) {
        await apiRequest<{ message: string }>('/auth/logout', jsonOptions('POST'));
      }
    } catch (reason) {
      logoutError = reason instanceof Error
        ? `La session locale a été fermée, mais la révocation serveur a échoué : ${reason.message}`
        : 'La session locale a été fermée, mais la révocation serveur a échoué.';
    } finally {
      localStorage.removeItem('suguba-admin-token');
      setCurrentUser(null);
      setProfile(null);
      setSection('dashboard');
      setAuthMode('login');
      setModal(null);
      setMfaToken('');
      setMfaCode('');
      setMfaSecret('');
      setMfaOtpauthUrl('');
      setMfaRecoveryCodes([]);
      setMfaAccessToken('');
      setLogin((current) => ({ ...current, password: '' }));
      setError(logoutError);
      setLogoutSubmitting(false);
    }
  };

  useEffect(() => {
    const onUnauthorized = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      setCurrentUser(null);
      setProfile(null);
      setSection('dashboard');
      setAuthMode('login');
      setModal(null);
      setMfaToken('');
      setMfaCode('');
      setMfaSecret('');
      setMfaOtpauthUrl('');
      setMfaRecoveryCodes([]);
      setMfaAccessToken('');
      setError(detail || 'Session expirée. Reconnectez-vous.');
    };
    window.addEventListener('suguba:unauthorized', onUnauthorized);
    return () => window.removeEventListener('suguba:unauthorized', onUnauthorized);
  }, []);

  useEffect(() => {
    const hasResetToken = Boolean(new URLSearchParams(window.location.search).get('resetToken'));
    if (hasResetToken) localStorage.removeItem('suguba-admin-token');
    void loadProfile(hasResetToken ? null : localStorage.getItem('suguba-admin-token'));
  }, [loadProfile]);

  useEffect(() => {
    if (currentUser) void loadData();
  }, [currentUser, loadData]);

  useEffect(() => {
    if (section === 'members') void loadMembers();
  }, [section, loadMembers]);

  useEffect(() => {
    if (section === 'users') void loadUsers();
  }, [section, loadUsers]);

  const submitLogin = async (event: FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      const result = await apiRequest<{
        access_token?: string;
        mfaRequired?: boolean;
        mfaSetupRequired?: boolean;
        challengeToken?: string;
        setupToken?: string;
      }>(
        '/auth/login',
        jsonOptions('POST', {
          identifier: login.identifier.trim(),
          password: login.password,
        }),
      );
      if (result.access_token) {
        localStorage.setItem('suguba-admin-token', result.access_token);
        await loadProfile(result.access_token);
      } else if (result.mfaRequired && result.challengeToken) {
        setMfaToken(result.challengeToken);
        setMfaCode('');
        setAuthMode('mfa-verify');
        setLoading(false);
      } else if (result.mfaSetupRequired && result.setupToken) {
        setMfaToken(result.setupToken);
        const setup = await apiRequest<{ secret: string; otpauthUrl: string }>(
          '/auth/mfa/setup',
          jsonOptions('POST', { setupToken: result.setupToken }),
        );
        setMfaSecret(setup.secret);
        setMfaOtpauthUrl(setup.otpauthUrl);
        setMfaCode('');
        setAuthMode('mfa-setup');
        setLoading(false);
      } else {
        throw new Error('Réponse d’authentification inattendue.');
      }
    } catch (reason) {
      showError(reason);
      setLoading(false);
    }
  };

  const submitForgotPassword = async (event: FormEvent) => {
    event.preventDefault();
    setAuthSubmitting(true);
    setError('');
    setAuthNotice('');
    try {
      const result = await apiRequest<{ message: string }>(
        '/auth/password/forgot',
        jsonOptions('POST', { email: recoveryEmail.trim() }),
      );
      setAuthNotice(result.message);
    } catch (reason) {
      showError(reason);
    } finally {
      setAuthSubmitting(false);
    }
  };

  const submitResetPassword = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setAuthNotice('');
    if (!resetToken) {
      setError('Le lien de réinitialisation est incomplet. Demandez un nouveau lien.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    setAuthSubmitting(true);
    try {
      const result = await apiRequest<{ message: string }>(
        '/auth/password/reset',
        jsonOptions('POST', { token: resetToken, password: newPassword }),
      );
      setAuthNotice(result.message);
      setAuthMode('login');
      setLogin((current) => ({ ...current, password: '' }));
      setNewPassword('');
      setConfirmNewPassword('');
      window.history.replaceState({}, document.title, window.location.pathname);
    } catch (reason) {
      showError(reason);
    } finally {
      setAuthSubmitting(false);
    }
  };

  const submitMfaVerification = async (event: FormEvent) => {
    event.preventDefault();
    setAuthSubmitting(true);
    setError('');
    try {
      const result = await apiRequest<{ access_token: string }>(
        '/auth/mfa/verify',
        jsonOptions('POST', { challengeToken: mfaToken, code: mfaCode.trim() }),
      );
      localStorage.setItem('suguba-admin-token', result.access_token);
      setAuthMode('login');
      setMfaToken('');
      setMfaCode('');
      await loadProfile(result.access_token);
    } catch (reason) {
      showError(reason);
    } finally {
      setAuthSubmitting(false);
    }
  };

  const submitMfaSetup = async (event: FormEvent) => {
    event.preventDefault();
    setAuthSubmitting(true);
    setError('');
    try {
      const result = await apiRequest<{ access_token: string; recoveryCodes: string[] }>(
        '/auth/mfa/enable',
        jsonOptions('POST', { setupToken: mfaToken, code: mfaCode.trim() }),
      );
      setMfaAccessToken(result.access_token);
      setMfaRecoveryCodes(result.recoveryCodes);
      setAuthMode('mfa-recovery');
      setMfaCode('');
    } catch (reason) {
      showError(reason);
    } finally {
      setAuthSubmitting(false);
    }
  };

  const finishMfaSetup = async () => {
    if (!mfaAccessToken) return;
    const token = mfaAccessToken;
    localStorage.setItem('suguba-admin-token', token);
    setAuthMode('login');
    setMfaToken('');
    setMfaCode('');
    setMfaSecret('');
    setMfaOtpauthUrl('');
    setMfaAccessToken('');
    setMfaRecoveryCodes([]);
    await loadProfile(token);
  };

  const refresh = async (message: string) => {
    setModal(null);
    setNotice(message);
    await loadData();
    if (section === 'members') await loadMembers();
    if (section === 'users') await loadUsers();
    window.setTimeout(() => setNotice(''), 3500);
  };

  const mutate = async (action: () => Promise<unknown>, message: string) => {
    setWorking(true);
    setError('');
    try {
      await action();
      await refresh(message);
    } catch (reason) {
      showError(reason);
    } finally {
      setWorking(false);
    }
  };

  const confirmDelete = (message: string, action: () => Promise<unknown>) => {
    if (window.confirm(message)) {
      void mutate(action, 'Suppression effectuée.');
    }
  };

  const filtered = <T,>(items: T[], text: (item: T) => string) => {
    const needle = search.trim().toLowerCase();
    return needle ? items.filter((item) => text(item).toLowerCase().includes(needle)) : items;
  };

  const openShopForm = async (shop?: Shop) => {
    let merchants = users.filter((user) => user.role === 'MERCHANT' && user.status === 'ACTIVE');
    if (!shop && merchants.length === 0) {
      const result = await apiRequest<Paginated<User>>('/users?role=MERCHANT&status=ACTIVE&limit=100');
      merchants = result.items;
    }
    if (!shop && merchants.length === 0) {
      setError('Aucun compte marchand actif. Créez ou activez d’abord un utilisateur avec le rôle MERCHANT.');
      return;
    }
    setModal({
      kind: 'form',
      title: shop ? 'Modifier la boutique' : 'Ajouter une boutique',
      content: (
        <ShopForm
          shop={shop}
          merchants={merchants}
          canReview={currentUser?.role === 'ADMIN' && (currentUser.permissions.includes('shops.verify_shop') || currentUser.isSuperAdmin)}
          onCancel={() => setModal(null)}
          onSubmit={(payload) =>
            void mutate(
              () =>
                apiRequest(
                  shop ? `/shops/${shop.id}` : '/shops',
                  jsonOptions(shop ? 'PATCH' : 'POST', payload),
                ),
              shop ? 'Boutique mise à jour.' : 'Boutique créée.',
            )
          }
        />
      ),
    });
  };

  const openProductForm = (product?: Product) => {
    setModal({
      kind: 'form',
      title: product ? 'Modifier le produit' : 'Ajouter un produit',
      content: (
        <ProductForm
          product={product}
          shops={shops}
          categories={categories}
          onCancel={() => setModal(null)}
          onSubmit={(payload) =>
            void mutate(
              () =>
                apiRequest(
                  product ? `/products/${product.id}` : '/products',
                  jsonOptions(product ? 'PATCH' : 'POST', payload),
                ),
              product ? 'Produit mis à jour.' : 'Produit créé.',
            )
          }
        />
      ),
    });
  };

  const openCategoryForm = (
    category?: Category,
    mode: 'parent' | 'child' | 'edit' = category ? 'edit' : 'parent',
  ) => {
    setModal({
      kind: 'form',
      title: category
        ? 'Modifier la catégorie'
        : mode === 'parent'
          ? 'Ajouter une catégorie principale'
          : 'Ajouter une sous-catégorie',
      content: (
        <CategoryForm
          category={category}
          categories={categories}
          mode={mode}
          onCancel={() => setModal(null)}
          onSubmit={(payload) =>
            void mutate(
              () =>
                apiRequest(
                  category ? `/categories/${category.id}` : '/categories',
                  jsonOptions(category ? 'PATCH' : 'POST', payload),
                ),
              category ? 'Catégorie mise à jour.' : 'Catégorie créée.',
            )
          }
        />
      ),
    });
  };

  const openUserForm = (user?: User) => {
    setModal({
      kind: 'form',
      title: user ? 'Modifier l’utilisateur' : 'Ajouter un utilisateur',
      content: (
        <ModularUserForm
          user={user}
          canManageRole={currentUser?.isSuperAdmin ?? false}
          canManageStatus={currentUser?.permissions.includes('users.manage_user_status') ?? false}
          onCancel={() => setModal(null)}
          onSubmit={(payload) =>
            void mutate(
              () =>
                apiRequest(
                  user ? `/users/${user.id}` : '/users',
                  jsonOptions(user ? 'PATCH' : 'POST', payload),
                ),
              user ? 'Utilisateur mis à jour.' : 'Utilisateur créé.',
            )
          }
        />
      ),
    });
  };

  const openUserPermissions = async (user: User) => {
    try {
      const catalog = await apiRequest<Array<{ code: string; editable: boolean }>>('/users/permission-catalog');
      setModal({
        kind: 'form',
        title: `Permissions globales : ${user.name}`,
        content: (
          <UserPermissionsForm
            user={user}
            catalog={catalog}
            onCancel={() => setModal(null)}
            onSubmit={(permissions) => void mutate(
              () => apiRequest(`/users/${user.id}/permissions`, jsonOptions('POST', { permissions })),
              'Permissions mises à jour.',
            )}
          />
        ),
      });
    } catch (reason) {
      showError(reason);
    }
  };

  const openMemberForm = (member?: Member) => {
    setModal({
      kind: 'form',
      title: member ? 'Modifier l’agent et ses permissions' : 'Ajouter un agent',
      content: (
        <MemberForm
          member={member}
          onCancel={() => setModal(null)}
          onSubmit={(payload) =>
            void mutate(
              () =>
                apiRequest(
                  member
                    ? `/shops/${selectedShopId}/members/${member.id}`
                    : `/shops/${selectedShopId}/members`,
                  jsonOptions(member ? 'PATCH' : 'POST', payload),
                ),
              member ? 'Permissions mises à jour.' : 'Agent ajouté.',
            )
          }
        />
      ),
    });
  };

  const openOrderForm = () => {
    setModal({
      kind: 'form',
      title: 'Créer une commande',
      content: (
        <OrderForm
          shops={shops}
          products={products}
          users={users}
          onCancel={() => setModal(null)}
          onSubmit={(payload) =>
            void mutate(
              () => apiRequest('/orders', jsonOptions('POST', payload)),
              'Commande créée.',
            )
          }
        />
      ),
    });
  };

  const navItems: Array<{ id: Section; label: string; icon: string }> = [
    { id: 'dashboard', label: 'Tableau de bord', icon: '▦' },
    ...(currentUser?.role === 'ADMIN' ? [{ id: 'shops' as const, label: 'Boutiques', icon: '▣' }] : []),
    ...(currentUser?.role === 'MERCHANT' ? [{ id: 'my-shop' as const, label: 'Ma boutique', icon: '⌂' }] : []),
    { id: 'categories', label: 'Catégories', icon: '▤' },
    { id: 'products', label: 'Produits', icon: '◇' },
    { id: 'members', label: 'Agents & permissions', icon: '♙' },
    { id: 'orders', label: 'Commandes', icon: '▱' },
    ...(currentUser?.role === 'ADMIN' && currentUser.permissions.includes('orders.view_order') ? [{ id: 'deliveries' as const, label: 'Livraisons', icon: '➜' }] : []),
    ...(currentUser?.role === 'ADMIN' || currentUser?.role === 'MERCHANT' ? [{ id: 'promotions' as const, label: 'Promotions', icon: '%' }] : []),
    ...(currentUser?.role === 'ADMIN' && currentUser.permissions.includes('users.view_user') ? [{ id: 'users' as const, label: 'Utilisateurs', icon: '♧' }] : []),
    ...(currentUser?.role === 'ADMIN' && currentUser.permissions.includes('users.view_user') ? [{ id: 'customers' as const, label: 'Clients', icon: '♙' }] : []),
    ...(currentUser?.role === 'ADMIN' && currentUser.permissions.includes('claims.view_claim') ? [{ id: 'claims' as const, label: 'Réclamations', icon: '◎' }] : []),
    ...(currentUser?.role === 'ADMIN' && currentUser.permissions.includes('users.view_user') ? [{ id: 'drivers' as const, label: 'Livreurs', icon: '➤' }] : []),
    ...(currentUser?.role === 'ADMIN' && currentUser.permissions.some((permission) => permission.startsWith('finance.')) ? [{ id: 'finance' as const, label: 'Finances', icon: '▥' }] : []),
    ...(currentUser?.role === 'ADMIN' && currentUser.permissions.includes('payments.manage_instructions') ? [{ id: 'payments' as const, label: 'Transactions', icon: '◈' }] : []),
    ...(currentUser?.role === 'ADMIN' && currentUser.permissions.includes('users.view_user') ? [{ id: 'cash-collections' as const, label: 'Encaissements COD', icon: '▣' }] : []),

  ];

  if (loading) {
    return <CenteredMessage title="Chargement" message="Connexion au backend…" />;
  }

  if (!currentUser) {
    const submitAuth = authMode === 'login'
      ? submitLogin
      : authMode === 'forgot'
        ? submitForgotPassword
        : authMode === 'reset'
          ? submitResetPassword
          : authMode === 'mfa-verify'
            ? submitMfaVerification
            : submitMfaSetup;
    return (
      <div className="auth-shell">
        <form className="auth-panel auth-form" onSubmit={authMode === 'mfa-recovery' ? (event) => event.preventDefault() : submitAuth}>
          <Brand />
          <h2>{authMode === 'login' ? 'Connexion administration' : authMode === 'forgot' ? 'Mot de passe oublié' : authMode === 'reset' ? 'Créer un nouveau mot de passe' : authMode === 'mfa-verify' ? 'Vérification de sécurité' : authMode === 'mfa-setup' ? 'Activer la double authentification' : 'Codes de récupération'}</h2>
          {authMode === 'login' && (
            <>
              <label>
                Pseudo ou adresse e-mail
                <input
                  autoFocus
                  autoComplete="username"
                  value={login.identifier}
                  onChange={(event) => setLogin({ ...login, identifier: event.target.value })}
                  required
                />
              </label>
              <label>
                Mot de passe
                <input
                  type="password"
                  autoComplete="current-password"
                  value={login.password}
                  onChange={(event) => setLogin({ ...login, password: event.target.value })}
                  required
                />
              </label>
            </>
          )}
          {authMode === 'forgot' && (
            <>
              <p className="helper-text">Saisissez l’adresse e-mail associée à votre compte. Si elle correspond à un compte actif, vous recevrez un lien valable 30 minutes.</p>
              <label>
                Adresse e-mail
                <input type="email" autoComplete="email" maxLength={254} value={recoveryEmail} onChange={(event) => setRecoveryEmail(event.target.value)} required />
              </label>
            </>
          )}
          {authMode === 'reset' && (
            <>
              <p className="helper-text">Choisissez un mot de passe de 8 caractères minimum. Le lien ne peut être utilisé qu’une seule fois.</p>
              {!resetToken && <div className="error-box">Le lien est incomplet. Demandez une nouvelle réinitialisation.</div>}
              <label>
                Nouveau mot de passe
                <input type="password" autoComplete="new-password" minLength={8} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required disabled={!resetToken} />
              </label>
              <label>
                Confirmer le mot de passe
                <input type="password" autoComplete="new-password" minLength={8} maxLength={128} value={confirmNewPassword} onChange={(event) => setConfirmNewPassword(event.target.value)} required disabled={!resetToken} />
              </label>
            </>
          )}
          {authMode === 'mfa-verify' && (
            <>
              <p className="helper-text">Ouvrez votre application d’authentification et saisissez le code à 6 chiffres. Vous pouvez aussi utiliser un code de récupération à usage unique.</p>
              <label>
                Code d’authentification ou de récupération
                <input inputMode="text" autoComplete="one-time-code" maxLength={20} value={mfaCode} onChange={(event) => setMfaCode(event.target.value)} required autoFocus />
              </label>
            </>
          )}
          {authMode === 'mfa-setup' && (
            <MfaSetupFields
              secret={mfaSecret}
              otpauthUrl={mfaOtpauthUrl}
              code={mfaCode}
              onCodeChange={setMfaCode}
            />
          )}
          {authMode === 'mfa-recovery' && (
            <MfaRecoveryPanel
              recoveryCodes={mfaRecoveryCodes}
              onContinue={() => void finishMfaSetup()}
            />
          )}
          {authNotice && <div className="success-box" role="status">{authNotice}</div>}
          {error && <div className="error-box" role="alert">{error}</div>}
          {authMode !== 'mfa-recovery' && (
            <button className="primary-btn" disabled={authSubmitting || (authMode === 'reset' && !resetToken) || ((authMode === 'mfa-verify' || authMode === 'mfa-setup') && !mfaCode.trim())}>
              {authSubmitting ? 'Veuillez patienter…' : authMode === 'login' ? 'Se connecter' : authMode === 'forgot' ? 'Envoyer le lien' : authMode === 'reset' ? 'Modifier le mot de passe' : authMode === 'mfa-verify' ? 'Vérifier le code' : 'Activer la MFA'}
            </button>
          )}
          {authMode === 'login' ? (
            <button type="button" className="ghost-btn" onClick={() => {
              setRecoveryEmail(login.identifier.includes('@') ? login.identifier.trim() : '');
              setAuthNotice('');
              setError('');
              setAuthMode('forgot');
            }}>Mot de passe oublié ?</button>
          ) : authMode !== 'mfa-recovery' ? (
            <button type="button" className="ghost-btn" onClick={() => {
              setAuthMode('login');
              setAuthNotice('');
              setError('');
              setMfaToken('');
              setMfaCode('');
              setMfaSecret('');
              setMfaOtpauthUrl('');
            }}>Retour à la connexion</button>
          ) : null}
        </form>
      </div>
    );
  }

  return (
    <div className="admin-shell">
      <aside className={`sidebar ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
        <div className="sidebar-heading"><Brand /><button type="button" className="sidebar-toggle" aria-label={sidebarCollapsed ? 'Développer le menu' : 'Réduire le menu'} aria-expanded={!sidebarCollapsed} aria-controls="admin-primary-navigation" onClick={() => setSidebarCollapsed((value) => !value)}>{sidebarCollapsed ? '☰' : '‹'}</button></div>
        <nav id="admin-primary-navigation" className="nav-links" aria-label="Navigation administration">
          {navItems.map((item) => (
            <button
              type="button"
              key={item.id}
              title={sidebarCollapsed ? item.label : undefined}
              aria-current={section === item.id ? 'page' : undefined}
              className={section === item.id ? 'nav-item active' : 'nav-item'}
              onClick={() => {
                setSection(item.id);
                setSearch('');
              }}
            >
              <span className="nav-icon" aria-hidden="true">{item.icon}</span><span className="nav-label">{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-account">
          <button type="button" className={`account-profile ${section === 'profile' ? 'active' : ''}`} onClick={() => setSection('profile')} title="Mon profil">
            {currentUser.photoUrl ? <img className="account-avatar" src={currentUser.photoUrl} alt="Photo de profil" /> : <span className="account-avatar avatar-fallback">{currentUser.name.trim().charAt(0).toUpperCase()}</span>}
            <span className="account-meta"><strong>{currentUser.name}</strong><small>{currentUser.role}</small></span>
          </button>
          <button type="button" className={`account-link ${section === 'settings' ? 'active' : ''}`} onClick={() => setSection('settings')}><span className="nav-icon">⚙</span><span className="nav-label">Paramètres</span></button>
          <button type="button" className="account-link logout-btn" onClick={() => void handleLogout()} disabled={logoutSubmitting} aria-busy={logoutSubmitting}><span className="nav-icon">↪</span><span className="nav-label">{logoutSubmitting ? 'Déconnexion…' : 'Déconnexion'}</span></button>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar admin-topbar">
          <div>
            <p className="small-label">Administration</p>
            <h2>{section === 'profile' ? 'Mon profil' : section === 'settings' ? 'Paramètres' : navItems.find((item) => item.id === section)?.label}</h2>
          </div>
          {section !== 'dashboard' && (
            <label className="search-box">
              <span aria-hidden="true">⌕</span>
              <input
                aria-label="Rechercher"
                placeholder="Rechercher…"
                value={search}
                onChange={(event) => { setSearch(event.target.value); if (section === 'users') setUserPage(1); }}
              />
            </label>
          )}
          <div className="topbar-actions">
            {(currentUser.role === 'ADMIN' || currentUser.role === 'MERCHANT') && <NotificationsBell onNavigate={(target) => { setSection(target as Section); setSearch(''); }} />}
            <button className="ghost-btn" onClick={() => { void loadData(); if (section === 'users') void loadUsers(); setDashboardRefresh((value) => value + 1); }} disabled={working}>
            {working ? 'Actualisation…' : 'Actualiser'}
            </button>
          </div>
        </header>

        {error && <div className="error-box global-message">{error}</div>}
        {notice && <div className="success-box global-message">{notice}</div>}

        {section === 'drivers' && (
          <DriversModule
            search={search}
            canManageAvailability={currentUser?.permissions.includes('users.manage_user_status') ?? false}
            canViewDriverLocations={currentUser?.role === 'ADMIN' && currentUser.permissions.includes('users.view_user')}
          />
        )}

        {section === 'dashboard' && (
          <AnalyticsModule user={currentUser} profile={profile} refresh={dashboardRefresh} />
        )}

        {section === 'my-shop' && currentUser.role === 'MERCHANT' && (
          <section className="panel content-panel">
            <PanelHeader label="Espace commerçant" title="Ma boutique" action={shops[0] ? <button className="primary-btn" onClick={() => { void openShopForm(shops[0]).catch(showError); }}>Modifier ma boutique</button> : undefined} />
            {shops[0] ? <><div className="shop-owner-summary"><div><h3>{shops[0].name}</h3><p>{shops[0].region} · {shops[0].neighborhood}</p></div><Status active={isShopAvailable(shops[0])} label={isShopAvailable(shops[0]) ? 'Active' : 'En attente de validation'} /></div><p className="helper-text">Vous gérez uniquement votre boutique et les agents autorisés. La création et l’administration des comptes commerçants sont réservées à l’administration.</p></> : <div className="empty-state"><h3>Aucune boutique associée</h3><p>Contactez l’administration pour créer ou rattacher votre boutique à votre compte.</p></div>}
          </section>
        )}

        {section === 'shops' && currentUser.role === 'ADMIN' && (
          <MerchantsModule
            shops={shops}
            users={users}
            search={search}
            verification={shopVerificationFilter}
            publication={shopPublicationFilter}
            products={products}
            onVerificationChange={setShopVerificationFilter}
            onPublicationChange={setShopPublicationFilter}
            canCreate={currentUser.isSuperAdmin}
            onCreate={() => { void openShopForm().catch(showError); }}
            onView={(shop) => setModal({ kind: 'detail', title: shop.name, content: (
              <MerchantDetails
                shop={shop}
                ownerName={users.find((user) => user.id === shop.userId)?.name ?? shop.userId}
                products={products.filter((product) => product.shopId === shop.id)}
                canReviewDocuments={currentUser.permissions.includes('shops.verify_shop')}
                onTestEmail={() => apiRequest(`/shops/${shop.id}/test-email`, jsonOptions('POST', {}))}
                onApproval={() => setModal({ kind: 'form', title: `Validation : ${shop.name}`, content: (
                  <MerchantApprovalDialog
                    open
                    shopName={shop.name}
                    verified={shop.isVerified}
                    published={shop.isPublished}
                    onCancel={() => setModal(null)}
                    onConfirm={(payload) => void mutate(
                      () => apiRequest(`/shops/${shop.id}`, jsonOptions('PATCH', payload)),
                      'Statut de la boutique mis à jour.',
                    )}
                  />
                ) })}
              />
            ) })}
            onEdit={(shop) => { void openShopForm(shop).catch(showError); }}
            onDeactivate={(shop) => confirmDelete(
              'Désactiver cette boutique ? Elle sera retirée du catalogue.',
              () => apiRequest(`/shops/${shop.id}`, jsonOptions('DELETE')),
            )}
          />
        )}

        {section === 'products' && (
          <section className="panel content-panel">
            <PanelHeader
              label="Catalogue"
              title={`${products.length} produits`}
              action={<button className="primary-btn" onClick={() => openProductForm()}>Ajouter</button>}
            />
            <DataTable
              columns={['Produit', 'Catégorie', 'Boutique', 'Prix', 'Stock', 'Publication', 'Actions']}
              empty="Aucun produit trouvé."
              rows={filtered(products, (product) => `${product.name} ${product.slug}`).map((product) => {
                const productShop = shops.find((shop) => shop.id === product.shopId);
                const shopUnavailableReason = getShopUnavailableReason(productShop);
                const effectivelyAvailable =
                  product.isPublished && !shopUnavailableReason;
                const publicationBlocked = !product.isPublished && !isShopAvailable(productShop);
                return [
                <EntityTitle key="name" title={product.name} subtitle={product.slug} />,
                product.category?.name ?? categories.find((category) => category.id === product.categoryId)?.name ?? 'Non classé',
                shops.find((shop) => shop.id === product.shopId)?.name ?? product.shopId.slice(0, 8),
                money.format(Number(product.variants[0]?.price ?? 0)),
                product.variants.reduce((sum, variant) => sum + variant.stockQty, 0),
                <button
                  key="status"
                  type="button"
                  className={`availability-toggle ${effectivelyAvailable ? 'published' : ''} ${shopUnavailableReason || publicationBlocked ? 'blocked' : ''}`}
                  disabled={working || publicationBlocked}
                  aria-pressed={effectivelyAvailable}
                  title={
                    shopUnavailableReason
                      ? `Produit masqué publiquement : ${shopUnavailableReason}.`
                      : undefined
                  }
                  onClick={() => {
                    const nextState = !product.isPublished;
                    if (
                      nextState ||
                      window.confirm(
                        'Retirer ce produit du catalogue ? Il restera visible dans l’administration.',
                      )
                    ) {
                      void mutate(
                        () =>
                          apiRequest(
                            `/products/${product.id}`,
                            jsonOptions('PATCH', { isPublished: nextState }),
                          ),
                        nextState
                          ? 'Produit rendu disponible.'
                          : 'Produit retiré du catalogue.',
                      );
                    }
                  }}
                >
                  <span className="availability-dot" />
                  {effectivelyAvailable
                    ? 'Disponible'
                    : product.isPublished
                      ? 'Masqué · boutique inactive'
                      : publicationBlocked
                        ? 'Publication bloquée'
                        : 'Indisponible'}
                </button>,
                <RowActions
                  key="actions"
                  onView={() => setModal({
                    kind: 'detail',
                    title: product.name,
                    content: (
                      <ProductDetail
                        product={product}
                        onAddImages={async (files) => {
                          const uploaded = await uploadImages(files);
                          await Promise.all(
                            uploaded.map((image, index) =>
                              apiRequest(
                                `/products/${product.id}/images`,
                                jsonOptions('POST', {
                                  url: image.url,
                                  position: product.images.length + index,
                                }),
                              ),
                            ),
                          );
                          await refresh('Images ajoutées.');
                        }}
                        onSaveVariant={(variantId, payload) =>
                          mutate(
                            () => apiRequest(
                              `/products/${product.id}/variants/${variantId}`,
                              jsonOptions('PATCH', payload),
                            ),
                            'Variante mise à jour.',
                          )
                        }
                        onAddVariant={(payload) =>
                          mutate(
                            () => apiRequest(
                              `/products/${product.id}/variants`,
                              jsonOptions('POST', payload),
                            ),
                            'Variante ajoutée.',
                          )
                        }
                        onDeleteVariant={(variantId) =>
                          confirmDelete(
                            'Supprimer cette variante ?',
                            () => apiRequest(
                              `/products/${product.id}/variants/${variantId}`,
                              jsonOptions('DELETE'),
                            ),
                          )
                        }
                      />
                    ),
                  })}
                  onEdit={() => openProductForm(product)}
                  onDelete={() =>
                    confirmDelete('Supprimer définitivement ce produit ?', () =>
                      apiRequest(`/products/${product.id}`, jsonOptions('DELETE')),
                    )
                  }
                />,
                ];
              })}
            />
          </section>
        )}

        {section === 'categories' && (
          <section className="panel content-panel">
            <PanelHeader
              label="Organisation du catalogue"
              title={`${categories.length} catégories`}
              action={
                <div className="panel-actions">
                  <button className="ghost-btn" onClick={() => openCategoryForm(undefined, 'child')}>
                    Ajouter une sous-catégorie
                  </button>
                  <button className="primary-btn" onClick={() => openCategoryForm(undefined, 'parent')}>
                    Ajouter une catégorie principale
                  </button>
                </div>
              }
            />
            <DataTable
              columns={['Catégorie', 'Parent', 'Produits', 'Sous-catégories', 'Actions']}
              empty="Aucune catégorie. Commencez par ajouter une catégorie principale."
              rows={filtered(categories, (category) => `${category.name} ${category.slug} ${category.parent?.name ?? ''}`).map((category) => [
                <div key="name" className="category-tree-cell" style={{ paddingLeft: category.parent ? 22 : 0 }}>
                  <EntityTitle
                    title={category.parent ? `↳ ${category.name}` : category.name}
                    subtitle={category.slug}
                  />
                </div>,
                category.parent?.name ?? 'Catégorie principale',
                category._count?.products ?? 0,
                category._count?.children ?? 0,
                <RowActions
                  key="actions"
                  onEdit={() => openCategoryForm(category)}
                  onDelete={() =>
                    confirmDelete('Supprimer cette catégorie ?', () =>
                      apiRequest(`/categories/${category.id}`, jsonOptions('DELETE')),
                    )
                  }
                />,
              ])}
            />
          </section>
        )}

        {section === 'members' && (
          <section className="panel content-panel">
            <PanelHeader
              label="Equipe et droits"
              title="Agents de boutique"
              action={<button className="primary-btn" disabled={!selectedShopId || (currentUser.role !== 'ADMIN' && currentUser.role !== 'MERCHANT')} onClick={() => openMemberForm()}>Ajouter un agent</button>}
            />
            <label className="inline-field shop-selector">
              Boutique
              <select value={selectedShopId} disabled={currentUser.role === 'MERCHANT'} onChange={(event) => setSelectedShopId(event.target.value)}>
                {shops.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}
              </select>
            </label>
            <DataTable
              columns={['Agent', 'Téléphone', 'Rôle', 'Permissions personnalisées', 'État', 'Actions']}
              empty="Aucun agent dans cette boutique."
              rows={filtered(members, (member) => `${member.user.name} ${member.user.phone}`).map((member) => [
                <EntityTitle key="name" title={member.user.name} subtitle={member.userId} />,
                member.user.phone ?? '—',
                member.role,
                member.customPermissions.length,
                <Status key="status" active={member.isActive} />,
                <RowActions
                  key="actions"
                  onEdit={() => openMemberForm(member)}
                  onDelete={() =>
                    confirmDelete('Désactiver cet agent ?', () =>
                      apiRequest(
                        `/shops/${selectedShopId}/members/${member.id}`,
                        jsonOptions('DELETE'),
                      ),
                    )
                  }
                />,
              ])}
            />
          </section>
        )}

        {section === 'deliveries' && currentUser.role === 'ADMIN' && currentUser.permissions.includes('orders.view_order') && (
          <DeliveryOperationsModule search={search} canViewDriverLocations={currentUser.permissions.includes('users.view_user')} canAssignDrivers={currentUser.role === 'ADMIN' && currentUser.permissions.includes('orders.assign_driver') && currentUser.permissions.includes('users.view_user')} onOpenDrivers={() => { setSection('drivers'); setSearch(''); }} />
        )}

        {section === 'orders' && (
          <OrdersModule
            search={search}
            canAssignDriver={currentUser.permissions.includes('orders.assign_driver') && currentUser.role === 'ADMIN' && currentUser.permissions.includes('users.view_user')}
            canChangeStatus={currentUser.permissions.includes('orders.change_order_status')}
            canCancel={currentUser.permissions.includes('orders.cancel_order')}
          />
        )}

        {section === 'promotions' && (currentUser.role === 'ADMIN' || currentUser.role === 'MERCHANT') && (
          <PromotionsModule />
        )}

        {section === 'finance' && currentUser.role === 'ADMIN' && currentUser.permissions.some((permission) => permission.startsWith('finance.')) && (
          <FinanceModule />
        )}

        {section === 'claims' && currentUser.role === 'ADMIN' && currentUser.permissions.includes('claims.view_claim') && (
          <ClaimsModule search={search} canManage={currentUser.permissions.includes('claims.manage_claim')} canAssign={currentUser.permissions.includes('claims.manage_claim') && currentUser.permissions.includes('users.view_user')} />
        )}

        {section === 'payments' && currentUser.role === 'ADMIN' && currentUser.permissions.includes('payments.manage_instructions') && (
          <PaymentsModule search={search} />
        )}

        {section === 'cash-collections' && currentUser.role === 'ADMIN' && currentUser.permissions.includes('users.view_user') && (
          <CashCollectionsModule />
        )}

        {section === 'payment-settings' && currentUser.role === 'ADMIN' && currentUser.permissions.includes('payments.manage_instructions') && (
          <PaymentSettingsPanel />
        )}

        {section === 'profile' && <ProfilePanel user={currentUser} profile={profile} />}

        {section === 'settings' && currentUser.role === 'ADMIN' && <SettingsModule user={currentUser} onLogout={handleLogout} />}

        {section === 'settings' && currentUser.role === 'MERCHANT' && <MerchantSettingsModule user={currentUser} shop={shops.find((item) => item.userId === currentUser.id) ?? shops[0]} onLogout={handleLogout} />}

        {section === 'customers' && currentUser.role === 'ADMIN' && currentUser.permissions.includes('users.view_user') && (
          <CustomersModule search={search} canManageClaims={currentUser.permissions.includes('claims.manage_claim')} canAssignClaims={currentUser.permissions.includes('claims.manage_claim') && currentUser.permissions.includes('users.view_user')} />
        )}

        {section === 'users' && currentUser.role === 'ADMIN' && currentUser.permissions.includes('users.view_user') && (
          <UsersModule
            users={users}
            total={userTotal}
            page={userPage}
            role={userRoleFilter}
            status={userStatusFilter}
            search={search}
            currentUserId={currentUser.id}
            isSuperAdmin={currentUser.isSuperAdmin}
            canCreate={currentUser.isSuperAdmin}
            canManage={currentUser.isSuperAdmin}
            canManageStatus={currentUser.isSuperAdmin || currentUser.permissions.includes('users.manage_user_status')}
            canManagePermissions={currentUser.isSuperAdmin || currentUser.permissions.includes('users.manage_permissions')}
            onManagePermissions={(user) => void openUserPermissions(user)}
            onRoleChange={(value) => { setUserRoleFilter(value); setUserPage(1); }}
            onStatusChange={(value) => { setUserStatusFilter(value); setUserPage(1); }}
            onView={(user) => {
              void apiRequest<User>(`/users/${user.id}`).then((detail) =>
                setModal({ kind: 'detail', title: detail.name, content: <UsersDetails user={detail} /> }),
              ).catch(showError);
            }}
            onEdit={(user) => openUserForm(user)}
            onDisable={(user) => confirmDelete('Désactiver cet utilisateur ?', () =>
              apiRequest(`/users/${user.id}`, jsonOptions('DELETE')),
            )}
            onCreate={() => openUserForm()}
            onPageChange={setUserPage}
          />
        )}
      </main>

      {modal && (
        <Modal title={modal.title} onClose={() => setModal(null)}>
          {modal.content}
        </Modal>
      )}
    </div>
  );
}


function ProfilePanel({ user, profile }: { user: AuthUser; profile: AuthProfileResponse | null }) {
  return (
    <section className="panel content-panel">
      <PanelHeader label="Compte personnel" title="Mon profil" />
      <div className="profile-hero">{user.photoUrl ? <img src={user.photoUrl} alt={`Photo de ${user.name}`} /> : <span className="profile-avatar-fallback">{user.name.trim().charAt(0).toUpperCase()}</span>}<div><h3>{user.name}</h3><p>{user.role} · {user.status}</p></div></div>
      <div className="detail-grid">
        <strong>Nom complet</strong><span>{user.name}</span>
        <strong>Identifiant</strong><span>{user.username || user.id}</span>
        <strong>Téléphone</strong><span>{user.phone || 'Non renseigné'}</span>
        <strong>E-mail</strong><span>{user.email || 'Non renseigné'}</span>
        <strong>Rôle</strong><span>{user.role}</span>
        <strong>Statut du compte</strong><span>{user.status}</span>
        <strong>Compte privilégié</strong><span>{user.isSuperAdmin ? 'Oui' : 'Non'}</span>
      </div>
      {profile?.accessibleShops?.length ? (
        <>
          <h4>Boutiques accessibles</h4>
          <div className="list-stack">
            {profile.accessibleShops.map((shop) => (
              <div className="info-row" key={shop.shopId}>
                <div><strong>{shop.shopName}</strong><small>{shop.neighborhood || shop.shopSlug}</small></div>
                <span>{shop.isOwner ? 'Propriétaire' : shop.accessRole}</span>
              </div>
            ))}
          </div>
        </>
      ) : null}
      <p className="helper-text">Pour modifier les informations personnelles ou le mot de passe, contactez un administrateur tant que la procédure sécurisée de modification n'est pas activée.</p>
    </section>
  );
}

function SessionSettingsPanel({ user, profile, onLogout }: {
  user: AuthUser;
  profile: AuthProfileResponse | null;
  onLogout: () => void;
}) {
  return (
    <section className="panel content-panel">
      <PanelHeader label="Préférences et sécurité" title="Paramètres de session" />
      <div className="list-stack">
        <div className="info-row"><div><strong>Session</strong><small>Votre compte est actuellement connecté.</small></div><Status active label="Active" /></div>
        <div className="info-row"><div><strong>Compte</strong><small>{user.name} · {user.role}</small></div><span>{user.status}</span></div>
        <div className="info-row"><div><strong>Boutique active</strong><small>Contexte d'accès actuel</small></div><span>{profile?.accessibleShops?.find((shop) => shop.shopId === profile.activeShopId)?.shopName ?? 'Aucune'}</span></div>
      </div>
      <h4>Sécurité</h4>
      <p className="helper-text">Ne partagez jamais votre mot de passe ni votre session. Déconnectez-vous après chaque utilisation sur un appareil partagé.</p>
      <button className="ghost-btn" type="button" onClick={onLogout}>Se déconnecter</button>
    </section>
  );
}

function PaymentSettingsPanel() {
  const [settings, setSettings] = useState<PaymentInstructionSettings | null>(null);
  const [reason, setReason] = useState('');
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoadingSettings(true);
    setError('');
    try {
      setSettings(await apiRequest<PaymentInstructionSettings>('/payment-instructions/admin'));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chargement impossible.');
    } finally {
      setLoadingSettings(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const updateField = <K extends keyof PaymentInstructionSettings>(key: K, value: PaymentInstructionSettings[K]) => {
    setSettings((current) => current ? { ...current, [key]: value } : current);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!settings || reason.trim().length < 5) {
      setError('Indiquez un motif de modification d’au moins 5 caractères.');
      return;
    }
    if (!window.confirm('Confirmer la modification des numéros et instructions de paiement ?')) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const updated = await apiRequest<PaymentInstructionSettings>(
        '/payment-instructions/admin',
        jsonOptions('PATCH', { ...settings, reason: reason.trim() }),
      );
      setSettings(updated);
      setReason('');
      setNotice('Paramètres de paiement enregistrés. Les nouvelles instructions seront affichées aux prochains clients.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Enregistrement impossible.');
    } finally {
      setSaving(false);
    }
  };

  if (loadingSettings) return <section className="panel content-panel"><p>Chargement des paramètres de paiement…</p></section>;
  if (!settings) return <section className="panel content-panel"><PanelHeader label="Configuration financière" title="Paiements Mobile Money" /><div className="error-box">{error || 'Paramètres indisponibles.'}</div><button className="table-action" onClick={() => void load()}>Réessayer</button></section>;

  return (
    <section className="panel content-panel">
      <PanelHeader label="Configuration financière" title="Numéros de réception SuguBa" />
      <p className="notice-box">Ces coordonnées sont affichées aux clients pour les paiements manuels. Vérifiez que les comptes appartiennent bien à SuguBa avant d’activer un opérateur.</p>
      <form className="crud-form" onSubmit={submit}>
        <label>
          Numéro Orange Money
          <input required inputMode="numeric" pattern="[0-9]{8,15}" maxLength={15} value={settings.orangePhone} onChange={(event) => updateField('orangePhone', event.target.value.replace(/\D/g, ''))} />
        </label>
        <label>
          Titulaire du compte Orange
          <input maxLength={120} value={settings.orangeHolderName} onChange={(event) => updateField('orangeHolderName', event.target.value)} />
        </label>
        <label className="checkbox-field"><input type="checkbox" checked={settings.orangeEnabled} onChange={(event) => updateField('orangeEnabled', event.target.checked)} /> Orange Money disponible</label>
        <label>
          Numéro Moov Money
          <input required inputMode="numeric" pattern="[0-9]{8,15}" maxLength={15} value={settings.moovPhone} onChange={(event) => updateField('moovPhone', event.target.value.replace(/\D/g, ''))} />
        </label>
        <label>
          Titulaire du compte Moov
          <input maxLength={120} value={settings.moovHolderName} onChange={(event) => updateField('moovHolderName', event.target.value)} />
        </label>
        <label className="checkbox-field"><input type="checkbox" checked={settings.moovEnabled} onChange={(event) => updateField('moovEnabled', event.target.checked)} /> Moov Money disponible</label>
        <label className="form-wide">
          Instructions affichées au client
          <textarea required minLength={10} maxLength={1000} rows={4} value={settings.instructions} onChange={(event) => updateField('instructions', event.target.value)} />
        </label>
        <label className="form-wide">
          Motif obligatoire de la modification
          <input required minLength={5} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Ex. Changement du numéro officiel Orange Money" />
        </label>
        {error && <div className="error-box form-wide">{error}</div>}
        {notice && <div className="success-box form-wide">{notice}</div>}
        <div className="form-wide">
          <p className="small-label">Dernière modification : {new Date(settings.updatedAt).toLocaleString('fr-FR')} {settings.updatedBy?.name ? `par ${settings.updatedBy.name}` : ''}</p>
          <button className="primary-btn" disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer les paramètres'}</button>
        </div>
      </form>
    </section>
  );
}

function Brand() {
  return (
    <div className="brand-box">
      <div className="brand-mark">S</div>
      <div>
        <p className="eyebrow">Administration</p>
        <h2>SuguBa Admin</h2>
      </div>
    </div>
  );
}

function CenteredMessage({ title, message }: { title: string; message: string }) {
  return <div className="auth-shell"><div className="auth-panel"><h2>{title}</h2><p>{message}</p></div></div>;
}

function PanelHeader({ label, title, action }: { label: string; title: string; action?: ReactNode }) {
  return <div className="panel-header"><div><p className="small-label">{label}</p><h3>{title}</h3></div>{action}</div>;
}

function EntityTitle({ title, subtitle }: { title: string; subtitle: string }) {
  return <div><strong>{title}</strong><small className="cell-subtitle">{subtitle}</small></div>;
}

function Status({ active, label }: { active: boolean; label?: string }) {
  return <span className={`status-pill ${active ? 'active' : 'pending'}`}>{label ?? (active ? 'Actif' : 'Inactif')}</span>;
}

function DataTable({ columns, rows, empty }: { columns: string[]; rows: ReactNode[][]; empty: string }) {
  return (
    <div className="table-wrap">
      <table>
        <thead><tr>{columns.map((column) => <th key={column}>{column}</th>)}</tr></thead>
        <tbody>
          {rows.length === 0 ? (
            <tr><td colSpan={columns.length}><div className="empty-state">{empty}</div></td></tr>
          ) : rows.map((row, rowIndex) => (
            <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}>{cell}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RowActions({ onView, onEdit, onDelete }: { onView?: () => void; onEdit: () => void; onDelete: () => void }) {
  return (
    <div className="row-actions">
      {onView && <button className="table-action" onClick={onView}>Détails</button>}
      <button className="table-action" onClick={onEdit}>Modifier</button>
      <button className="table-action danger" onClick={onDelete}>Supprimer</button>
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div className="modal-header"><h3 id="modal-title">{title}</h3><button aria-label="Fermer" onClick={onClose}>×</button></div>
        <div className="modal-body">{children}</div>
      </section>
    </div>
  );
}

function FormActions({ onCancel, disabled = false, label = 'Enregistrer' }: { onCancel: () => void; disabled?: boolean; label?: string }) {
  return <div className="form-actions"><button type="button" className="ghost-btn" onClick={onCancel}>Annuler</button><button className="primary-btn" disabled={disabled}>{label}</button></div>;
}

function ShopForm({ shop, merchants, canReview = false, onSubmit, onCancel }: {
  shop?: Shop; merchants: User[]; canReview?: boolean; onSubmit: (payload: Record<string, unknown>) => void; onCancel: () => void;
}) {
  const [form, setForm] = useState({
    ownerId: shop?.userId ?? merchants[0]?.id ?? '',
    email: shop?.email ?? merchants.find((merchant) => merchant.id === (shop?.userId ?? merchants[0]?.id))?.email ?? '',
    name: shop?.name ?? '',
    slug: shop?.slug ?? '',
    region: shop?.region ?? '',
    neighborhood: shop?.neighborhood ?? '',
    shopPhone: shop?.shopPhone ?? '',
    description: shop?.description ?? '',
    sellerType: shop?.sellerType ?? 'RETAIL_SHOP',
    isPublished: shop?.isPublished ?? false,
    isVerified: shop?.isVerified ?? false,
    merchantCode: shop?.merchantCode ?? '',
    merchantCodeProvider: shop?.merchantCodeProvider ?? '',
  });
  const [bannerUrls, setBannerUrls] = useState<string[]>(shop?.bannerUrls?.length ? shop.bannerUrls : shop?.bannerUrl ? [shop.bannerUrl] : []);
  const [bannerFiles, setBannerFiles] = useState<File[]>([]);
  const [uploadingBanners, setUploadingBanners] = useState(false);
  const [bannerError, setBannerError] = useState('');
  const defaultWeeklyHours = {
    monday: { closed: false, intervals: [{ open: '08:00', close: '18:00' }] },
    tuesday: { closed: false, intervals: [{ open: '08:00', close: '18:00' }] },
    wednesday: { closed: false, intervals: [{ open: '08:00', close: '18:00' }] },
    thursday: { closed: false, intervals: [{ open: '08:00', close: '18:00' }] },
    friday: { closed: false, intervals: [{ open: '08:00', close: '18:00' }] },
    saturday: { closed: false, intervals: [{ open: '08:00', close: '14:00' }] },
    sunday: { closed: true, intervals: [] },
  };
  const [weeklyHours, setWeeklyHours] = useState<NonNullable<Shop['weeklyHours']>>(shop?.weeklyHours ?? defaultWeeklyHours);
  const days = [
    ['monday', 'Lundi'], ['tuesday', 'Mardi'], ['wednesday', 'Mercredi'],
    ['thursday', 'Jeudi'], ['friday', 'Vendredi'], ['saturday', 'Samedi'], ['sunday', 'Dimanche'],
  ] as const;
  const update = (key: keyof typeof form, value: string | boolean) => setForm((current) => ({ ...current, [key]: value }));
  const submit = async () => {
    setBannerError('');
    setUploadingBanners(true);
    try {
      const uploaded = await uploadImages(bannerFiles.slice(0, Math.max(0, 10 - bannerUrls.length)));
      const nextBannerUrls = [...bannerUrls, ...uploaded.map((image) => image.url)].slice(0, 10);
      const payload = {
        ...form,
        slug: form.slug.trim() || undefined,
        merchantCode: form.merchantCode.trim() || undefined,
        merchantCodeProvider: form.merchantCodeProvider.trim() || undefined,
        email: form.email.trim() || undefined,
        bannerUrls: nextBannerUrls,
        weeklyHours,
      };
    // La création ne doit jamais valider ou publier directement une boutique.
    if (!shop) {
      const creationPayload: Partial<typeof payload> = { ...payload };
      delete creationPayload.isVerified;
      delete creationPayload.isPublished;
      onSubmit(creationPayload);
      return;
    }
    // Le propriétaire n'est sélectionnable qu'à la création.
    // Ne pas envoyer ownerId lors d'une simple modification de la boutique.
    const updatePayload: Partial<typeof payload> = { ...payload };
    delete updatePayload.ownerId;
    // Un marchand peut modifier le profil de sa boutique, mais ne peut ni
    // vérifier ni publier celle-ci. Ces champs ne doivent être envoyés
    // que depuis le formulaire de modération administrateur.
    if (!canReview) {
      delete updatePayload.isVerified;
      delete updatePayload.isPublished;
    }
    onSubmit(updatePayload);
    } catch (error) {
      setBannerError(error instanceof Error ? error.message : 'Impossible de téléverser les bannières.');
    } finally {
      setUploadingBanners(false);
    }
  };
  return (
    <form className="crud-form" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      {!shop && <label>Propriétaire<select required value={form.ownerId} onChange={(e) => { const ownerId = e.target.value; setForm((current) => ({ ...current, ownerId, email: merchants.find((merchant) => merchant.id === ownerId)?.email ?? '' })); }}>{merchants.map((merchant) => <option key={merchant.id} value={merchant.id}>{merchant.name}</option>)}</select></label>}
      <label>Nom<input required minLength={2} value={form.name} onChange={(e) => update('name', e.target.value)} /></label>
      <label>Slug<input value={form.slug} onChange={(e) => update('slug', e.target.value)} placeholder="auto-généré" /></label>
      <label>Région<input required minLength={2} maxLength={100} value={form.region} onChange={(e) => update('region', e.target.value)} /></label>
      <label>Quartier<input required minLength={2} maxLength={100} value={form.neighborhood} onChange={(e) => update('neighborhood', e.target.value)} /></label>
      <label>Téléphone<input required minLength={8} maxLength={30} pattern="[0-9+()\\s-]+" title="Saisissez un numéro valide d’au moins 8 caractères." value={form.shopPhone} onChange={(e) => update('shopPhone', e.target.value)} /></label>
      <label>Adresse e-mail<input type="email" maxLength={128} value={form.email} onChange={(e) => update('email', e.target.value)} placeholder="E-mail du propriétaire par défaut" /></label>
      <label>Type<select value={form.sellerType} onChange={(e) => update('sellerType', e.target.value)}><option>RETAIL_SHOP</option><option>WHOLESALER</option><option>INDIVIDUAL</option><option>MANUFACTURER</option></select></label>
      <label>Code marchand (si disponible)<input value={form.merchantCode} onChange={(e) => update('merchantCode', e.target.value)} placeholder="Code fourni par un opérateur ou organisme" /></label>
      <div className="form-wide">
        <span className="field-label">Opérateur ou organisme émetteur</span>
        <div className="checkbox-options">
          {['Orange Money', 'Moov Money', 'Wave', 'Autre'].map((provider) => (
            <label className="checkbox-field" key={provider}>
              <input type="checkbox" checked={form.merchantCodeProvider === provider} onChange={(e) => update('merchantCodeProvider', e.target.checked ? provider : '')} />
              {provider}
            </label>
          ))}
        </div>
      </div>
      <label className="form-wide">Description<textarea value={form.description} onChange={(e) => update('description', e.target.value)} /></label>
      <section className="form-wide">
        <span className="field-label">Bannières de la boutique (10 maximum)</span>
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => {
          const selected = Array.from(event.target.files ?? []);
          setBannerFiles((current) => [...current, ...selected].slice(0, Math.max(0, 10 - bannerUrls.length - current.length)));
          event.currentTarget.value = '';
        }} />
        <div className="image-previews">
          {bannerUrls.map((url, index) => <div className="image-preview" key={url + index}>
            <img src={url} alt={`Bannière ${index + 1}`} />
            <button type="button" onClick={() => setBannerUrls((current) => current.filter((_, itemIndex) => itemIndex !== index))}>Retirer</button>
          </div>)}
          {bannerFiles.map((file, index) => <div className="image-preview" key={file.name + index}>
            <span>{file.name}</span><button type="button" onClick={() => setBannerFiles((current) => current.filter((_, itemIndex) => itemIndex !== index))}>Retirer</button>
          </div>)}
        </div>
        <small>Les images défileront automatiquement sur la fiche publique.</small>
        {bannerError && <p className="error" role="alert">{bannerError}</p>}
      </section>
      <section className="form-wide">
        <span className="field-label">Horaires d’ouverture hebdomadaires</span>
        <div className="shop-weekly-hours-editor">
          {days.map(([day, label]) => {
            const value = weeklyHours[day] ?? { closed: true, intervals: [] };
            const interval = value.intervals[0] ?? { open: '08:00', close: '18:00' };
            return <div className="shop-hours-day" key={day}>
              <strong>{label}</strong>
              <label className="checkbox-field"><input type="checkbox" checked={value.closed} onChange={(event) => setWeeklyHours((current) => ({ ...current, [day]: { ...value, closed: event.target.checked, intervals: event.target.checked ? [] : [interval] } }))} /> Fermé</label>
              {!value.closed && <>
                <label>Ouverture<input type="time" value={interval.open} onChange={(event) => setWeeklyHours((current) => ({ ...current, [day]: { ...value, intervals: [{ ...interval, open: event.target.value }] } }))} /></label>
                <label>Fermeture<input type="time" value={interval.close} onChange={(event) => setWeeklyHours((current) => ({ ...current, [day]: { ...value, intervals: [{ ...interval, close: event.target.value }] } }))} /></label>
              </>}
            </div>;
          })}
        </div>
        <small>Fuseau horaire : Bamako (GMT).</small>
      </section>
      {shop && canReview && <>
        <label className="checkbox-field"><input type="checkbox" checked={form.isVerified} onChange={(e) => setForm((current) => ({ ...current, isVerified: e.target.checked, isPublished: e.target.checked ? current.isPublished : false }))} /> Vérifiée</label>
        <label className="checkbox-field"><input type="checkbox" checked={form.isPublished} disabled={!form.isVerified} onChange={(e) => update('isPublished', e.target.checked)} /> Publiée</label>
        {!form.isVerified && <p className="form-wide warning-box">La boutique doit être vérifiée avant de pouvoir être publiée.</p>}
      </>}
      {shop ? <MerchantDocumentsPanel shopId={shop.id} canReview={canReview} /> : <p className="form-wide">Enregistrez d’abord la boutique pour pouvoir joindre les justificatifs.</p>}
      <FormActions onCancel={onCancel} disabled={uploadingBanners} label={uploadingBanners ? 'Téléversement…' : 'Enregistrer'} />
    </form>
  );
}

function CategoryForm({ category, categories, mode = 'edit', onSubmit, onCancel }: {
  category?: Category;
  categories: Category[];
  mode?: 'parent' | 'child' | 'edit';
  onSubmit: (payload: Record<string, unknown>) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState({
    name: category?.name ?? '',
    slug: category?.slug ?? '',
    parentId: mode === 'parent' ? '' : category?.parentId ?? '',
  });
  const isParent = mode === 'parent';
  const requiresParent = mode === 'child';

  // A category cannot be assigned to itself or to one of its descendants.
  const excludedParentIds = new Set<string>();
  if (category) {
    excludedParentIds.add(category.id);
    let changed = true;
    while (changed) {
      changed = false;
      for (const item of categories) {
        if (item.parentId && excludedParentIds.has(item.parentId) && !excludedParentIds.has(item.id)) {
          excludedParentIds.add(item.id);
          changed = true;
        }
      }
    }
  }
  const availableParents = categories.filter((item) => !excludedParentIds.has(item.id));
  return (
    <form
      className="crud-form"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({
          name: form.name,
          slug: form.slug || undefined,
          parentId: isParent ? null : form.parentId || null,
        });
      }}
    >
      <label>
        Nom
        <input required minLength={2} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder={isParent ? 'Ex. Électronique' : 'Ex. Téléphones'} />
      </label>
      <label>
        Slug
        <input value={form.slug} onChange={(event) => setForm({ ...form, slug: event.target.value })} placeholder="auto-généré" />
      </label>
      {isParent ? (
        <div className="form-wide notice-box">
          Cette catégorie sera créée à la racine du catalogue, sans catégorie parente.
        </div>
      ) : (
        <label className="form-wide">
          Catégorie parente
          <select
            required={requiresParent}
            value={form.parentId}
            onChange={(event) => setForm({ ...form, parentId: event.target.value })}
          >
            {!requiresParent && <option value="">Aucune (catégorie principale)</option>}
            {availableParents
              .map((item) => <option key={item.id} value={item.id}>{item.parent ? `${item.parent.name} / ` : ''}{item.name}</option>)}
          </select>
          {requiresParent && <small>Choisissez la catégorie dans laquelle cette sous-catégorie sera rangée.</small>}
        </label>
      )}
      <FormActions onCancel={onCancel} />
    </form>
  );
}

function ImagePreviews({ files, urls = [] }: { files: File[]; urls?: string[] }) {
  const [previews, setPreviews] = useState<string[]>([]);
  useEffect(() => {
    const next = files.map((file) => URL.createObjectURL(file));
    setPreviews(next);
    return () => next.forEach((url) => URL.revokeObjectURL(url));
  }, [files]);
  return (
    <div className="image-previews form-wide" aria-label="Aperçu des images">
      {[...urls, ...previews].map((url, index) => (
        <img key={`${url}-${index}`} src={url} alt={`Aperçu ${index + 1}`} />
      ))}
    </div>
  );
}

function ProductForm({ product, shops, categories, onSubmit, onCancel }: {
  product?: Product; shops: Shop[]; categories: Category[]; onSubmit: (payload: Record<string, unknown>) => void; onCancel: () => void;
}) {
  const variant = product?.variants[0];
  const [files, setFiles] = useState<File[]>([]);
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(Boolean(product?.slug));
  const [validationError, setValidationError] = useState('');
  const [form, setForm] = useState({
    shopId: product?.shopId ?? shops[0]?.id ?? '',
    categoryId: product?.categoryId ?? '',
    name: product?.name ?? '',
    slug: product?.slug ?? '',
    description: product?.description ?? '',
    minOrderQty: product?.minOrderQty ?? 1,
    isPublished: product?.isPublished ?? false,
    price: Number(variant?.price ?? 0),
    stockQty: variant?.stockQty ?? 0,
  });
  const selectedShop = shops.find(
    (shop) => shop.id === (product?.shopId ?? form.shopId),
  );
  const makeSlug = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const submit = async () => {
    const normalizedName = form.name.trim();
    const finalSlug = (form.slug.trim() || makeSlug(normalizedName)).slice(0, 120);
    if (normalizedName.length < 2) {
      setValidationError('Le nom du produit doit contenir au moins 2 caractères (hors espaces).');
      return;
    }
    if (finalSlug.length < 2) {
      setValidationError('Le slug doit contenir au moins 2 caractères. Saisissez un nom de produit valide.');
      return;
    }
    setValidationError('');
    const uploaded = product ? [] : await uploadImages(files);
    if (product) {
      onSubmit({
        name: normalizedName,
        slug: finalSlug,
        description: form.description,
        minOrderQty: Number(form.minOrderQty),
        isPublished: form.isPublished,
        categoryId: form.categoryId || null,
      });
    } else {
      onSubmit({
        shopId: form.shopId,
        categoryId: form.categoryId || undefined,
        name: form.name.trim(),
        slug: finalSlug,
        description: form.description.trim(),
        minOrderQty: Number(form.minOrderQty),
        isPublished: form.isPublished,
        variants: [{ price: Number(form.price), stockQty: Number(form.stockQty) }],
        images: uploaded.map((image, position) => ({ url: image.url, position })),
      });
    }
  };
  return (
    <form className="crud-form" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      {validationError && <div className="form-wide error-box" role="alert">{validationError}</div>}
      {!product && <label>Boutique<select required value={form.shopId} onChange={(e) => setForm({ ...form, shopId: e.target.value })}>{shops.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}</select></label>}
      <label>Nom<input required minLength={2} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value, ...(!slugManuallyEdited ? { slug: makeSlug(e.target.value) } : {}) })} /></label>
      <label>Catégorie<select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}><option value="">Non classé</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.parent ? `${category.parent.name} / ` : ''}{category.name}</option>)}</select></label>
      <label>Slug<input value={form.slug} onChange={(e) => { setSlugManuallyEdited(true); setForm({ ...form, slug: e.target.value }); }} placeholder="Généré automatiquement depuis le nom" /></label>
      <label>Quantité minimale<input type="number" min={1} value={form.minOrderQty} onChange={(e) => setForm({ ...form, minOrderQty: Number(e.target.value) })} /></label>
      {!product && <><label>Prix<input type="number" min={1} required value={form.price} onChange={(e) => setForm({ ...form, price: Number(e.target.value) })} /></label><label>Stock<input type="number" min={0} required value={form.stockQty} onChange={(e) => setForm({ ...form, stockQty: Number(e.target.value) })} /></label></>}
      <label className="form-wide">Description<textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
      {!product && <label className="form-wide">Images du produit (plusieurs possibles)<input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(e) => setFiles(Array.from(e.target.files ?? []))} /></label>}
      {!product && files.length > 0 && <ImagePreviews files={files} />}
      <label className="checkbox-field"><input type="checkbox" checked={form.isPublished} disabled={!form.isPublished && !isShopAvailable(selectedShop)} onChange={(e) => setForm({ ...form, isPublished: e.target.checked })} /> Publier</label>
      {!form.isPublished && !isShopAvailable(selectedShop) && <div className="form-wide warning-box">Publication impossible : {getShopUnavailableReason(selectedShop)}.</div>}
      <FormActions onCancel={onCancel} />
    </form>
  );
}

function UserForm({ user, canManageRole = true, canManageStatus = true, onSubmit, onCancel }: {
  user?: User;
  canManageRole?: boolean;
  canManageStatus?: boolean;
  onSubmit: (payload: Record<string, unknown>) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState({
    name: user?.name ?? '', username: user?.username ?? '', phone: user?.phone ?? '', email: user?.email ?? '',
    role: user?.role ?? 'CLIENT' as Role, status: user?.status ?? 'ACTIVE' as UserStatus, password: '',
  });
  const [photo, setPhoto] = useState<File | null>(null);
  const submit = async () => {
    const uploaded = photo ? await uploadImages([photo]) : [];
    const payload = {
      ...form,
      username: form.username || undefined,
      phone: form.phone.trim() || undefined,
      email: form.email.trim() || (user ? null : undefined),
      status: user && form.status === user.status ? undefined : form.status,
      password: form.password || undefined,
      photoUrl: uploaded[0]?.url ?? user?.photoUrl,
    };
    onSubmit(payload);
  };
  return (
    <form className="crud-form" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <label>Nom<input required minLength={2} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
      <label>Pseudo<input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></label>
      <label>Adresse e-mail<input type="email" maxLength={254} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
      <label>Téléphone<input required={!user || Boolean(user.phone)} minLength={6} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
      <label>Rôle<select value={form.role} disabled={Boolean(user) && !canManageRole} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>{ROLES.map((role) => <option key={role}>{role}</option>)}</select>{Boolean(user) && !canManageRole && <small>Seul le superadmin peut modifier le rôle.</small>}</label>
      <label>Statut<select value={form.status} disabled={Boolean(user) && !canManageStatus} onChange={(e) => setForm({ ...form, status: e.target.value as UserStatus })}>{USER_STATUSES.map((status) => <option key={status}>{status}</option>)}</select>{Boolean(user) && !canManageStatus && <small>Permission de gestion du statut requise.</small>}</label>
      <label>{user ? 'Nouveau mot de passe (optionnel)' : 'Mot de passe'}<input type="password" required={!user} minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></label>
      <label>Photo de profil<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} /></label>
      {(photo || user?.photoUrl) && <ImagePreviews files={photo ? [photo] : []} urls={user?.photoUrl ? [user.photoUrl] : []} />}
      <div className="form-wide notice-box">Les permissions de base sont attribuées automatiquement selon le rôle.</div>
      <FormActions onCancel={onCancel} />
    </form>
  );
}

function UserPermissionsForm({ user, catalog, onSubmit, onCancel }: {
  user: User;
  catalog: Array<{ code: string; editable: boolean }>;
  onSubmit: (permissions: string[]) => void;
  onCancel: () => void;
}) {
  const [selected, setSelected] = useState(user.permissions);
  const toggle = (code: string) => setSelected((current) =>
    current.includes(code) ? current.filter((entry) => entry !== code) : [...current, code],
  );
  return (
    <form className="crud-form" onSubmit={(event) => { event.preventDefault(); onSubmit(selected); }}>
      <p className="form-wide">Ces droits globaux restent limités par le rôle et les accès aux boutiques. Les permissions attribuées par un propriétaire restent valables dans sa boutique.</p>
      <p className="form-wide">Les permissions d’abonnement ne sont pas encore modifiables. Le catalogue public reste accessible à tous.</p>
      <fieldset className="permission-picker form-wide">
        <legend>Permissions effectives</legend>
        {catalog.map(({ code, editable }) => <label key={code}><input type="checkbox" checked={selected.includes(code)} disabled={!editable} onChange={() => toggle(code)} />{code}{!editable && ' (indisponible)'}</label>)}
      </fieldset>
      <FormActions onCancel={onCancel} />
    </form>
  );
}

function MemberForm({ member, onSubmit, onCancel }: {
  member?: Member; onSubmit: (payload: Record<string, unknown>) => void; onCancel: () => void;
}) {
  const [form, setForm] = useState({
    phone: member?.user.phone ?? '', name: member?.user.name ?? '',
    role: member?.role ?? 'SALES_AGENT' as Member['role'],
    customPermissions: member?.customPermissions ?? [], isActive: member?.isActive ?? true,
  });
  const togglePermission = (permission: string) => setForm((current) => ({
    ...current,
    customPermissions: current.customPermissions.includes(permission)
      ? current.customPermissions.filter((item) => item !== permission)
      : [...current.customPermissions, permission],
  }));
  return (
    <form className="crud-form" onSubmit={(event) => {
      event.preventDefault();
      onSubmit(member ? { role: form.role, customPermissions: form.customPermissions, isActive: form.isActive } : form);
    }}>
      {!member && <><label>Nom<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label><label>Téléphone<input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label></>}
      <label>Rôle agent<select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Member['role'] })}>{MEMBER_ROLES.map((role) => <option key={role}>{role}</option>)}</select></label>
      {member && <label className="checkbox-field"><input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} /> Agent actif</label>}
      <fieldset className="permission-picker form-wide"><legend>Permissions personnalisées</legend>{PERMISSIONS.map((permission) => <label key={permission}><input type="checkbox" checked={form.customPermissions.includes(permission)} onChange={() => togglePermission(permission)} />{permission}</label>)}</fieldset>
      <FormActions onCancel={onCancel} />
    </form>
  );
}

function OrderForm({ shops, products, users, onSubmit, onCancel }: {
  shops: Shop[]; products: Product[]; users: User[]; onSubmit: (payload: Record<string, unknown>) => void; onCancel: () => void;
}) {
  const [shopId, setShopId] = useState(shops[0]?.id ?? '');
  const [customerId, setCustomerId] = useState(users.find((user) => user.role === 'CLIENT')?.id ?? '');
  const variants = products.filter((product) => product.shopId === shopId).flatMap((product) => product.variants.map((variant) => ({ product, variant })));
  const [variantId, setVariantId] = useState(variants[0]?.variant.id ?? '');
  const [quantity, setQuantity] = useState(1);
  const paymentMethod = 'MOBILE_MONEY';
  const selected = variants.find(({ variant }) => variant.id === variantId);
  const total = selected ? variantTotal(selected.variant, quantity) : 0;
  return (
    <form className="crud-form" onSubmit={(event) => { event.preventDefault(); onSubmit({ customerId, shopId, paymentMethod, items: [{ variantId, quantity, expectedTotalPrice: total }] }); }}>
      <label>Client<select required value={customerId} onChange={(e) => setCustomerId(e.target.value)}>{users.filter((user) => user.role === 'CLIENT' && user.status === 'ACTIVE').map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}</select></label>
      <label>Boutique<select required value={shopId} onChange={(e) => { setShopId(e.target.value); const nextProduct = products.find((product) => product.shopId === e.target.value); setVariantId(nextProduct?.variants[0]?.id ?? ''); }}>{shops.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}</select></label>
      <label>Variante<select required value={variantId} onChange={(e) => setVariantId(e.target.value)}>{variants.map(({ product, variant }) => <option key={variant.id} value={variant.id}>{product.name} — {variant.color ?? variant.size ?? variant.id.slice(0, 8)} — {money.format(Number(variant.price))}</option>)}</select></label>
      <label>Quantité<input type="number" min={1} value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} /></label>
      <p>Total estimé : {money.format(total)} (tarifs de gros inclus)</p>
      <label>
        Paiement
        <select value={paymentMethod} disabled>
          <option value="MOBILE_MONEY">Mobile Money</option>
        </select>
      </label>
      <FormActions onCancel={onCancel} />
    </form>
  );
}

function variantTotal(variant: Product['variants'][number], quantity: number) {
  const tiers = [...variant.priceTiers].sort((a, b) => a.minQuantity - b.minQuantity);
  let unitCents = Math.round(Number(variant.price) * 100);
  let totalCents = 0;
  let start = 1;
  for (const tier of tiers) {
    if (tier.minQuantity > quantity) break;
    if (variant.pricingMode === 'PROGRESSIVE') {
      totalCents += (tier.minQuantity - start) * unitCents;
      start = tier.minQuantity;
    }
    unitCents = Math.round(Number(tier.price) * 100);
  }
  return (totalCents + (quantity - start + 1) * unitCents) / 100;
}

function ShopDetail({ shop }: { shop: Shop }) {
  const productCount = shop.products?.length ?? 0;
  const activeProducts = shop.products?.filter((product) => product.isPublished).length ?? 0;
  const stockUnits = shop.products?.flatMap((product) => product.variants).reduce((sum, variant) => sum + variant.stockQty, 0) ?? 0;
  return (
    <div>
      <div className="detail-grid">
        <dt>Identifiant</dt><dd>{shop.id}</dd>
        <dt>Propriétaire</dt><dd>{shop.userId}</dd>
        <dt>Slug</dt><dd>{shop.slug}</dd>
        <dt>Localisation</dt><dd>{shop.region}, {shop.neighborhood}</dd>
        <dt>Téléphone</dt><dd>{shop.shopPhone}</dd>
        <dt>Type de vendeur</dt><dd>{shop.sellerType}</dd>
        <dt>Vérification</dt><dd><Status active={shop.isVerified} label={shop.isVerified ? 'Vérifiée' : 'À vérifier'} />{shop.verifiedAt ? <small> · {new Date(shop.verifiedAt).toLocaleString('fr-FR')}</small> : null}</dd>
        <dt>Vérifiée par</dt><dd>{shop.verifiedById ?? '—'}</dd>
        <dt>Motif de vérification</dt><dd>{shop.verificationReason ?? '—'}</dd>
        <dt>Publication</dt><dd><Status active={shop.isPublished} label={shop.isPublished ? 'Publiée' : 'Non publiée'} />{shop.publishedAt ? <small> · {new Date(shop.publishedAt).toLocaleString('fr-FR')}</small> : null}</dd>
        <dt>Publiée par</dt><dd>{shop.publishedById ?? '—'}</dd>
        <dt>Disponibilité</dt><dd>{isShopAvailable(shop) ? 'Visible dans le catalogue' : getShopUnavailableReason(shop)}</dd>
        <dt>Description</dt><dd>{shop.description ?? '—'}</dd>
      </div>
      <h4>Abonnement</h4>
      {shop.subscription ? (
        <dl className="detail-grid">
          <dt>Offre</dt><dd>{shop.subscription.plan}</dd>
          <dt>Statut</dt><dd>{shop.subscription.status}</dd>
          <dt>Fin</dt><dd>{shop.subscription.endsAt ? new Date(shop.subscription.endsAt).toLocaleDateString('fr-FR') : '—'}</dd>
          <dt>Limite produits</dt><dd>{shop.subscription.maxProducts ?? '—'}</dd>
          <dt>Limite agents</dt><dd>{shop.subscription.maxAgents ?? '—'}</dd>
        </dl>
      ) : <p>Aucun abonnement associé.</p>}
      <h4>Catalogue ({productCount} produits)</h4>
      <p>{activeProducts} publié(s) · {stockUnits} unité(s) en stock cumulé</p>
      {shop.products?.length ? <div className="list-stack">{shop.products.map((product) => (
        <div className="info-row" key={product.id}>
          <EntityTitle title={product.name} subtitle={product.slug} />
          <Status active={product.isPublished} label={product.isPublished ? 'Publié' : 'Brouillon'} />
        </div>
      ))}</div> : <p>Aucun produit associé dans les données reçues.</p>}
    </div>
  );
}

function ProductDetail({
  product,
  onAddImages,
  onSaveVariant,
  onAddVariant,
  onDeleteVariant,
}: {
  product: Product;
  onAddImages: (files: File[]) => Promise<void>;
  onSaveVariant: (variantId: string, payload: Record<string, unknown>) => void;
  onAddVariant: (payload: Record<string, unknown>) => void;
  onDeleteVariant: (variantId: string) => void;
}) {
  const [newVariant, setNewVariant] = useState({
    size: '',
    color: '',
    sku: '',
    price: 1,
    stockQty: 0,
  });
  const [images, setImages] = useState<File[]>([]);
  return (
    <div>
      <p>{product.description ?? 'Aucune description.'}</p>
      {product.images.length > 0 && <div className="image-grid">{product.images.map((image) => <img key={image.id} src={image.url} alt={product.name} />)}</div>}
      <form className="inline-upload" onSubmit={(event) => { event.preventDefault(); void onAddImages(images); }}>
        <input type="file" aria-label="Ajouter des images produit" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => setImages(Array.from(event.target.files ?? []))} />
        <button className="primary-btn" disabled={!images.length}>Ajouter les images</button>
      </form>
      <h4>Variantes</h4>
      <div className="list-stack">
        {product.variants.map((variant) => (
          <VariantEditor
            key={variant.id}
            variant={variant}
            canDelete={product.variants.length > 1 || !product.isPublished}
            onSave={(payload) => onSaveVariant(variant.id, payload)}
            onDelete={() => onDeleteVariant(variant.id)}
          />
        ))}
      </div>
      <h4>Ajouter une variante</h4>
      <form
        className="variant-editor"
        onSubmit={(event) => {
          event.preventDefault();
          onAddVariant(newVariant);
        }}
      >
        <input aria-label="Taille" placeholder="Taille" value={newVariant.size} onChange={(e) => setNewVariant({ ...newVariant, size: e.target.value })} />
        <input aria-label="Couleur" placeholder="Couleur" value={newVariant.color} onChange={(e) => setNewVariant({ ...newVariant, color: e.target.value })} />
        <input aria-label="SKU" placeholder="SKU" value={newVariant.sku} onChange={(e) => setNewVariant({ ...newVariant, sku: e.target.value })} />
        <input aria-label="Prix" type="number" min={1} required value={newVariant.price} onChange={(e) => setNewVariant({ ...newVariant, price: Number(e.target.value) })} />
        <input aria-label="Stock" type="number" min={0} required value={newVariant.stockQty} onChange={(e) => setNewVariant({ ...newVariant, stockQty: Number(e.target.value) })} />
        <button className="primary-btn">Ajouter</button>
      </form>
    </div>
  );
}

function VariantEditor({
  variant,
  canDelete,
  onSave,
  onDelete,
}: {
  variant: Product['variants'][number];
  canDelete: boolean;
  onSave: (payload: Record<string, unknown>) => void;
  onDelete: () => void;
}) {
  const [price, setPrice] = useState(Number(variant.price));
  const [stockQty, setStockQty] = useState(variant.stockQty);
  const [pricingMode, setPricingMode] = useState(variant.pricingMode);
  const [priceTiers, setPriceTiers] = useState(variant.priceTiers);
  return (
    <div className="variant-editor">
      <EntityTitle
        title={`${variant.color ?? ''} ${variant.size ?? ''}`.trim() || variant.sku || 'Variante'}
        subtitle={variant.id}
      />
      <label>
        Prix
        <input type="number" min={1} value={price} onChange={(e) => setPrice(Number(e.target.value))} />
      </label>
      <label>
        Stock
        <input type="number" min={0} value={stockQty} onChange={(e) => setStockQty(Number(e.target.value))} />
      </label>
      <label>
        Calcul du prix de gros
        <select value={pricingMode} onChange={(e) => setPricingMode(e.target.value as 'FLAT' | 'PROGRESSIVE')}>
          <option value="FLAT">Palier sur toutes les unités</option>
          <option value="PROGRESSIVE">Par tranches progressives</option>
        </select>
      </label>
      <div>
        <strong>Paliers de prix</strong>
        {priceTiers.map((tier, index) => (
          <div className="variant-editor" key={index}>
            <label>À partir de<input type="number" min={2} step={1} value={tier.minQuantity} onChange={(e) => setPriceTiers(priceTiers.map((item, i) => i === index ? { ...item, minQuantity: Number(e.target.value) } : item))} /></label>
            <label>Prix unitaire<input type="number" min={0.01} step="0.01" value={tier.price} onChange={(e) => setPriceTiers(priceTiers.map((item, i) => i === index ? { ...item, price: Number(e.target.value) } : item))} /></label>
            <button type="button" className="table-action danger" onClick={() => setPriceTiers(priceTiers.filter((_, i) => i !== index))}>Retirer</button>
          </div>
        ))}
        <button type="button" className="table-action" disabled={priceTiers.length >= 20} onClick={() => setPriceTiers([...priceTiers, { minQuantity: 2, price }])}>Ajouter un palier</button>
      </div>
      <button className="table-action" onClick={() => onSave({ price, stockQty, pricingMode, priceTiers })}>Enregistrer</button>
      <button className="table-action danger" disabled={!canDelete} onClick={onDelete}>Supprimer</button>
    </div>
  );
}

function OrderDetail({ order }: { order: Order }) {
  return <div><dl className="detail-grid"><dt>Client</dt><dd>{order.customerId}</dd><dt>Boutique</dt><dd>{order.shop?.name ?? order.shopId}</dd><dt>Total</dt><dd>{money.format(Number(order.totalAmount))}</dd><dt>Statut</dt><dd>{order.status}</dd></dl><h4>Articles</h4><div className="list-stack">{order.items.map((item) => <div className="info-row" key={item.id}><EntityTitle title={`Variante ${item.variantId.slice(0, 8)}`} subtitle={`Quantité ${item.quantity}`} /><strong>{money.format(Number(item.totalPrice))}</strong></div>)}</div></div>;
}

function UserDetail({ user }: { user: User }) {
  return (
    <div>
      <dl className="detail-grid">
        <dt>Identifiant</dt><dd>{user.id}</dd>
        <dt>Téléphone</dt><dd>{user.phone ?? '—'}</dd>
        <dt>Pseudo</dt><dd>{user.username ?? '—'}</dd>
        <dt>E-mail</dt><dd>{user.email ?? '—'}</dd>
        <dt>Rôle</dt><dd>{user.role}</dd>
        <dt>Statut</dt><dd>{user.status}</dd>
        <dt>Compte créé le</dt><dd>{new Date(user.createdAt).toLocaleString('fr-FR')}</dd>
        <dt>Dernière mise à jour</dt><dd>{new Date(user.updatedAt).toLocaleString('fr-FR')}</dd>
      </dl>
      {user.role === 'CLIENT' && (
        <>
          <h4>Activité client</h4>
          <div className="metric-grid">
            <div className="metric-card"><span>Commandes passées</span><strong>{user._count?.customerOrders ?? 0}</strong></div>
            <div className="metric-card"><span>Commandes traitées</span><strong>{user._count?.processedOrders ?? 0}</strong></div>
          </div>
        </>
      )}
      {user.role === 'MERCHANT' && (
        <>
          <h4>Activité commerçant</h4>
          <div className="metric-grid">
            <div className="metric-card"><span>Boutiques possédées</span><strong>{user._count?.shops ?? user.shops?.length ?? 0}</strong></div>
            <div className="metric-card"><span>Accès agent</span><strong>{user._count?.shopMemberships ?? user.shopMemberships?.length ?? 0}</strong></div>
          </div>
          {user.shops?.length ? <div className="list-stack">{user.shops.map((shop) => (
            <div className="info-row" key={shop.id}>
              <EntityTitle title={shop.name} subtitle={shop.id} />
              <Status active={shop.isVerified && shop.isPublished} label={shop.isVerified && shop.isPublished ? 'Active' : 'À régulariser'} />
            </div>
          ))}</div> : <p>Aucune boutique associée.</p>}
        </>
      )}
      <h4>Permissions globales</h4>
      <div className="permission-list">{user.permissions.map((permission) => <span className="permission-chip" key={permission}>{permission}</span>)}</div>
      <h4>Accès aux boutiques</h4>
      {user.shopMemberships?.length ? <div className="list-stack">{user.shopMemberships.map((membership) => (
        <div className="info-row" key={membership.id}>
          <EntityTitle title={membership.shop.name} subtitle={membership.role} />
          <span>{membership.isActive ? 'Actif' : 'Désactivé'} · {membership.customPermissions.length} permissions additionnelles</span>
        </div>
      ))}</div> : <p>Aucun accès agent.</p>}
    </div>
  );
}

export default App;
