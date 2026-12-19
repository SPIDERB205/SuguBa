import { z } from 'zod';
import { BulkPricingMode, OrderStatus, PaymentMethod, Role, SellerType, ShopMemberRole } from '@prisma/client';

export const imageUrlSchema = z.preprocess((value) => {
  if (typeof value !== 'string') return value;
  const markdownLink = value.trim().match(/^\[(.*?)\]\((https?:\/\/.*?)\)$/i);
  return markdownLink ? markdownLink[2] : value;
}, z.string().trim().url().max(500));

export const objectIdSchema = z
  .string()
  .trim()
  .min(1, 'Le champ ne peut pas être vide.')
  .max(100, 'Le champ est trop long.');

export const loginSchema = z.object({
  id: objectIdSchema.optional(),
  identifier: z.string().trim()
    .min(2, 'Le pseudo ou l’adresse e-mail doit contenir au moins 2 caractères.')
    .max(254, 'Le pseudo ou l’adresse e-mail est trop long.').optional(),
  username: z.string().trim().min(2).max(100).optional(),
  phone: z.string().trim().min(6).max(20).optional(),
  email: z.string().trim().email().max(254).toLowerCase().optional(),
  password: z.string()
    .min(8, 'Le mot de passe doit contenir au moins 8 caractères.')
    .max(128, 'Le mot de passe doit contenir au maximum 128 caractères.'),
}).refine(
  (value) => Boolean(value.id || value.username || value.phone || value.email || value.identifier),
  { message: 'Un identifiant, e-mail, téléphone ou nom utilisateur est requis.' },
).refine(
  (value) => !value.identifier || !(value.id || value.username || value.phone || value.email),
  { message: 'Utilisez un seul type d’identifiant.' },
);

export const clientRegistrationSchema = z.object({
  name: z.string().trim().min(2).max(100),
  username: z.string().trim().min(3).max(50)
    .regex(/^[a-zA-Z][a-zA-Z0-9._-]*$/, 'Le nom d’utilisateur doit commencer par une lettre et ne contenir que des lettres, chiffres, points, tirets ou underscores.'),
  email: z.string().trim().email().max(254).toLowerCase().optional().or(z.literal('')),
  password: z.string().min(8).max(128),
});


export const merchantRegistrationSchema = z.object({
  name: z.string().trim().min(2).max(100),
  username: z.string().trim().min(3).max(50)
    .regex(/^[a-zA-Z][a-zA-Z0-9._-]*$/, 'Le nom d’utilisateur doit commencer par une lettre et ne contenir que des lettres, chiffres, points, tirets ou underscores.'),
  phone: z.string().trim().min(6).max(20).regex(/^[0-9+()\-\s]+$/, 'Le téléphone est invalide.'),
  password: z.string().min(8).max(128),
  shopName: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).optional().or(z.literal('')),
  sellerType: z.nativeEnum(SellerType).optional().default(SellerType.RETAIL_SHOP),
  region: z.string().trim().min(2).max(100),
  commune: z.string().trim().max(100).optional().or(z.literal('')),
  neighborhood: z.string().trim().min(2).max(100),
  addressLandmark: z.string().trim().max(255).optional().or(z.literal('')),
  shopPhone: z.string().trim().min(8).max(30).regex(/^[0-9+()\-\s]+$/),
  whatsappPhone: z.string().trim().max(30).optional().or(z.literal('')),
  email: z.string().trim().email().max(128).optional().or(z.literal('')),
  merchantCode: z.string().trim().max(100).optional().or(z.literal('')),
  merchantCodeProvider: z.string().trim().max(50).optional().or(z.literal('')),
  externalNotificationsConsent: z.boolean().optional().default(false),
});
export type MerchantRegistrationInput = z.infer<typeof merchantRegistrationSchema>;

export const emailOtpVerifySchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'Le code doit contenir 6 chiffres.'),
});

export const passwordResetRequestSchema = z.object({
  email: z.string().trim().email().max(254).toLowerCase(),
});

export const passwordResetSchema = z.object({
  token: z.string().trim().min(64).max(128),
  password: z.string().min(8).max(128),
});

export const mfaCodeSchema = z.object({
  code: z.string().regex(/^\d{6}$/),
});

export const mfaSetupSchema = z.object({
  setupToken: z.string().min(20).max(4096),
});

export const mfaEnableSchema = z.object({
  setupToken: z.string().min(20).max(4096),
  code: z.string().regex(/^\d{6}$/),
});

