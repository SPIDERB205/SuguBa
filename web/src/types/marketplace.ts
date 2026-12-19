export type Variant = {
  id: string;
  size: string | null;
  color: string | null;
  price: number | string;
  stockQty: number;
  pricingMode: 'FLAT' | 'PROGRESSIVE';
  priceTiers: Array<{ minQuantity: number; price: number }>;
};
export type Product = {
  id: string;
  shopId: string;
  createdAt: string;
  name: string;
  description: string | null;
  minOrderQty: number;
  category: { id: string; name: string } | null;
  shopCategory?: { id: string; name: string } | null;
  shop: { name: string; neighborhood?: string; region?: string; isVerified?: boolean };
  images: Array<{ url: string }>;
  variants: Variant[];
  ratingAverage: number | null;
  ratingCount: number;
  promotion?: { id: string; name: string; discountType: 'PERCENTAGE' | 'FIXED'; discountValue: number } | null;
};
export type Shop = {
  id: string;
  name: string;
  neighborhood: string;
  region: string;
  isVerified: boolean;
  description?: string | null;
  logoUrl?: string | null;
  shopPhone?: string;
  whatsappPhone?: string | null;
  openingHours?: string | null;
  returnPolicy?: string | null;
  deliveryFee?: number;
  ratingAverage?: number | null;
  ratingCount?: number;
  reviews?: Array<{ id: string; rating: number; comment: string | null; updatedAt: string; user: { name: string }; product: { name: string } }>;
  bannerUrl?: string | null;
  bannerUrls?: string[];
  weeklyHours?: Record<string, { closed: boolean; intervals: Array<{ open: string; close: string }> }> | null;
  newProductsCount?: number;
  promotionProductCount?: number;
  promotions?: Array<{
    id: string;
    name: string;
    description: string | null;
    discountType: 'PERCENTAGE' | 'FIXED';
    discountValue: number | string;
    productIds: string[];
    startsAt: string;
    endsAt: string;
  }>;
  _count?: { products: number; followers: number };
  shop_categories?: Array<{ id: string; name: string; slug: string; parentId: string | null; _count: { products: number } }>;
};
export type Category = { id: string; name: string; slug: string; parentId: string | null; _count: { products: number } };
export type Page<T> = { items: T[]; total: number; page: number; pageSize: number };
export type CartLine = { product: Product; variant: Variant; quantity: number };
export type User = { id: string; name: string; role: string };
export type Order = {
  id: string;
  customerId: string;
  status: string;
  totalAmount: number | string;
  shop: { name: string } | null;
};
export type View = 'home' | 'catalog' | 'shops' | 'cart' | 'orders' | 'product' | 'shop' | 'account' | 'favorites' | 'messages' | 'merchant-register' | 'merchant-space';
export type Conversation = { id: string; shop: { name: string }; customer: { name: string } };
export type Message = { id: string; senderId: string; body: string; createdAt: string; sender: { name: string } };
export type ApiPage<T> = { items: T[]; total: number; page: number; limit: number };

declare global {
  interface Window {
    google?: { accounts: { id: {
      initialize: (options: { client_id: string; callback: (result: { credential: string }) => void }) => void;
      renderButton: (element: HTMLElement, options: { theme: string; size: string }) => void;
    } } };
  }
}
