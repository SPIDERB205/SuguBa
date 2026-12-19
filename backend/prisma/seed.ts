import { PrismaClient, Role, UserStatus, SellerType, MerchantPlan, SubscriptionStatus, OrderStatus, PaymentMethod, ShopMemberRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const now = new Date();
const trialEndsAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
const expiredEndsAt = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);

const adminPhone = '+22360000001';
const merchant1Phone = '+22360000002';
const merchant2Phone = '+22360000003';
const merchant3Phone = '+22360000004';
const client1Phone = '+22360000005';
const client2Phone = '+22360000006';
const driverPhone = '+22360000007';
const financeAdminPhone = '+22360000008';

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Le seed de démonstration est interdit en production.');
  }
  if (process.env.ALLOW_DEMO_SEED !== 'true') {
    throw new Error('Définissez explicitement ALLOW_DEMO_SEED=true pour autoriser les données de démonstration.');
  }
  const databaseUrl = process.env.DATABASE_URL;
  const expectedDatabase = process.env.SEED_DATABASE_NAME;
  if (!databaseUrl || !expectedDatabase) {
    throw new Error('DATABASE_URL et SEED_DATABASE_NAME sont obligatoires pour sécuriser la base cible du seed.');
  }
  let actualDatabase: string;
  try {
    actualDatabase = decodeURIComponent(new URL(databaseUrl).pathname.slice(1));
  } catch {
    throw new Error('DATABASE_URL est invalide.');
  }
  if (actualDatabase !== expectedDatabase || !/^(suguba_recette|suguba_test)$/.test(actualDatabase)) {
    throw new Error(`Seed refusé : base cible « ${actualDatabase} » non autorisée. Utilisez suguba_recette ou suguba_test et confirmez-la avec SEED_DATABASE_NAME.`);
  }
  const seedPassword = process.env.SEED_PASSWORD;
  if (!seedPassword || seedPassword.length < 12) {
    throw new Error('SEED_PASSWORD est obligatoire et doit contenir au moins 12 caractères.');
  }
  const passwordHash = await bcrypt.hash(seedPassword, 10);

  // Users
  const existingAdmin = await prisma.user.findUnique({ where: { username: 'admin' } });
  const admin = await prisma.user.upsert({
    where: existingAdmin ? { id: existingAdmin.id } : { phone: adminPhone },
    update: {
      passwordHash,
      username: 'admin',
      name: 'Admin SuguBa',
      role: Role.ADMIN,
      isSuperAdmin: true,
      status: UserStatus.ACTIVE,
      isMock: true,
      ...(existingAdmin && !existingAdmin.phone ? { phone: adminPhone } : {}),
    },
    create: {
      phone: adminPhone,
      username: 'admin',
      passwordHash,
      name: 'Admin Suguba',
      role: Role.ADMIN,
      isSuperAdmin: true,
      status: UserStatus.ACTIVE,
      isMock: true,
    },
  });

  const merchant1 = await prisma.user.upsert({
    where: { phone: merchant1Phone },
    update: { passwordHash },
    create: {
      phone: merchant1Phone,
      passwordHash,
      name: 'Moussa Diarra',
      role: Role.MERCHANT,
      status: UserStatus.ACTIVE,
      isMock: true,
    },
  });

  const merchant2 = await prisma.user.upsert({
    where: { phone: merchant2Phone },
    update: { passwordHash },
    create: {
      phone: merchant2Phone,
      passwordHash,
      name: 'Saliou Konaté',
      role: Role.MERCHANT,
      status: UserStatus.ACTIVE,
      isMock: true,
    },
  });

  const merchant3 = await prisma.user.upsert({
    where: { phone: merchant3Phone },
    update: { passwordHash },
    create: {
      phone: merchant3Phone,
      passwordHash,
      name: 'Fatouma Touré',
      role: Role.MERCHANT,
      status: UserStatus.ACTIVE,
      isMock: true,
    },
  });

  const client1 = await prisma.user.upsert({
    where: { phone: client1Phone },
    update: { passwordHash },
    create: {
      phone: client1Phone,
      passwordHash,
      name: 'Awa Traoré',
      role: Role.CLIENT,
      status: UserStatus.ACTIVE,
      isMock: true,
    },
  });

  const client2 = await prisma.user.upsert({
    where: { phone: client2Phone },
    update: { passwordHash },
    create: {
      phone: client2Phone,
      passwordHash,
      name: 'Boubacar Diaby',
      role: Role.CLIENT,
      status: UserStatus.ACTIVE,
      isMock: true,
    },
  });

  const financeAdmin = await prisma.user.upsert({
    where: { phone: financeAdminPhone },
    update: { passwordHash, name: 'Aminata Coulibaly', role: Role.ADMIN, status: UserStatus.ACTIVE, isSuperAdmin: false, isMock: true },
    create: {
      phone: financeAdminPhone,
      username: 'admin.finance',
      passwordHash,
      name: 'Aminata Coulibaly',
      role: Role.ADMIN,
      isSuperAdmin: false,
      status: UserStatus.ACTIVE,
      isMock: true,
    },
  });

  // The demo finance administrator receives only explicitly scoped finance rights.
  // Every other catalog permission is denied, overriding the broad legacy ADMIN role.
  const financePermissionCodes = [
    'finance.payments.view', 'finance.payments.manage',
    'finance.reconciliation.view', 'finance.reconciliation.import', 'finance.reconciliation.resolve',
    'finance.expenses.view', 'finance.expenses.create', 'finance.expenses.submit',
    'finance.expenses.approve', 'finance.expenses.reject', 'finance.expenses.pay',
    'finance.periods.view', 'finance.periods.create', 'finance.periods.prepare',
    'finance.periods.approve', 'finance.periods.lock',
    'finance.reporting.view', 'finance.commission.manage', 'finance.refunds.create',
    'finance.payouts.view', 'finance.payouts.reconcile', 'finance.payouts.review', 'finance.payouts.resolve',
  ];
  const permissionCatalog = await prisma.accessPermission.findMany({ select: { code: true } });
  const financePermissionSet = new Set(financePermissionCodes);
  await prisma.userPermission.deleteMany({ where: { userId: financeAdmin.id } });
  await prisma.userPermission.createMany({
    data: permissionCatalog.map(({ code }) => ({
      userId: financeAdmin.id,
      permissionCode: code,
      allowed: financePermissionSet.has(code),
    })),
  });

  const driver1 = await prisma.user.upsert({
    where: { phone: driverPhone },
    update: { passwordHash, driverAvailable: true },
    create: {
      phone: driverPhone,
      passwordHash,
      name: 'Modibo Sangaré',
      role: Role.DRIVER,
      status: UserStatus.ACTIVE,
      isMock: true,
      driverAvailable: true,
    },
  });

  // Categories tree
  const modeTextile = await prisma.category.upsert({
    where: { slug: 'mode-textile' },
    update: { name: 'Mode & Textile' },
    create: { name: 'Mode & Textile', slug: 'mode-textile' },
  });

  const electronique = await prisma.category.upsert({
    where: { slug: 'electronique' },
    update: { name: 'Électronique' },
    create: { name: 'Électronique', slug: 'electronique' },
  });

  const gros = await prisma.category.upsert({
    where: { slug: 'alimentation-gros' },
    update: { name: 'Alimentation & Gros' },
    create: { name: 'Alimentation & Gros', slug: 'alimentation-gros' },
  });

  // Shops
  const shopModeAci = await prisma.shop.upsert({
    where: { slug: 'suguba-mode-aci' },
    update: { userId: merchant1.id, name: 'SuguBa Mode ACI', isVerified: true, isPublished: true, region: 'Bamako', commune: 'District I', neighborhood: 'ACI 2000' },
    create: {
      userId: merchant1.id,
      name: 'SuguBa Mode ACI',
      slug: 'suguba-mode-aci',
      description: 'Boutique de mode et textile à ACI 2000.',
      bannerUrl: 'https://images.unsplash.com/photo-1521572267360-ee0c2909d518',
      sellerType: SellerType.RETAIL_SHOP,
      region: 'Bamako',
      commune: 'District I',
      neighborhood: 'ACI 2000',
      addressLandmark: 'Près du centre commercial ACI',
      latitude: 12.6392,
      longitude: -8.0029,
      shopPhone: '+22376123456',
      whatsappPhone: '+22376123456',
      email: 'modeaci@suguba.ml',
      isVerified: true,
      isPublished: true,
      openingHours: 'Lun-Sam: 08h-19h',
      returnPolicy: 'Politique de retour sous 7 jours',
      payoutProvider: 'ORANGE_MONEY',
      payoutPhone: '+22376123456',
    },
  });

  await prisma.merchantSubscription.upsert({
    where: { shopId: shopModeAci.id },
    update: { plan: MerchantPlan.PRO, status: SubscriptionStatus.ACTIVE, startedAt: now, endsAt: trialEndsAt, maxProducts: 200, maxAgents: 5 },
    create: {
      shopId: shopModeAci.id,
      plan: MerchantPlan.PRO,
      status: SubscriptionStatus.ACTIVE,
      startedAt: new Date(),
      endsAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
      maxProducts: 200,
      maxAgents: 5,
    },
  });

  const shopHamdallaye = await prisma.shop.upsert({
    where: { slug: 'electro-hamdallaye' },
    update: { userId: merchant2.id, name: 'Électro Hamdallaye', isVerified: false, isPublished: true, region: 'Bamako', commune: 'Hamdallaye', neighborhood: 'Hamdallaye' },
    create: {
      userId: merchant2.id,
      name: 'Électro Hamdallaye',
      slug: 'electro-hamdallaye',
      description: 'Électroménager et accessoires connectés.',
      bannerUrl: 'https://images.unsplash.com/photo-1518770660439-4636190af475',
      sellerType: SellerType.WHOLESALER,
      region: 'Bamako',
      commune: 'Hamdallaye',
      neighborhood: 'Hamdallaye',
      addressLandmark: 'À côté de la route de l’aéroport',
      latitude: 12.6500,
      longitude: -8.0100,
      shopPhone: '+22376123457',
      whatsappPhone: '+22376123457',
      email: 'hamdallaye@suguba.ml',
      isVerified: false,
      isPublished: true,
      openingHours: 'Lun-Sam: 09h-20h',
      returnPolicy: 'Retour possible dans les 3 jours',
      payoutProvider: 'MOBILE_MONEY',
      payoutPhone: '+22376123457',
    },
  });

  await prisma.merchantSubscription.upsert({
    where: { shopId: shopHamdallaye.id },
    update: { plan: MerchantPlan.STANDARD, status: SubscriptionStatus.TRIAL, startedAt: now, endsAt: trialEndsAt, maxProducts: 2, maxAgents: 1 },
    create: {
      shopId: shopHamdallaye.id,
      plan: MerchantPlan.STANDARD,
      status: SubscriptionStatus.TRIAL,
      startedAt: new Date(),
      endsAt: trialEndsAt,
      maxProducts: 2,
      maxAgents: 1,
    },
  });

  const shopBadalabougou = await prisma.shop.upsert({
    where: { slug: 'grossiste-badalabougou' },
    update: { userId: merchant3.id, name: 'Grossiste Badalabougou', isVerified: true, isPublished: true, region: 'Bamako', commune: 'Badalabougou', neighborhood: 'Badalabougou' },
    create: {
      userId: merchant3.id,
      name: 'Grossiste Badalabougou',
      slug: 'grossiste-badalabougou',
      description: 'Vente en gros de produits ménagers et alimentaires.',
      bannerUrl: 'https://images.unsplash.com/photo-1556740749-887f6717d7e4',
      sellerType: SellerType.WHOLESALER,
      region: 'Bamako',
      commune: 'Badalabougou',
      neighborhood: 'Badalabougou',
      addressLandmark: 'Boulevard Est',
      latitude: 12.6500,
      longitude: -7.9900,
      shopPhone: '+22376123458',
      whatsappPhone: '+22376123458',
      email: 'badalabougou@suguba.ml',
      isVerified: true,
      isPublished: true,
      openingHours: 'Lun-Sam: 08h-18h',
      returnPolicy: 'Aucune reprise sur certains produits',
      payoutProvider: 'ORANGE_MONEY',
      payoutPhone: '+22376123458',
    },
  });

  await prisma.merchantSubscription.upsert({
    where: { shopId: shopBadalabougou.id },
    update: { plan: MerchantPlan.STANDARD, status: SubscriptionStatus.EXPIRED, startedAt: new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000), endsAt: expiredEndsAt, maxProducts: 50, maxAgents: 1 },
    create: {
      shopId: shopBadalabougou.id,
      plan: MerchantPlan.STANDARD,
      status: SubscriptionStatus.EXPIRED,
      startedAt: new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000),
      endsAt: expiredEndsAt,
      maxProducts: 50,
      maxAgents: 1,
    },
  });

  await prisma.shopMember.upsert({
    where: { shopId_userId: { shopId: shopModeAci.id, userId: client1.id } },
    update: {
      role: ShopMemberRole.SALES_AGENT,
      customPermissions: [],
      isActive: true,
      invitedById: merchant1.id,
    },
    create: {
      shopId: shopModeAci.id,
      userId: client1.id,
      role: ShopMemberRole.SALES_AGENT,
      isActive: true,
      invitedById: merchant1.id,
    },
  });

  await prisma.shopMember.upsert({
    where: { shopId_userId: { shopId: shopModeAci.id, userId: client2.id } },
    update: {
      role: ShopMemberRole.CATALOG_AGENT,
      customPermissions: [],
      isActive: true,
      invitedById: merchant1.id,
    },
    create: {
      shopId: shopModeAci.id,
      userId: client2.id,
      role: ShopMemberRole.CATALOG_AGENT,
      isActive: true,
      invitedById: merchant1.id,
    },
  });

  // Products + variants + images for merchant 1
  const modeProduct1 = await prisma.product.upsert({
    where: { shopId_slug: { shopId: shopModeAci.id, slug: 'chemise-bambara' } },
    update: {},
    create: {
      shopId: shopModeAci.id,
      categoryId: modeTextile.id,
      name: 'Chemise Bambara',
      slug: 'chemise-bambara',
      description: 'Chemise légère pour hommes',
      minOrderQty: 1,
      isPublished: true,
      variants: {
        create: [
          { size: 'M', color: 'Noir', sku: 'CB-M-NOIR', price: 16000, stockQty: 12 },
          { size: 'L', color: 'Blanc', sku: 'CB-L-BLANC', price: 18000, stockQty: 10 },
        ],
      },
      images: {
        create: [
          { url: 'https://images.unsplash.com/photo-1521572267360-ee0c2909d518', position: 0 },
          { url: 'https://images.unsplash.com/photo-1529139574466-a303027c1d8b', position: 1 },
        ],
      },
    },
  });

  const modeProduct2 = await prisma.product.upsert({
    where: { shopId_slug: { shopId: shopModeAci.id, slug: 'robe-voile-bamako' } },
    update: {},
    create: {
      shopId: shopModeAci.id,
      categoryId: modeTextile.id,
      name: 'Robe Voile Bamako',
      slug: 'robe-voile-bamako',
      description: 'Robe élégante pour soirées',
      minOrderQty: 1,
      isPublished: true,
      variants: {
        create: [
          { size: 'S', color: 'Rouge', sku: 'RV-S-ROUGE', price: 22000, stockQty: 8 },
          { size: 'M', color: 'Noir', sku: 'RV-M-NOIR', price: 24000, stockQty: 6 },
        ],
      },
      images: {
        create: [
          { url: 'https://images.unsplash.com/photo-1496747611176-843222e1e57c', position: 0 },
          { url: 'https://images.unsplash.com/photo-1483985988355-763728e1935b', position: 1 },
        ],
      },
    },
  });

  const modeProduct3 = await prisma.product.upsert({
    where: { shopId_slug: { shopId: shopModeAci.id, slug: 'pagne-afi' } },
    update: {},
    create: {
      shopId: shopModeAci.id,
      categoryId: modeTextile.id,
      name: 'Pagne Afi',
      slug: 'pagne-afi',
      description: 'Pagne traditionnel avec finition premium',
      minOrderQty: 2,
      isPublished: true,
      variants: {
        create: [
          { size: 'Unique', color: 'Jaune', sku: 'PA-UNI-JAUNE', price: 28000, stockQty: 15 },
        ],
      },
      images: {
        create: [{ url: 'https://images.unsplash.com/photo-1524504388940-b1c1722653e1', position: 0 }],
      },
    },
  });

  const modeProduct4 = await prisma.product.upsert({
    where: { shopId_slug: { shopId: shopModeAci.id, slug: 'sac-bambara' } },
    update: {},
    create: {
      shopId: shopModeAci.id,
      categoryId: modeTextile.id,
      name: 'Sac Bambara',
      slug: 'sac-bambara',
      description: 'Sac à main de qualité',
      minOrderQty: 1,
      isPublished: true,
      variants: {
        create: [
          { size: 'Unique', color: 'Marron', sku: 'SB-UNI-MARRON', price: 19500, stockQty: 9 },
        ],
      },
      images: {
        create: [{ url: 'https://images.unsplash.com/photo-1584917865442-de89df76afd3', position: 0 }],
      },
    },
  });

  // Merchant 2 products (2, quota testing)
  const hamdallayeProduct1 = await prisma.product.upsert({
    where: { shopId_slug: { shopId: shopHamdallaye.id, slug: 'enceinte-bluetooth' } },
    update: {},
    create: {
      shopId: shopHamdallaye.id,
      categoryId: electronique.id,
      name: 'Enceinte Bluetooth',
      slug: 'enceinte-bluetooth',
      description: 'Enceinte portable 12W',
      minOrderQty: 1,
      isPublished: true,
      variants: {
        create: [{ size: 'Standard', color: 'Noir', sku: 'EB-STD-NOIR', price: 32000, stockQty: 5 }],
      },
      images: {
        create: [{ url: 'https://images.unsplash.com/photo-1518444065439-e933c06ce9cd', position: 0 }],
      },
    },
  });

  const hamdallayeProduct2 = await prisma.product.upsert({
    where: { shopId_slug: { shopId: shopHamdallaye.id, slug: 'chargeur-usb' } },
    update: {},
    create: {
      shopId: shopHamdallaye.id,
      categoryId: electronique.id,
      name: 'Chargeur USB',
      slug: 'chargeur-usb',
      description: 'Chargeur rapide type C',
      minOrderQty: 1,
      isPublished: true,
      variants: {
        create: [{ size: 'Standard', color: 'Blanc', sku: 'CU-STD-BLANC', price: 9000, stockQty: 20 }],
      },
      images: {
        create: [{ url: 'https://images.unsplash.com/photo-1583394838336-acd977736f90', position: 0 }],
      },
    },
  });

  // Merchant 3 expired shop products (must stay hidden from public catalog)
  const badalabougouProduct1 = await prisma.product.upsert({
    where: { shopId_slug: { shopId: shopBadalabougou.id, slug: 'sachet-riz-25kg' } },
    update: {},
    create: {
      shopId: shopBadalabougou.id,
      categoryId: gros.id,
      name: 'Sac de riz 25Kg',
      slug: 'sachet-riz-25kg',
      description: 'Riz local en sac 25kg',
      minOrderQty: 1,
      isPublished: true,
      variants: {
        create: [{ size: '25kg', color: 'Blanc', sku: 'RIZ-25KG', price: 18000, stockQty: 11 }],
      },
      images: {
        create: [{ url: 'https://images.unsplash.com/photo-1604908556852-3d8dfd2651d8', position: 0 }],
      },
    },
  });

  const badalabougouProduct2 = await prisma.product.upsert({
    where: { shopId_slug: { shopId: shopBadalabougou.id, slug: 'huile-vegetale-5l' } },
    update: {},
    create: {
      shopId: shopBadalabougou.id,
      categoryId: gros.id,
      name: 'Huile végétale 5L',
      slug: 'huile-vegetale-5l',
      description: 'Huile de cuisine 5 litres',
      minOrderQty: 2,
      isPublished: true,
      variants: {
        create: [{ size: '5L', color: 'Transparente', sku: 'HUILE-5L', price: 24000, stockQty: 7 }],
      },
      images: {
        create: [{ url: 'https://images.unsplash.com/photo-1576941089067-2de3c901e126', position: 0 }],
      },
    },
  });

  // Demo orders
  const firstVariant = await prisma.productVariant.findUnique({ where: { sku: 'CB-M-NOIR' } });
  const secondVariant = await prisma.productVariant.findUnique({ where: { sku: 'RV-M-NOIR' } });
  if (!firstVariant || !secondVariant) throw new Error('Variantes de démonstration introuvables.');

  const order1 = await prisma.order.upsert({
    where: { id: '00000000-0000-4000-8000-000000000001' },
    update: {
      customerId: client1.id, shopId: shopModeAci.id,
      paymentMethod: PaymentMethod.CASH_ON_DELIVERY, totalAmount: firstVariant.price,
      subtotalProducts: firstVariant.price, discountAmount: 0, deliveryFee: 0,
      notes: 'Commande COD de démonstration — livraison à effectuer',
    },
    create: {
      id: '00000000-0000-4000-8000-000000000001',
      customerId: client1.id,
      shopId: shopModeAci.id,
      status: OrderStatus.CONFIRMED,
      paymentMethod: PaymentMethod.CASH_ON_DELIVERY,
      totalAmount: firstVariant.price,
      subtotalProducts: firstVariant.price,
      discountAmount: 0,
      deliveryFee: 0,
      driverId: driver1.id,
      notes: 'Commande COD de démonstration — livraison à effectuer',
      items: {
        create: [{
          productId: modeProduct1.id,
          variantId: firstVariant!.id,
          quantity: 1,
          unitPrice: firstVariant!.price,
          totalPrice: firstVariant!.price,
        }],
      },
    },
  });

  const order2 = await prisma.order.upsert({
    where: { id: '00000000-0000-4000-8000-000000000002' },
    update: {
      customerId: client2.id, shopId: shopModeAci.id,
      paymentMethod: PaymentMethod.MOBILE_MONEY, totalAmount: secondVariant.price.mul(2),
      subtotalProducts: secondVariant.price.mul(2), discountAmount: 0, deliveryFee: 0,
      notes: 'Commande Mobile Money en attente de paiement réel',
    },
    create: {
      id: '00000000-0000-4000-8000-000000000002',
      customerId: client2.id,
      shopId: shopModeAci.id,
      status: OrderStatus.PENDING,
      paymentMethod: PaymentMethod.MOBILE_MONEY,
      totalAmount: secondVariant.price.mul(2),
      subtotalProducts: secondVariant.price.mul(2),
      discountAmount: 0,
      deliveryFee: 0,
      notes: 'Commande Mobile Money en attente de paiement réel',
      items: {
        create: [{
          productId: modeProduct2.id,
          variantId: secondVariant!.id,
          quantity: 2,
          unitPrice: secondVariant!.price,
          totalPrice: secondVariant!.price.mul(2),
        }],
      },
    },
  });

  // One-time normalization of the legacy demo states. Never roll a progressed
  // order back on subsequent seed runs.
  const existingCodPayment = await prisma.paymentTransaction.count({ where: { orderId: order1.id } });
  if (
  !order1.paidAt &&
  existingCodPayment === 0 &&
  (order1.status === OrderStatus.PENDING ||
    order1.status === OrderStatus.CONFIRMED)
) {
    await prisma.order.update({
      where: { id: order1.id },
      data: { status: OrderStatus.CONFIRMED, driverId: driver1.id, paymentReference: null },
    });
  }
  const existingMobilePayment = await prisma.paymentTransaction.count({ where: { orderId: order2.id } });
  if (!order2.paidAt && existingMobilePayment === 0) {
    await prisma.order.updateMany({
      where: { id: order2.id, paidAt: null },
      data: { status: OrderStatus.PENDING, driverId: null, paymentReference: null },
    });
  }

  // Keep the COD collection at its legitimate initial state. Verification and
  // remittance must be performed through DeliveryService, never fabricated here.
  await prisma.cashCollection.upsert({
    where: { orderId: order1.id },
    update: {
      driverId: driver1.id,
      expectedAmount: order1.totalAmount,
      currency: 'XOF',
      idempotencyKey: `cod-order:${order1.id}`,
    },
    create: {
      orderId: order1.id,
      driverId: driver1.id,
      expectedAmount: order1.totalAmount,
      currency: 'XOF',
      status: 'PENDING',
      idempotencyKey: `cod-order:${order1.id}`,
    },
  });

  // Wallet rows are created empty for dashboard coverage; balances and ledger
  // entries are only produced by payment, collection, refund and payout services.
  for (const shop of [shopModeAci, shopHamdallaye, shopBadalabougou]) {
    await prisma.merchantWallet.upsert({ where: { shopId: shop.id }, create: { shopId: shop.id, currency: 'XOF' }, update: {} });
  }

  console.log('Seed complete:', {
    admin: admin.id,
    financeAdmin: financeAdmin.id,
    merchant1: merchant1.id,
    merchant2: merchant2.id,
    merchant3: merchant3.id,
    client1: client1.id,
    client2: client2.id,
    driver1: driver1.id,
    shopModeAci: shopModeAci.id,
    shopHamdallaye: shopHamdallaye.id,
    shopBadalabougou: shopBadalabougou.id,
    orders: [order1.id, order2.id],
    shopAgents: [
      { userId: client1.id, role: ShopMemberRole.SALES_AGENT },
      { userId: client2.id, role: ShopMemberRole.CATALOG_AGENT },
    ],
  });
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
