export type Role = 'ADMIN' | 'MERCHANT' | 'CLIENT' | 'DRIVER';
export type UserStatus = 'ACTIVE' | 'PENDING' | 'SUSPENDED' | 'REFUSED' | 'DELETED';

export type AuthUser = {
  id: string;
  phone: string | null;
  email?: string | null;
  isSuperAdmin: boolean;
  username?: string | null;
  name: string;
  photoUrl?: string | null;
  role: Role;
  status: UserStatus;
  permissions: string[];
};

export type AuthProfileResponse = {
  user: AuthUser;
  permissions: string[];
  activeShopId: string | null;
  accessibleShops: ShopAccess[];
};

export type ShopAccess = {
  shopId: string;
  shopName: string;
  shopSlug: string;
  neighborhood: string;
  isOwner: boolean;
  isPublished: boolean;
  isVerified: boolean;
  accessRole: string;
  subscription: Subscription | null;
  permissions: string[];
};

export type Subscription = {
  id?: string;
  plan: string;
  status: string;
  isActive?: boolean;
  endsAt: string | null;
  maxProducts?: number;
  maxAgents?: number;
};

export type Shop = {
  id: string;
  userId: string;
  name: string;
  slug: string;
  description?: string | null;
  bannerUrl?: string | null;
  bannerUrls?: string[];
  openingHours?: string | null;
  weeklyHours?: Record<string, { closed: boolean; intervals: Array<{ open: string; close: string }> }> | null;
  region: string;
  neighborhood: string;
  shopPhone: string;
  email?: string | null;
  externalNotificationsConsent?: boolean;
  externalNotificationsConsentAt?: string | null;
  merchantCode?: string | null;
  merchantCodeProvider?: string | null;
  documents?: ShopDocument[];
  isPublished: boolean;
  isVerified: boolean;
  publishedAt?: string | null;
  publishedById?: string | null;
  verifiedAt?: string | null;
  verifiedById?: string | null;
  verificationReason?: string | null;
  sellerType: string;
  products?: Product[];
  subscription: Subscription | null;
};

export type Variant = {
  id: string;
  size?: string | null;
  color?: string | null;
  sku?: string | null;
  price: number | string;
  stockQty: number;
  pricingMode: 'FLAT' | 'PROGRESSIVE';
  priceTiers: Array<{ minQuantity: number; price: number }>;
};

export type Product = {
  id: string;
  shopId: string;
  categoryId?: string | null;
  name: string;
  slug: string;
  description?: string | null;
  minOrderQty: number;
  isPublished: boolean;
  variants: Variant[];
  images: Array<{ id: string; url: string }>;
  category?: { id: string; name: string } | null;
};

export type Order = {
  id: string;
  customerId: string;
  shopId: string;
  status: string;
  paymentMethod: string;
  totalAmount: number | string;
  notes?: string | null;
  createdAt: string;
  shop?: Shop;
  items: Array<{
    id: string;
    productId: string;
    variantId: string;
    quantity: number;
    unitPrice: number | string;
    totalPrice: number | string;
  }>;
};

export type User = {
  id: string;
  phone: string | null;
  email: string | null;
  isSuperAdmin: boolean;
  username?: string | null;
  name: string;
  role: Role;
  status: UserStatus;
  permissions: string[];
  photoUrl?: string | null;
  createdAt: string;
  updatedAt: string;
  shops?: Array<{ id: string; name: string; isPublished: boolean; isVerified: boolean }>;
  shopMemberships?: Array<{
    id: string;
    role: string;
    isActive: boolean;
    customPermissions: string[];
    shop: { id: string; name: string };
  }>;
  _count?: { shops?: number; shopMemberships?: number; customerOrders?: number; processedOrders?: number };
};

export type Category = {
  id: string;
  name: string;
  slug: string;
  parentId?: string | null;
  parent?: { id: string; name: string } | null;
  _count?: { children: number; products: number };
};

export type Member = {
  id: string;
  shopId: string;
  userId: string;
  role: 'MANAGER' | 'SALES_AGENT' | 'CATALOG_AGENT';
  customPermissions: string[];
  isActive: boolean;
  user: { id: string; name: string; phone: string | null; photoUrl?: string | null };
};

export type Paginated<T> = {
  items: T[];
  total: number;
  page: number;
  limit?: number;
  pageSize?: number;
};


export type PaymentInstructionSettings = {
  orangePhone: string;
  moovPhone: string;
  orangeHolderName: string;
  moovHolderName: string;
  orangeEnabled: boolean;
  moovEnabled: boolean;
  instructions: string;
  updatedAt: string;
  updatedBy?: { id: string; name: string } | null;
};


export type ShopDocument = {
  id: string;
  shopId: string;
  type: 'BUSINESS_REGISTRATION' | 'TAX_CERTIFICATE' | 'OWNER_IDENTITY' | 'PROOF_OF_ADDRESS' | 'OTHER';
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  originalName: string;
  mimeType: string;
  size: number;
  createdAt: string;
  reviewedAt?: string | null;
  reviewNote?: string | null;
};