export const mfaVerifySchema = z.object({
  challengeToken: z.string().min(20).max(4096),
  code: z.string().trim().min(6).max(20),
});

export const mfaDisableSchema = z.object({
  password: z.string().min(8).max(128),
  code: z.string().regex(/^\d{6}$/),
});

export const googleLoginSchema = z.object({
  idToken: z.string().min(1).max(8192),
});

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const conversationCreateSchema = z.object({
  shopId: z.string().uuid(),
});

export const messageCreateSchema = z.object({
  body: z.string().trim().min(1).max(2000),
});

export type ClientRegistrationInput = z.infer<typeof clientRegistrationSchema>;

export const sellerTypeSchema = z.nativeEnum(SellerType);

export const createShopSchema = z.object({
  ownerId: objectIdSchema.optional(),
  name: z.string().trim().min(2).max(100),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9-]+$/i, 'Le slug ne peut contenir que des lettres, chiffres et tirets.')
    .optional()
    .or(z.literal('')),
  description: z.string().trim().max(500).optional().or(z.literal('')),
  logoUrl: imageUrlSchema.optional().or(z.literal('')),
  bannerUrl: imageUrlSchema.optional().or(z.literal('')),
  bannerUrls: z.array(imageUrlSchema).max(10).optional(),
  weeklyHours: z.record(z.string(), z.object({
    closed: z.boolean(),
    intervals: z.array(z.object({
      open: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      close: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    }).refine((range) => range.close > range.open, {
      message: 'L’heure de fermeture doit être postérieure à l’heure d’ouverture.',
    })).max(2),
  })).optional(),
  sellerType: sellerTypeSchema.optional().default(SellerType.RETAIL_SHOP),
  region: z.string().trim().min(2).max(100),
  commune: z.string().trim().max(100).optional().or(z.literal('')),
  neighborhood: z.string().trim().min(2).max(100),
  addressLandmark: z.string().trim().max(255).optional().or(z.literal('')),
  latitude: z.coerce.number().finite().optional().nullable(),
  longitude: z.coerce.number().finite().optional().nullable(),
  shopPhone: z
    .string()
    .trim()
    .min(8)
    .max(30)
    .regex(/^[0-9+()\-\s]+$/, 'Le téléphone de la boutique est invalide.'),
  whatsappPhone: z
    .string()
    .trim()
    .min(8)
    .max(30)
    .regex(/^[0-9+()\-\s]+$/, 'Le WhatsApp est invalide.')
    .optional()
    .or(z.literal('')),
  email: z.string().trim().email().max(128).optional().or(z.literal('')),
  openingHours: z.string().trim().max(200).optional().or(z.literal('')),
  returnPolicy: z.string().trim().max(500).optional().or(z.literal('')),
  deliveryFee: z.coerce.number().int().min(0).max(10000000).optional().default(0),
  payoutProvider: z.string().trim().max(50).optional().or(z.literal('')),
  payoutPhone: z.string().trim().max(30).optional().or(z.literal('')),
  merchantCode: z.string().trim().max(100).optional().or(z.literal('')),
  merchantCodeProvider: z.string().trim().max(50).optional().or(z.literal('')),
  isPublished: z.boolean().optional().default(false),
});

export const updateShopSchema = createShopSchema.partial().extend({
  isPublished: z.boolean().optional(),
  isVerified: z.boolean().optional(),
  lowStockThreshold: z.number().int().min(0).max(1000000).optional(),
});

export const shopQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(100).optional().or(z.literal('')),
  region: z.string().trim().max(100).optional().or(z.literal('')),
  neighborhood: z.string().trim().max(100).optional().or(z.literal('')),
  sellerType: sellerTypeSchema.optional(),
  isVerified: z
    .preprocess((value) => value === 'true' || value === true, z.boolean())
    .optional(),
  onlyPublished: z
    .preprocess((value) => value === 'true' || value === true, z.boolean())
    .optional()
    .default(true),
});

export const shopListQuerySchema = shopQuerySchema;

export const productListQuerySchema = z.object({
  shopId: objectIdSchema.optional(),
  q: z.string().trim().max(100).optional().or(z.literal('')),
  categoryId: objectIdSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  onlyPublished: z
    .preprocess((value) => value === 'true' || value === true, z.boolean())
    .optional()
    .default(false),
});

