import 'utils.dart';

class User {
  const User({
    required this.id,
    required this.phone,
    required this.name,
    required this.role,
    required this.status,
    this.photoUrl,
  });

  factory User.fromJson(Map<String, dynamic> json) => User(
    id: json['id'] as String,
    phone: json['phone'] as String? ?? '',
    name: json['name'] as String? ?? '',
    photoUrl: json['photoUrl'] as String?,
    role: json['role'] as String? ?? '',
    status: json['status'] as String? ?? '',
  );

  final String id;
  final String phone;
  final String name;
  final String? photoUrl;
  final String role;
  final String status;
}

class ShopSubscription {
  const ShopSubscription({
    required this.plan,
    required this.status,
    required this.isActive,
    required this.maxProducts,
    required this.maxAgents,
    this.endsAt,
  });

  factory ShopSubscription.fromJson(Map<String, dynamic> json) =>
      ShopSubscription(
        plan: json['plan'] as String? ?? 'STANDARD',
        status: json['status'] as String? ?? 'EXPIRED',
        endsAt: asDateTime(json['endsAt']),
        isActive: json['isActive'] == true,
        maxProducts: asInt(json['maxProducts']),
        maxAgents: asInt(json['maxAgents']),
      );

  final String plan;
  final String status;
  final DateTime? endsAt;
  final bool isActive;
  final int maxProducts;
  final int maxAgents;
}

class AccessibleShop {
  const AccessibleShop({
    required this.shopId,
    required this.shopName,
    required this.shopSlug,
    required this.neighborhood,
    required this.accessRole,
    required this.isOwner,
    required this.isPublished,
    required this.isVerified,
    required this.permissions,
    this.subscription,
  });

  factory AccessibleShop.fromJson(Map<String, dynamic> json) => AccessibleShop(
    shopId: json['shopId'] as String,
    shopName: json['shopName'] as String? ?? '',
    shopSlug: json['shopSlug'] as String? ?? '',
    neighborhood: json['neighborhood'] as String? ?? '',
    accessRole: json['accessRole'] as String? ?? '',
    isOwner: json['isOwner'] == true,
    isPublished: json['isPublished'] == true,
    isVerified: json['isVerified'] == true,
    subscription: json['subscription'] is Map
        ? ShopSubscription.fromJson(
            Map<String, dynamic>.from(json['subscription'] as Map),
          )
        : null,
    permissions: List<String>.from(json['permissions'] as List? ?? const []),
  );

  final String shopId;
  final String shopName;
  final String shopSlug;
  final String neighborhood;
  final String accessRole;
  final bool isOwner;
  final bool isPublished;
  final bool isVerified;
  final ShopSubscription? subscription;
  final List<String> permissions;
}

class AuthMeResponse {
  const AuthMeResponse({
    required this.user,
    required this.permissions,
    required this.accessibleShops,
    this.activeShopId,
  });

  factory AuthMeResponse.fromJson(Map<String, dynamic> json) => AuthMeResponse(
    user: User.fromJson(Map<String, dynamic>.from(json['user'] as Map)),
    permissions: List<String>.from(json['permissions'] as List? ?? const []),
    activeShopId: json['activeShopId'] as String?,
    accessibleShops: (json['accessibleShops'] as List? ?? const [])
        .map(
          (shop) =>
              AccessibleShop.fromJson(Map<String, dynamic>.from(shop as Map)),
        )
        .toList(),
  );

  final User user;
  final List<String> permissions;
  final String? activeShopId;
  final List<AccessibleShop> accessibleShops;
}

class Shop {
  const Shop({
    required this.id,
    required this.name,
    required this.slug,
    required this.neighborhood,
    required this.shopPhone,
    this.whatsappPhone,
    this.description,
    this.logoUrl,
    this.bannerUrl,
    this.region = '',
    this.openingHours,
    this.bannerUrls = const [],
    this.weeklyHours,
    this.returnPolicy,
    this.isVerified = false,
    this.isPublished = false,
  });

