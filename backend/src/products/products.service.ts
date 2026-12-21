import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  BadRequestException,
  InternalServerErrorException,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { unlink } from 'fs/promises';
import { join } from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { RequestUser } from '../common/types/request-user.type';
import { publicProductVariantSelect } from '../common/product-variant.select';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { CreateProductVariantDto } from './dto/create-product-variant.dto';
import { PERMISSIONS, assertShopPermission } from '../lib/permissions';
import { isShopPublic, publicShopSelect, publicShopWhere } from '../common/shop-availability';
import { validatePriceTiers } from '../common/bulk-pricing';
import { notifyShopMembers } from '../notifications/notifications.service';

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: { shopId?: string; q?: string; categoryId?: string; page?: number; limit?: number; onlyPublished?: boolean }) {
    const page = Number(query.page ?? 1);
    const limit = Number(query.limit ?? 20);
    const where: any = {};

    if (query.shopId) {
      where.shopId = query.shopId;
    }

    if (query.categoryId) {
      where.categoryId = query.categoryId;
    }

    where.isPublished = true;

    if (query.q) {
      where.OR = [
        { name: { contains: query.q, mode: 'insensitive' } },
        { description: { contains: query.q, mode: 'insensitive' } },
      ];
    }

    where.shop = publicShopWhere();

    const [items, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        include: {
          variants: { select: publicProductVariantSelect },
          images: { orderBy: { position: 'asc' } },
          shop: { select: publicShopSelect },
          shopCategory: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.product.count({ where }),
    ]);

    return { items, total, page, limit };
  }

  async listMerchantProducts(user: RequestUser, query: { q?: string; categoryId?: string; page?: number; limit?: number; onlyPublished?: boolean; shopId?: string }) {
    const shops = await this.prisma.shop.findMany({
      where: user.role === Role.ADMIN
        ? {}
        : {
            OR: [
              { userId: user.id },
              { members: { some: { userId: user.id, isActive: true } } },
            ],
          },
      select: { id: true },
    });

    // Le superadmin dispose d'un accès global au catalogue, sans appartenance à une boutique.
    // Les autres profils conservent les contrôles de permission boutique par boutique.
    const allowedShopIds: string[] = user.isSuperAdmin
      ? shops.map((shop) => shop.id)
      : [];

    if (!user.isSuperAdmin) {
      for (const shop of shops) {
        try {
          await assertShopPermission(this.prisma, user, shop.id, PERMISSIONS.products.view_product);
          allowedShopIds.push(shop.id);
        } catch (error) {
          if (!(error instanceof ForbiddenException)) throw error;
        }
      }
    }

    if (!user.isSuperAdmin && !allowedShopIds.length) {
      throw new ForbiddenException('Vous ne pouvez consulter les produits d’aucune boutique.');
    }
    if (query.shopId && !allowedShopIds.includes(query.shopId)) {
      throw new ForbiddenException('Vous ne pouvez consulter les produits de cette boutique.');
    }

    const page = Number(query.page ?? 1);
    const limit = Number(query.limit ?? 20);
    const where: Prisma.ProductWhereInput = {
      shopId: query.shopId ? query.shopId : { in: allowedShopIds },
    };

    if (query.categoryId) {
      where.categoryId = query.categoryId;
    }

    if (typeof query.onlyPublished === 'boolean') {
      where.isPublished = query.onlyPublished;
    }

    if (query.q) {
      where.OR = [
        { name: { contains: query.q, mode: 'insensitive' } },
        { description: { contains: query.q, mode: 'insensitive' } },
      ];
    }

    const [items, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        include: {
          variants: true,
          images: { orderBy: { position: 'asc' } },
          category: true,
          shopCategory: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.product.count({ where }),
    ]);

    return { items, total, page, limit };
  }

  async listByShop(shopId: string, user: RequestUser) {
    const shop = await this.prisma.shop.findUnique({ where: { id: shopId }, include: { subscription: true } });
    if (!shop) throw new NotFoundException('Boutique introuvable.');
    await assertShopPermission(this.prisma, user, shopId, PERMISSIONS.products.view_product);

    return this.prisma.product.findMany({
      where: { shopId },
      include: {
        variants: true,
        images: { orderBy: { position: 'asc' } },
        shopCategory: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findById(user: RequestUser, id: string) {
    const publicProduct = await this.prisma.product.findFirst({
      where: { id, isPublished: true, shop: publicShopWhere() },
      include: {
        variants: { select: publicProductVariantSelect },
        images: { orderBy: { position: 'asc' } },
        category: true,
        shop: { select: publicShopSelect },
        shopCategory: { select: { id: true, name: true } },
      },
    });

    if (publicProduct) return publicProduct;

    const product = await this.prisma.product.findUnique({
      where: { id },
      include: {
        variants: true,
        images: { orderBy: { position: 'asc' } },
        category: true,
        shop: { include: { subscription: true } },
        shopCategory: { select: { id: true, name: true } },
      },
    });

    if (!product) {
      throw new NotFoundException('Produit introuvable.');
    }

    if (!product.isPublished || !isShopPublic(product.shop)) {
      await assertShopPermission(this.prisma, user, product.shopId, PERMISSIONS.products.view_product);
    }

    return product;
  }

  async create(user: RequestUser, dto: CreateProductDto) {
    const shop = dto.shopId
      ? { id: dto.shopId }
      : await this.findAccessibleShop(user, PERMISSIONS.products.add_product);
    await assertShopPermission(this.prisma, user, shop.id, PERMISSIONS.products.add_product);
    await this.assertProductCategories(shop.id, dto.categoryId, dto.shopCategoryId);

    const slugExists = await this.prisma.product.findFirst({
      where: { shopId: shop.id, slug: dto.slug },
    });
    if (slugExists) {
      throw new ConflictException('Ce slug de produit est déjà utilisé dans cette boutique.');
    }

    const variantSkus = (dto.variants ?? [])
      .map((variant) => variant.sku)
      .filter((sku): sku is string => typeof sku === 'string' && sku.trim().length > 0);

    if (variantSkus.length) {
      const existingSku = await this.prisma.productVariant.findFirst({
        where: { sku: { in: variantSkus } },
      });
      if (existingSku) {
        throw new ConflictException(`Le SKU ${existingSku.sku} est déjà utilisé.`);
      }
    }

    const data = {
      shopId: shop.id,
      categoryId: dto.categoryId ?? null,
      shopCategoryId: dto.shopCategoryId ?? null,
      name: dto.name,
      slug: dto.slug,
      description: dto.description ?? null,
      minOrderQty: dto.minOrderQty ?? 1,
      isPublished: dto.isPublished ?? false,
      variants: {
        create: dto.variants.map((variant) => ({
          size: variant.size || null,
          color: variant.color || null,
          sku: variant.sku || null,
          price: new Prisma.Decimal(Number(variant.price)),
          stockQty: variant.stockQty,
          pricingMode: variant.pricingMode,
          priceTiers: validatePriceTiers(new Prisma.Decimal(variant.price), variant.priceTiers ?? []),
        })),
      },
      images: {
        create: (dto.images ?? []).map((image) => ({
          url: image.url,
          position: image.position ?? 0,
        })),
      },
    } satisfies Prisma.ProductUncheckedCreateInput;

    const createdProduct = await this.prisma.$transaction(async (tx) => {
      const currentShop = await tx.shop.findUnique({
        where: { id: shop.id },
        select: {
          isVerified: true,
          subscription: { select: { maxProducts: true } },
          _count: { select: { products: true } },
        },
      });

      if (!currentShop) throw new NotFoundException('Boutique introuvable.');
      if (dto.isPublished === true && !currentShop.isVerified) {
        throw new BadRequestException('La boutique doit être vérifiée avant la publication de produits.');
      }
      if (
        currentShop.subscription &&
        currentShop._count.products >= currentShop.subscription.maxProducts
      ) {
        throw new ConflictException({
          code: 'PRODUCT_LIMIT_REACHED',
          message: 'La limite de produits de votre abonnement est atteinte.',
        });
      }

      return tx.product.create({
        data,
        include: {
          variants: true,
          images: { orderBy: { position: 'asc' } },
          shopCategory: { select: { id: true, name: true } },
        },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    await notifyShopMembers(this.prisma, shop.id, PERMISSIONS.products.view_product, {
      type: 'PRODUCT_CREATED',
      title: 'Nouveau produit',
      message: `Le produit « ${createdProduct.name} » a été ajouté au catalogue.`,
      link: '/products',
    });
    return createdProduct;
  }

  async update(user: RequestUser, productId: string, dto: UpdateProductDto) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      include: { shop: { include: { subscription: true } } },
    });

    if (!product) throw new NotFoundException('Produit introuvable.');
    await assertShopPermission(this.prisma, user, product.shopId, PERMISSIONS.products.change_product);
    await this.assertProductCategories(
      product.shopId,
      dto.categoryId,
      dto.shopCategoryId,
    );

    if (dto.isPublished === true && !product.shop.isVerified) {
      throw new BadRequestException('La boutique doit être vérifiée avant la publication de produits.');
    }

    if (dto.slug) {
      const slugExists = await this.prisma.product.findFirst({
        where: { shopId: product.shopId, slug: dto.slug },
      });
      if (slugExists && slugExists.id !== productId) {
        throw new ConflictException('Ce slug de produit est déjà utilisé dans cette boutique.');
      }
    }

    const updatedProduct = await this.prisma.product.update({
      where: { id: productId },
      data: {
        ...(dto.categoryId !== undefined && { categoryId: dto.categoryId }),
        ...(dto.shopCategoryId !== undefined && {
          shopCategoryId: dto.shopCategoryId,
        }),
        name: dto.name,
        slug: dto.slug,
        description: dto.description,
        minOrderQty: dto.minOrderQty,
        isPublished: dto.isPublished,
      },
      include: {
        variants: true,
        images: { orderBy: { position: 'asc' } },
        shopCategory: { select: { id: true, name: true } },
      },
    });
    if (dto.isPublished !== undefined && dto.isPublished !== product.isPublished) {
      await notifyShopMembers(this.prisma, product.shopId, PERMISSIONS.products.view_product, {
        type: dto.isPublished ? 'PRODUCT_PUBLISHED' : 'PRODUCT_UNPUBLISHED',
        title: dto.isPublished ? 'Produit publié' : 'Publication retirée',
        message: dto.isPublished
          ? `Le produit « ${updatedProduct.name} » est maintenant publié.`
          : `Le produit « ${updatedProduct.name} » n’est plus publié.`,
        link: '/products',
      });
    }
    return updatedProduct;
  }

  private async assertProductCategories(
    shopId: string,
    categoryId?: string | null,
    shopCategoryId?: string | null,
  ) {
    if (categoryId != null) {
      const category = await this.prisma.category.findUnique({
        where: { id: categoryId },
        select: { id: true },
      });
      if (!category) throw new NotFoundException('Catégorie introuvable.');
    }

    if (shopCategoryId != null) {
      const category = await this.prisma.shopCategory.findFirst({
        where: { id: shopCategoryId, shopId },
        select: { id: true },
      });
      if (!category) {
        throw new NotFoundException(
          'Catégorie de boutique introuvable dans cette boutique.',
        );
      }
    }
  }

  async remove(user: RequestUser, productId: string) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      include: { shop: { include: { subscription: true } } },
    });

    if (!product) throw new NotFoundException('Produit introuvable.');
    await assertShopPermission(this.prisma, user, product.shopId, PERMISSIONS.products.delete_product);

    const result = await this.prisma.$transaction(async (tx) => {
      const currentProduct = await tx.product.findUnique({
        where: { id: productId },
        select: {
          isPublished: true,
          images: { select: { url: true } },
          _count: { select: { orderItems: true } },
        },
      });
      if (!currentProduct) throw new NotFoundException('Produit introuvable.');

      if (currentProduct._count.orderItems > 0) {
        if (currentProduct.isPublished) {
          await tx.product.update({
            where: { id: productId },
            data: { isPublished: false },
          });
        }
        return { archived: true, imageUrls: [] as string[] };
      }

      await tx.product.delete({ where: { id: productId } });
      return {
        archived: false,
        imageUrls: currentProduct.images.map((image) => image.url),
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    if (result.archived) return { ok: true, archived: true };
    await this.deleteUnusedProductImageFiles(result.imageUrls);
    return { ok: true };
  }

  async addVariant(user: RequestUser, productId: string, dto: CreateProductVariantDto) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      include: { shop: { include: { subscription: true } }, variants: true },
    });

    if (!product) throw new NotFoundException('Produit introuvable.');
    await assertShopPermission(this.prisma, user, product.shopId, PERMISSIONS.products.change_product);

    if (dto.sku) {
      const existingSku = await this.prisma.productVariant.findUnique({ where: { sku: dto.sku } });
      if (existingSku) {
        throw new ConflictException('Ce SKU est déjà utilisé.');
      }
    }

    return this.prisma.productVariant.create({
      data: {
        productId,
        size: dto.size || null,
        color: dto.color || null,
        sku: dto.sku || null,
        price: new Prisma.Decimal(Number(dto.price)),
        stockQty: dto.stockQty,
        pricingMode: dto.pricingMode,
        priceTiers: validatePriceTiers(new Prisma.Decimal(dto.price), dto.priceTiers ?? []),
      },
    });
  }

  async updateVariant(user: RequestUser, productId: string, variantId: string, dto: Partial<CreateProductVariantDto>) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      include: { shop: { include: { subscription: true } }, variants: true },
    });

    if (!product) throw new NotFoundException('Produit introuvable.');
    await assertShopPermission(this.prisma, user, product.shopId, PERMISSIONS.products.change_product);

    const variant = product.variants.find((item) => item.id === variantId);
    if (!variant) {
      throw new NotFoundException('Variante introuvable.');
    }

    if (dto.sku && dto.sku !== variant.sku) {
      const existingSku = await this.prisma.productVariant.findUnique({ where: { sku: dto.sku } });
      if (existingSku && existingSku.id !== variant.id) {
        throw new ConflictException('Ce SKU est déjà utilisé.');
      }
    }

    const price = dto.price !== undefined ? new Prisma.Decimal(dto.price) : variant.price;
    const priceTiers = validatePriceTiers(price, dto.priceTiers ?? variant.priceTiers);
    const updatedVariant = await this.prisma.productVariant.update({
      where: { id: variantId },
      data: {
        size: dto.size ?? variant.size,
        color: dto.color ?? variant.color,
        sku: dto.sku ?? variant.sku,
        price,
        stockQty: dto.stockQty ?? variant.stockQty,
        pricingMode: dto.pricingMode,
        priceTiers,
      },
    });
    if (dto.stockQty !== undefined && dto.stockQty !== variant.stockQty) {
      const threshold = product.shop?.lowStockThreshold ?? 5;
      if (variant.stockQty > 0 && updatedVariant.stockQty === 0) {
        await notifyShopMembers(this.prisma, product.shopId, PERMISSIONS.products.change_product, {
          type: 'PRODUCT_OUT_OF_STOCK',
          title: 'Rupture de stock',
          message: `La variante du produit « ${product.name} » est en rupture de stock.`,
          link: '/products',
        });
      } else if (variant.stockQty === 0 && updatedVariant.stockQty > 0) {
        await notifyShopMembers(this.prisma, product.shopId, PERMISSIONS.products.change_product, {
          type: 'PRODUCT_BACK_IN_STOCK',
          title: 'Stock réapprovisionné',
          message: `La variante du produit « ${product.name} » est de nouveau disponible.`,
          link: '/products',
        });
      } else if (variant.stockQty > threshold && updatedVariant.stockQty > 0 && updatedVariant.stockQty <= threshold) {
        await notifyShopMembers(this.prisma, product.shopId, PERMISSIONS.products.change_product, {
          type: 'PRODUCT_LOW_STOCK',
          title: 'Stock faible',
          message: `Le stock de la variante du produit « ${product.name} » a atteint le seuil d’alerte (${threshold}).`,
          link: '/products',
        });
      }
    }
    return updatedVariant;
  }

  async deleteVariant(user: RequestUser, productId: string, variantId: string) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      include: { shop: { include: { subscription: true } }, variants: true },
    });

    if (!product) throw new NotFoundException('Produit introuvable.');
    await assertShopPermission(this.prisma, user, product.shopId, PERMISSIONS.products.change_product);

    const variant = product.variants.find((item) => item.id === variantId);
    if (!variant) {
      throw new NotFoundException('Variante introuvable.');
    }

    const archived = await this.prisma.$transaction(async (tx) => {
      const currentProduct = await tx.product.findUnique({
        where: { id: productId },
        select: {
          isPublished: true,
          _count: { select: { variants: true } },
        },
      });
      if (!currentProduct) throw new NotFoundException('Produit introuvable.');

      const currentVariant = await tx.productVariant.findUnique({
        where: { id: variantId },
        select: { _count: { select: { orderItems: true } } },
      });
      if (!currentVariant) throw new NotFoundException('Variante introuvable.');

      if (currentVariant._count.orderItems > 0) {
        if (currentProduct.isPublished) {
          await tx.product.update({
            where: { id: productId },
            data: { isPublished: false },
          });
        }
        return true;
      }

      if (currentProduct._count.variants <= 1 && currentProduct.isPublished) {
        throw new ConflictException('Impossible de supprimer la dernière variante d’un produit publié.');
      }

      await tx.productVariant.delete({ where: { id: variantId } });
      return false;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

    return archived ? { ok: true, archived: true } : { ok: true };
  }

  async addImage(user: RequestUser, productId: string, dto: { url: string; position?: number }) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      include: { shop: { include: { subscription: true } }, images: true },
    });

    if (!product) throw new NotFoundException('Produit introuvable.');
    await assertShopPermission(this.prisma, user, product.shopId, PERMISSIONS.products.change_product);

    const position = dto.position ?? product.images.length;
    const nextPosition = Math.max(0, position);

    return this.prisma.productImage.create({
      data: {
        productId,
        url: dto.url,
        position: nextPosition,
      },
    });
  }

  async deleteImage(user: RequestUser, productId: string, imageId: string) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      include: { shop: { include: { subscription: true } }, images: true },
    });

    if (!product) throw new NotFoundException('Produit introuvable.');
    await assertShopPermission(this.prisma, user, product.shopId, PERMISSIONS.products.change_product);

    const image = product.images.find((entry) => entry.id === imageId);
    if (!image) {
      throw new NotFoundException('Image introuvable.');
    }

    const imageUrlToDelete = await this.prisma.$transaction(async (tx) => {
      await tx.productImage.delete({ where: { id: imageId } });
      const remaining = await tx.productImage.findMany({
        where: { productId },
        orderBy: { position: 'asc' },
      });

      for (const [index, item] of remaining.entries()) {
        await tx.productImage.update({
          where: { id: item.id },
          data: { position: index },
        });
      }
      return image.url;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    await this.deleteUnusedProductImageFile(imageUrlToDelete);
    return { ok: true };
  }

  private async deleteUnusedProductImageFiles(urls: string[]) {
    const results = await Promise.allSettled(
      [...new Set(urls)].map((url) => this.deleteUnusedProductImageFile(url)),
    );
    const failures = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    if (failures.length) {
      throw new InternalServerErrorException(
        `Le produit a été supprimé, mais le nettoyage de ${failures.length} fichier(s) image a échoué.`,
        { cause: failures[0].reason },
      );
    }
  }

  private async deleteUnusedProductImageFile(url: string) {
    const file = this.getLocalUploadFile(url);
    if (!file) return;

    const referencedImage = await this.prisma.productImage.findFirst({
      where: { url: { contains: file.filename } },
      select: { id: true },
    });
    if (referencedImage) return;

    try {
      await unlink(file.path);
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'ENOENT'
      ) {
        return;
      }
      throw new InternalServerErrorException(
        'L’image a été supprimée en base, mais son fichier local n’a pas pu être supprimé.',
        { cause: error },
      );
    }
  }

  private getLocalUploadFile(url: string): { filename: string; path: string } | null {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      return null;
    }

    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') return null;

    const pathSegments = parsedUrl.pathname.split('/');
    const filename = pathSegments[pathSegments.length - 1];
    if (
      pathSegments[pathSegments.length - 2] !== 'uploads' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(?:jpg|png|webp)$/i.test(filename)
    ) {
      return null;
    }

    return { filename, path: join(process.cwd(), 'uploads', filename) };
  }



  private async findAccessibleShop(user: RequestUser, permission: string) {
      const ownedShop = user.role === Role.ADMIN
        ? null
        : await this.prisma.shop.findFirst({ where: { userId: user.id }, select: { id: true } });
      if (ownedShop) {
        return ownedShop;
      }

      const shops = await this.prisma.shop.findMany({
        where: user.role === Role.ADMIN
          ? {}
          : { members: { some: { userId: user.id, isActive: true } } },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
      });
      for (const shop of shops) {
        try {
          await assertShopPermission(this.prisma, user, shop.id, permission);
          return shop;
        } catch (error) {
          if (!(error instanceof ForbiddenException)) throw error;
        }
      }
      throw new ForbiddenException('Vous n’avez accès à aucune boutique pour cette action.');
  }

}