export const productQuerySchema = z.object({
  q: z.string().trim().max(120).optional().or(z.literal('')),
  categoryId: objectIdSchema.optional().or(z.literal('')),
  region: z.string().trim().max(100).optional().or(z.literal('')),
  neighborhood: z.string().trim().max(100).optional().or(z.literal('')),
  minPrice: z.coerce.number().nonnegative().optional(),
  maxPrice: z.coerce.number().nonnegative().optional(),
  inStockOnly: z
    .preprocess((value) => value === 'true' || value === true, z.boolean())
    .optional()
    .default(false),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const priceTiersSchema = z.array(z.object({
  minQuantity: z.coerce.number().int().min(2),
  price: z.coerce.number().positive().max(99999999.99)
    .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 0.000001, 'Le prix doit avoir au maximum deux décimales.'),
})).max(20).superRefine((tiers, context) => {
  const quantities = new Set<number>();
  for (const tier of tiers) {
    if (quantities.has(tier.minQuantity)) {
      context.addIssue({ code: 'custom', message: 'Chaque seuil doit être unique.' });
    }
    quantities.add(tier.minQuantity);
  }
});

export const variantSchema = z.object({
  size: z.string().trim().max(30).optional().or(z.literal('')),
  color: z.string().trim().max(30).optional().or(z.literal('')),
  sku: z.string().trim().max(50).optional().or(z.literal('')),
  price: z.coerce.number().positive('Le prix doit être strictement positif.'),
  stockQty: z.coerce.number().int().min(0, 'Le stock ne peut pas être négatif.'),
  pricingMode: z.nativeEnum(BulkPricingMode).optional(),
  priceTiers: priceTiersSchema.optional(),
});

export const createVariantSchema = variantSchema;

export const createProductSchema = z.object({
  shopId: objectIdSchema.optional(),
  categoryId: objectIdSchema.optional().nullable(),
  shopCategoryId: objectIdSchema.optional().nullable(),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).optional().or(z.literal('')),
  minOrderQty: z.coerce.number().int().min(1).default(1),
  isPublished: z.boolean().default(false),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(120)
    .regex(/^[a-z0-9-]+$/i, 'Le slug ne peut contenir que des lettres, chiffres et tirets.'),
  variants: z.array(variantSchema).min(1, 'Au moins une variante est requise.'),
  images: z.array(z.object({ url: imageUrlSchema, position: z.coerce.number().int().min(0).default(0) })).optional(),
});

export const updateProductSchema = z.object({
  categoryId: objectIdSchema.optional().nullable(),
  shopCategoryId: objectIdSchema.optional().nullable(),
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(500).optional().or(z.literal('')),
  minOrderQty: z.coerce.number().int().min(1).optional(),
  isPublished: z.boolean().optional(),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(120)
    .regex(/^[a-z0-9-]+$/i, 'Le slug ne peut contenir que des lettres, chiffres et tirets.')
    .optional(),
});

export const createOrderItemSchema = z.object({
  variantId: objectIdSchema,
  quantity: z.coerce.number().int().min(1, 'La quantité doit être d’au moins 1.'),
  expectedUnitPrice: z.coerce.number().finite().nonnegative().optional(),
  expectedTotalPrice: z.coerce.number().finite().nonnegative().optional(),
});

export const createOrderSchema = z.object({
  customerId: objectIdSchema.optional(),
  shopId: objectIdSchema,
  paymentMethod: z.nativeEnum(PaymentMethod),
  paymentReference: z.string().trim().max(120).optional().or(z.literal('')),
  deliveryAddress: z.string().trim().min(5).max(500).optional(),
  deliveryNeighborhood: z.string().trim().max(120).optional(),
  deliveryLatitude: z.number().finite().min(-90).max(90).optional(),
  deliveryLongitude: z.number().finite().min(-180).max(180).optional(),
  notes: z.string().trim().max(1000).optional().or(z.literal('')),
  promoCode: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9_-]+$/).optional(),
  items: z.array(createOrderItemSchema).min(1, 'La commande doit contenir au moins un article.'),
});