  factory Shop.fromJson(Map<String, dynamic> json) => Shop(
    id: json['id'] as String,
    name: json['name'] as String? ?? '',
    slug: json['slug'] as String? ?? '',
    description: json['description'] as String?,
    logoUrl: json['logoUrl'] as String?,
    bannerUrl: json['bannerUrl'] as String?,
    region: json['region'] as String? ?? '',
    openingHours: json['openingHours'] as String?,
    bannerUrls: (json['bannerUrls'] as List? ?? const []).whereType<String>().toList(),
    weeklyHours: json['weeklyHours'] is Map ? Map<String, dynamic>.from(json['weeklyHours'] as Map) : null,
    returnPolicy: json['returnPolicy'] as String?,
    neighborhood: json['neighborhood'] as String? ?? '',
    shopPhone: (json['shopPhone'] ?? json['user']?['phone']) as String? ?? '',
    whatsappPhone: json['whatsappPhone'] as String?,
    isVerified: json['isVerified'] == true,
    isPublished: json['isPublished'] == true,
  );

  final String id;
  final String name;
  final String slug;
  final String? description;
  final String? logoUrl;
  final String? bannerUrl;
  final String region;
  final String? openingHours;
  final List<String> bannerUrls;
  final Map<String, dynamic>? weeklyHours;
  final String? returnPolicy;
  final String neighborhood;
  final String shopPhone;
  final String? whatsappPhone;
  final bool isVerified;
  final bool isPublished;
}

class Category {
  const Category({required this.id, required this.name, required this.slug});

  factory Category.fromJson(Map<String, dynamic> json) => Category(
    id: json['id'] as String,
    name: json['name'] as String? ?? '',
    slug: json['slug'] as String? ?? '',
  );

  final String id;
  final String name;
  final String slug;
}

class ProductImage {
  const ProductImage({
    required this.id,
    required this.url,
    required this.position,
  });

  factory ProductImage.fromJson(Map<String, dynamic> json) => ProductImage(
    id: json['id'] as String,
    url: json['url'] as String,
    position: asInt(json['position']),
  );

  final String id;
  final String url;
  final int position;
}

class ProductVariant {
  const ProductVariant({
    required this.id,
    required this.productId,
    required this.price,
    required this.stockQty,
    this.size,
    this.color,
    this.sku,
    this.pricingMode = 'FLAT',
    this.priceTiers = const [],
  });

  factory ProductVariant.fromJson(Map<String, dynamic> json) => ProductVariant(
    id: json['id'] as String,
    productId: json['productId'] as String? ?? '',
    size: json['size'] as String?,
    color: json['color'] as String?,
    sku: json['sku'] as String?,
    price: asDouble(json['price']),
    stockQty: asInt(json['stockQty']),
    pricingMode: json['pricingMode'] as String? ?? 'FLAT',
    priceTiers: (json['priceTiers'] as List? ?? const [])
        .map(
          (item) => PriceTier.fromJson(Map<String, dynamic>.from(item as Map)),
        )
        .toList(),
  );

  final String id;
  final String productId;
  final String? size;
  final String? color;
  final String? sku;
  final double price;
  final int stockQty;
  final String pricingMode;
  final List<PriceTier> priceTiers;

  double totalFor(int quantity) {
    final tiers = [...priceTiers]
      ..sort((a, b) => a.minQuantity.compareTo(b.minQuantity));
    var unitCents = (price * 100).round();
    if (pricingMode == 'FLAT') {
      for (final tier in tiers) {
        if (tier.minQuantity <= quantity) {
          unitCents = (tier.price * 100).round();
        }
      }
      return unitCents * quantity / 100;
    }
    var totalCents = 0;
    var start = 1;
    for (final tier in tiers) {
      if (tier.minQuantity > quantity) break;
      totalCents += (tier.minQuantity - start) * unitCents;
      start = tier.minQuantity;
      unitCents = (tier.price * 100).round();
    }
    return (totalCents + (quantity - start + 1) * unitCents) / 100;
  }
}