export const createCheckoutSchema = z.object({
  customerId: objectIdSchema.optional(),
  idempotencyKey: z.string().trim().min(16).max(128).regex(/^[a-zA-Z0-9._:-]+$/, 'La clé d’idempotence est invalide.'),
  paymentMethod: z.nativeEnum(PaymentMethod),
  deliveryAddress: z.string().trim().max(500).optional().or(z.literal('')),
  deliveryNeighborhood: z.string().trim().max(120).optional(),
  deliveryLatitude: z.number().finite().min(-90).max(90).optional(),
  deliveryLongitude: z.number().finite().min(-180).max(180).optional(),
  notes: z.string().trim().max(1000).optional().or(z.literal('')),
  promoCode: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9_-]+$/).optional(),
  items: z.array(createOrderItemSchema).min(1).max(100),
}).superRefine((value, ctx) => {
  if ((!value.deliveryAddress || value.deliveryAddress.length < 5) && value.deliveryLatitude === undefined) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['deliveryAddress'], message: 'Une adresse ou une position GPS est obligatoire.' });
  }
  if ((value.deliveryLatitude === undefined) !== (value.deliveryLongitude === undefined)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['deliveryLatitude'],
      message: 'La latitude et la longitude doivent être fournies ensemble.',
    });
  }
  const variants = new Set<string>();
  for (const [index, item] of value.items.entries()) {
    if (variants.has(item.variantId)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['items', index, 'variantId'], message: 'Une variante ne doit apparaître qu’une seule fois dans le checkout.' });
    }
    variants.add(item.variantId);
  }
});

export const updateOrderStatusSchema = z.object({
  status: z.nativeEnum(OrderStatus),
  reason: z.string().trim().min(5).max(500).optional(),
}).superRefine((value, ctx) => {
  if (value.status === OrderStatus.CANCELLED && !value.reason) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['reason'], message: 'Un motif d’annulation est obligatoire.' });
  }
});

export const orderListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.nativeEnum(OrderStatus).optional(),
  customerOnly: z.preprocess((value) => value === 'true' || value === true, z.boolean()).optional().default(false),
  shopId: z.string().uuid().optional(),
  driverId: z.string().uuid().optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  q: z.string().trim().max(100).optional(),
}).superRefine((value, ctx) => {
  if (value.from && Number.isNaN(Date.parse(`${value.from}T00:00:00.000Z`))) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['from'], message: 'Date de début invalide.' });
  }
  if (value.to && Number.isNaN(Date.parse(`${value.to}T00:00:00.000Z`))) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['to'], message: 'Date de fin invalide.' });
  }
  if (value.from && value.to && value.from > value.to) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['to'], message: 'La date de fin doit être postérieure ou égale à la date de début.' });
  }
});

export const dashboardQuerySchema = z.object({
  days: z.coerce.number().int().refine((value) => [7, 30, 90].includes(value)).default(30),
});

export const createShopMemberSchema = z.object({
  phone: z.string().trim().min(6).max(20).optional(),
  userId: objectIdSchema.optional(),
  name: z.string().trim().min(2).max(100).optional(),
  role: z.nativeEnum(ShopMemberRole).default(ShopMemberRole.SALES_AGENT),
  customPermissions: z.array(z.string().trim().min(1).max(100)).max(100).default([]),
}).refine((value) => Boolean(value.phone || value.userId), {
  message: 'Le téléphone ou l’identifiant utilisateur est requis.',
});

export const updateShopMemberSchema = z.object({
  role: z.nativeEnum(ShopMemberRole).optional(),
  customPermissions: z.array(z.string().trim().min(1).max(100)).max(100).optional(),
  isActive: z.boolean().optional(),
}).refine((value) => Object.keys(value).length > 0, {
  message: 'Au moins un champ doit être modifié.',
});

export const createUserSchema = z.object({
  phone: z.string().trim().min(6).max(20),
  username: z.string().trim().min(2).max(100).optional().or(z.literal('')),
  email: z.string().trim().email().max(254).toLowerCase().optional().or(z.literal('')),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(2).max(100),
  role: z.nativeEnum(Role),
  status: z.enum(['ACTIVE', 'PENDING', 'SUSPENDED', 'REFUSED', 'DELETED']).default('PENDING'),
  photoUrl: imageUrlSchema.optional().or(z.literal('')),
});

export const updateUserSchema = z.object({
  phone: z.string().trim().min(6).max(20).optional(),
  username: z.string().trim().min(2).max(100).nullable().optional().or(z.literal('')),
  email: z.string().trim().email().max(254).toLowerCase().nullable().optional().or(z.literal('')),
  password: z.string().min(8).max(128).optional(),
  name: z.string().trim().min(2).max(100).optional(),
  role: z.nativeEnum(Role).optional(),
  status: z.enum(['ACTIVE', 'PENDING', 'SUSPENDED', 'REFUSED', 'DELETED']).optional(),
  photoUrl: imageUrlSchema.nullable().optional().or(z.literal('')),
}).refine((value) => Object.keys(value).length > 0, {
  message: 'Au moins un champ doit être modifié.',
});