class PriceTier {
  const PriceTier({required this.minQuantity, required this.price});

  factory PriceTier.fromJson(Map<String, dynamic> json) => PriceTier(
    minQuantity: asInt(json['minQuantity']),
    price: asDouble(json['price']),
  );

  final int minQuantity;
  final double price;
}

class Product {
  const Product({
    required this.id,
    required this.shopId,
    required this.name,
    required this.slug,
    required this.variants,
    required this.images,
    this.description,
    this.category,
    this.shop,
    this.minOrderQty = 1,
    this.isPublished = false,
  });

  factory Product.fromJson(Map<String, dynamic> json) => Product(
    id: json['id'] as String,
    shopId: json['shopId'] as String,
    name: json['name'] as String? ?? '',
    slug: json['slug'] as String? ?? '',
    description: json['description'] as String?,
    category: json['category'] is Map
        ? Category.fromJson(Map<String, dynamic>.from(json['category'] as Map))
        : null,
    shop: json['shop'] is Map
        ? Shop.fromJson(Map<String, dynamic>.from(json['shop'] as Map))
        : null,
    minOrderQty: asInt(json['minOrderQty'] ?? 1),
    isPublished: json['isPublished'] == true,
    variants: (json['variants'] as List? ?? const [])
        .map(
          (item) =>
              ProductVariant.fromJson(Map<String, dynamic>.from(item as Map)),
        )
        .toList(),
    images: (json['images'] as List? ?? const [])
        .map(
          (item) =>
              ProductImage.fromJson(Map<String, dynamic>.from(item as Map)),
        )
        .toList(),
  );

  final String id;
  final String shopId;
  final String name;
  final String slug;
  final String? description;
  final Category? category;
  final Shop? shop;
  final int minOrderQty;
  final bool isPublished;
  final List<ProductVariant> variants;
  final List<ProductImage> images;
}

class OrderItem {
  const OrderItem({
    required this.id,
    required this.productId,
    required this.variantId,
    required this.quantity,
    required this.unitPrice,
    required this.totalPrice,
  });

  factory OrderItem.fromJson(Map<String, dynamic> json) => OrderItem(
    id: json['id'] as String? ?? '',
    productId: json['productId'] as String? ?? '',
    variantId: json['variantId'] as String? ?? '',
    quantity: asInt(json['quantity']),
    unitPrice: asDouble(json['unitPrice']),
    totalPrice: asDouble(json['totalPrice']),
  );

  final String id;
  final String productId;
  final String variantId;
  final int quantity;
  final double unitPrice;
  final double totalPrice;
}

class Order {
  const Order({
    required this.id,
    required this.customerId,
    required this.shopId,
    required this.status,
    required this.paymentMethod,
    required this.totalAmount,
    required this.items,
    required this.createdAt,
    this.shop,
    this.notes,
  });

  factory Order.fromJson(Map<String, dynamic> json) => Order(
    id: json['id'] as String,
    customerId: json['customerId'] as String? ?? '',
    shopId: json['shopId'] as String? ?? '',
    status: json['status'] as String? ?? 'PENDING',
    paymentMethod: json['paymentMethod'] as String? ?? 'CASH_ON_DELIVERY',
    totalAmount: asDouble(json['totalAmount']),
    notes: json['notes'] as String?,
    createdAt: asDateTime(json['createdAt']) ?? DateTime.now(),
    shop: json['shop'] is Map
        ? Shop.fromJson(Map<String, dynamic>.from(json['shop'] as Map))
        : null,
    items: (json['items'] as List? ?? const [])
        .map(
          (item) => OrderItem.fromJson(Map<String, dynamic>.from(item as Map)),
        )
        .toList(),
  );

  final String id;
  final String customerId;
  final String shopId;
  final String status;
  final String paymentMethod;
  final double totalAmount;
  final String? notes;
  final DateTime createdAt;
  final Shop? shop;
  final List<OrderItem> items;
}