export const userListQuerySchema = z.object({
  q: z.string().trim().max(100).optional().or(z.literal('')),
  role: z.nativeEnum(Role).optional(),
  status: z.enum(['ACTIVE', 'PENDING', 'SUSPENDED', 'REFUSED', 'DELETED']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const createCategorySchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(120)
    .regex(/^[a-z0-9-]+$/i, 'Le slug est invalide.')
    .optional()
    .or(z.literal('')),
  parentId: objectIdSchema.optional().nullable().or(z.literal('')),
});

export const productReviewSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional().or(z.literal('')),
});

export const updateCategorySchema = createCategorySchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  { message: 'Au moins un champ doit être modifié.' },
);

export const publicShopQuerySchema = z.object({
  q: z.string().trim().max(100).optional().or(z.literal('')),
  neighborhood: z.string().trim().max(100).optional(),
  region: z.string().trim().max(100).optional(),
  verifiedOnly: z
    .preprocess((value) => value === 'true' || value === true, z.boolean())
    .optional()
    .default(false),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const MAX_CATALOG_OFFSET = 10_000_000;

const catalogPriceSchema = z.preprocess(
  (value) =>
    typeof value === 'string' && value.trim() === '' ? Number.NaN : value,
  z.coerce.number().finite().nonnegative(),
);

export const catalogQuerySchema = z.object({
  q: z.string().trim().max(100).optional().or(z.literal('')),
  categoryId: objectIdSchema.optional(),
  shopId: objectIdSchema.optional(),
  region: z.string().trim().max(100).optional().or(z.literal('')),
  neighborhood: z.string().trim().max(100).optional().or(z.literal('')),
  shopCategoryId: objectIdSchema.optional(),
  minPrice: catalogPriceSchema.optional(),
  maxPrice: catalogPriceSchema.optional(),
  sort: z.enum(['recommended', 'newest', 'name', 'price_asc', 'price_desc', 'best_selling', 'promotions']).default('recommended'),
  minRating: z.coerce.number().int().min(1).max(5).optional(),
  page: z.coerce
    .number()
    .int()
    .min(1)
    .refine(Number.isSafeInteger, 'Le numéro de page doit être un entier sûr.')
    .default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  inStockOnly: z
    .preprocess((value) => value === 'true' || value === true, z.boolean())
    .optional()
    .default(false),
}).superRefine((query, context) => {
  if (
    query.minPrice !== undefined &&
    query.maxPrice !== undefined &&
    query.minPrice > query.maxPrice
  ) {
    context.addIssue({
      code: 'custom',
      path: ['maxPrice'],
      message: 'Le prix maximum doit être supérieur ou égal au prix minimum.',
    });
  }
  if ((query.page - 1) * query.pageSize > MAX_CATALOG_OFFSET) {
    context.addIssue({
      code: 'custom',
      path: ['page'],
      message: 'La page demandée dépasse la limite de pagination autorisée.',
    });
  }
});

export type LoginInput = z.infer<typeof loginSchema>;
export type CreateShopInput = z.infer<typeof createShopSchema>;
export type UpdateShopInput = z.infer<typeof updateShopSchema>;
export type ShopQueryInput = z.infer<typeof shopQuerySchema>;
export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type ProductQueryInput = z.infer<typeof productQuerySchema>;
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>;
export type OrderListQueryInput = z.infer<typeof orderListQuerySchema>;
export type CatalogQueryInput = z.infer<typeof catalogQuerySchema>;
export type PublicShopQueryInput = z.infer<typeof publicShopQuerySchema>;
export type ShopListQueryInput = z.infer<typeof shopListQuerySchema>;
export type ProductListQueryInput = z.infer<typeof productListQuerySchema>;
export type VariantInput = z.infer<typeof variantSchema>;
export type CreateShopMemberInput = z.infer<typeof createShopMemberSchema>;
export type UpdateShopMemberInput = z.infer<typeof updateShopMemberSchema>;
export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type UserListQueryInput = z.infer<typeof userListQuerySchema>;
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export type ProductReviewInput = z.infer<typeof productReviewSchema>;
