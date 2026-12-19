import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UseGuards, applyDecorators } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { NotFoundException } from '@nestjs/common';
import { OrderStatus, Role, ShopMemberRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export const PERMISSIONS = {
  shops: {
    view_shop: 'shops.view_shop',
    add_shop: 'shops.add_shop',
    change_shop: 'shops.change_shop',
    verify_shop: 'shops.verify_shop',
  },
  products: {
    view_product: 'products.view_product',
    add_product: 'products.add_product',
    change_product: 'products.change_product',
    delete_product: 'products.delete_product',
  },
  subscriptions: {
    view_subscription: 'subscriptions.view_subscription',
    manage_subscription: 'subscriptions.manage_subscription',
  },
  orders: {
    view_order: 'orders.view_order',
    add_order: 'orders.add_order',
    change_order_status: 'orders.change_order_status',
    cancel_order: 'orders.cancel_order',
    assign_driver: 'orders.assign_driver',
  },
  payments: {
    manage_instructions: 'payments.manage_instructions',
  },
  claims: {
    view_claim: 'claims.view_claim',
    manage_claim: 'claims.manage_claim',
  },
  wallets: {
    view_balance: 'wallets.view_balance',
    view_transactions: 'wallets.view_transactions',
    request_payout: 'wallets.request_payout',
    approve_payout: 'wallets.approve_payout',
    manage_payout: 'wallets.manage_payout',
  },
  users: {
    view_user: 'users.view_user',
    manage_user_status: 'users.manage_user_status',
    manage_permissions: 'users.manage_permissions',
  },
  finance: {
    payments_view: 'finance.payments.view',
    payments_manage: 'finance.payments.manage',
    reconciliation_view: 'finance.reconciliation.view',
    reconciliation_import: 'finance.reconciliation.import',
    reconciliation_resolve: 'finance.reconciliation.resolve',
    expenses_view: 'finance.expenses.view',
    expenses_create: 'finance.expenses.create',
    expenses_submit: 'finance.expenses.submit',
    expenses_approve: 'finance.expenses.approve',
    expenses_reject: 'finance.expenses.reject',
    expenses_pay: 'finance.expenses.pay',
    periods_view: 'finance.periods.view',
    periods_create: 'finance.periods.create',
    periods_prepare: 'finance.periods.prepare',
    periods_approve: 'finance.periods.approve',
    periods_lock: 'finance.periods.lock',
    reporting_view: 'finance.reporting.view',
    commission_manage: 'finance.commission.manage',
    refunds_create: 'finance.refunds.create',
    payouts_view: 'finance.payouts.view',
    payouts_reconcile: 'finance.payouts.reconcile',
    payouts_review: 'finance.payouts.review',
    payouts_resolve: 'finance.payouts.resolve',
  },
  messages: {
    view_message: 'messages.view_message',
    reply_message: 'messages.reply_message',
  },
} as const;

export const ALL_PERMISSIONS = [
  PERMISSIONS.shops.view_shop,
  PERMISSIONS.shops.add_shop,
  PERMISSIONS.shops.change_shop,
  PERMISSIONS.shops.verify_shop,
  PERMISSIONS.products.view_product,
  PERMISSIONS.products.add_product,
  PERMISSIONS.products.change_product,
  PERMISSIONS.products.delete_product,
  PERMISSIONS.subscriptions.view_subscription,
  PERMISSIONS.subscriptions.manage_subscription,
  PERMISSIONS.orders.view_order,
  PERMISSIONS.orders.add_order,
  PERMISSIONS.orders.change_order_status,
  PERMISSIONS.orders.cancel_order,
  PERMISSIONS.orders.assign_driver,
  PERMISSIONS.payments.manage_instructions,
  PERMISSIONS.claims.view_claim,
  PERMISSIONS.claims.manage_claim,
  PERMISSIONS.wallets.view_balance,
  PERMISSIONS.wallets.view_transactions,
  PERMISSIONS.wallets.request_payout,
  PERMISSIONS.wallets.approve_payout,
  PERMISSIONS.wallets.manage_payout,
  PERMISSIONS.users.view_user,
  PERMISSIONS.users.manage_user_status,
  PERMISSIONS.users.manage_permissions,
  PERMISSIONS.messages.view_message,
  PERMISSIONS.messages.reply_message,
  PERMISSIONS.finance.payments_view,
  PERMISSIONS.finance.payments_manage,
  PERMISSIONS.finance.reconciliation_view,
  PERMISSIONS.finance.reconciliation_import,
  PERMISSIONS.finance.reconciliation_resolve,
  PERMISSIONS.finance.expenses_view,
  PERMISSIONS.finance.expenses_create,
  PERMISSIONS.finance.expenses_submit,
  PERMISSIONS.finance.expenses_approve,
  PERMISSIONS.finance.expenses_reject,
  PERMISSIONS.finance.expenses_pay,
  PERMISSIONS.finance.periods_view,
  PERMISSIONS.finance.periods_create,
  PERMISSIONS.finance.periods_prepare,
  PERMISSIONS.finance.periods_approve,
  PERMISSIONS.finance.periods_lock,
  PERMISSIONS.finance.reporting_view,
  PERMISSIONS.finance.commission_manage,
  PERMISSIONS.finance.refunds_create,
  PERMISSIONS.finance.payouts_view,
  PERMISSIONS.finance.payouts_reconcile,
  PERMISSIONS.finance.payouts_review,
  PERMISSIONS.finance.payouts_resolve,
] as const;

export type Permission = (typeof ALL_PERMISSIONS)[number];

export const SHOP_MEMBER_PERMISSIONS: Record<ShopMemberRole, readonly Permission[]> = {
  [ShopMemberRole.MANAGER]: [
    PERMISSIONS.shops.change_shop,
    PERMISSIONS.products.view_product,
    PERMISSIONS.products.add_product,
    PERMISSIONS.products.change_product,
    PERMISSIONS.products.delete_product,
    PERMISSIONS.orders.view_order,
    PERMISSIONS.orders.change_order_status,
    PERMISSIONS.orders.cancel_order,
    PERMISSIONS.orders.assign_driver,
    PERMISSIONS.subscriptions.view_subscription,
    PERMISSIONS.messages.view_message,
    PERMISSIONS.messages.reply_message,
  ],
  [ShopMemberRole.SALES_AGENT]: [
    PERMISSIONS.shops.view_shop,
    PERMISSIONS.products.view_product,
    PERMISSIONS.orders.view_order,
    PERMISSIONS.orders.change_order_status,
    PERMISSIONS.orders.cancel_order,
    PERMISSIONS.messages.view_message,
    PERMISSIONS.messages.reply_message,
  ],
  [ShopMemberRole.CATALOG_AGENT]: [
    PERMISSIONS.shops.view_shop,
    PERMISSIONS.products.view_product,
    PERMISSIONS.products.add_product,
    PERMISSIONS.products.change_product,
    PERMISSIONS.products.delete_product,
  ],
};

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  [Role.ADMIN]: ALL_PERMISSIONS.filter((permission) => !permission.startsWith('finance.') && permission !== PERMISSIONS.users.manage_permissions),
  [Role.MERCHANT]: [
    PERMISSIONS.shops.view_shop,
    PERMISSIONS.shops.add_shop,
    PERMISSIONS.shops.change_shop,
    PERMISSIONS.products.view_product,
    PERMISSIONS.products.add_product,
    PERMISSIONS.products.change_product,
    PERMISSIONS.products.delete_product,
    PERMISSIONS.subscriptions.view_subscription,
    PERMISSIONS.subscriptions.manage_subscription,
    PERMISSIONS.orders.view_order,
    PERMISSIONS.orders.add_order,
    PERMISSIONS.orders.change_order_status,
    PERMISSIONS.orders.cancel_order,
    PERMISSIONS.orders.assign_driver,
    PERMISSIONS.wallets.view_balance,
    PERMISSIONS.wallets.view_transactions,
    PERMISSIONS.wallets.request_payout,
    PERMISSIONS.users.view_user,
    PERMISSIONS.messages.view_message,
    PERMISSIONS.messages.reply_message,
  ],
  [Role.CLIENT]: [
    PERMISSIONS.shops.view_shop,
    PERMISSIONS.products.view_product,
    PERMISSIONS.orders.view_order,
    PERMISSIONS.orders.add_order,
    PERMISSIONS.orders.cancel_order,
    PERMISSIONS.messages.view_message,
    PERMISSIONS.messages.reply_message,
  ],
  [Role.DRIVER]: [
    PERMISSIONS.orders.view_order,
    PERMISSIONS.orders.change_order_status,
  ],
};

export type RequestUserLike = {
  id: string;
  role: Role | string;
  permissions?: string[] | string | null;
  isSuperAdmin?: boolean;
};

export function resolvePermissions(
  base: readonly string[],
  overrides: ReadonlyArray<{ permissionCode: string; allowed: boolean }>,
  isSuperAdmin: boolean,
): string[] {
  if (isSuperAdmin) return [...ALL_PERMISSIONS];
  const permissions = new Set(base);
  for (const override of overrides) {
    if (override.allowed) permissions.add(override.permissionCode);
    else permissions.delete(override.permissionCode);
  }
  return [...permissions];
}

const ADMIN_MFA_SENSITIVE_PERMISSIONS = new Set<string>([
  PERMISSIONS.users.manage_permissions,
  PERMISSIONS.users.manage_user_status,
  PERMISSIONS.payments.manage_instructions,
  PERMISSIONS.wallets.approve_payout,
  PERMISSIONS.wallets.manage_payout,
]);

export function isAdminMfaEnforcementEnabled(): boolean {
  return process.env.NODE_ENV === 'production' || process.env.ADMIN_MFA_REQUIRED !== 'false';
}

export function isAdminMfaMandatory(
  isSuperAdmin: boolean,
  permissions: readonly string[],
): boolean {
  if (!isAdminMfaEnforcementEnabled()) {
    return false;
  }
  return isSuperAdmin || permissions.some(
    (permission) => permission.startsWith('finance.') || ADMIN_MFA_SENSITIVE_PERMISSIONS.has(permission),
  );
}

export function normalizePermissions(value?: string[] | string | null): string[] {
  if (!value) {
    return [];
  }

  const rawItems = Array.isArray(value) ? value : [String(value)];
  const normalized = new Set<string>();

  const text = rawItems
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) =>
      entry
        .trim()
        .replace(/[\[\]{}'"`]/g, ' ')
        .replace(/\s+/g, ' ')
        .toLowerCase(),
    )
    .join(' ');

  if (!text) {
    return [];
  }

  for (const permission of ALL_PERMISSIONS) {
    if (text.includes(permission.toLowerCase())) {
      normalized.add(permission);
    }
  }

  for (const rawItem of rawItems) {
    const parts = String(rawItem ?? '')
      .replace(/[^a-zA-Z0-9_.]+/g, ' ')
      .split(/\s+/)
      .filter(Boolean);

    for (const part of parts) {
      const canonical = [...ALL_PERMISSIONS].find((permission) => permission.toLowerCase() === part.toLowerCase());
      if (canonical) {
        normalized.add(canonical);
      }
    }
  }

  return [...ALL_PERMISSIONS].filter((permission) => normalized.has(permission));
}

export function getShopRolePermissions(role: ShopMemberRole): string[] {
  return [...(SHOP_MEMBER_PERMISSIONS[role] ?? [])];
}

export function getEffectiveShopPermissions(
  role: ShopMemberRole,
  customPermissions: string[] = [],
): string[] {
  const rolePermissions = getShopRolePermissions(role);
  // Financial wallet capabilities are owner/admin-only; shop agents cannot acquire them through custom grants.
  const normalizedCustomPermissions = normalizePermissions(customPermissions).filter((permission) => !permission.startsWith('wallets.'));
  return [...new Set([...rolePermissions, ...normalizedCustomPermissions])];
}

export async function assertShopPermission(
  prisma: PrismaService,
  user: Partial<RequestUserLike> | null | undefined,
  shopId: string,
  requiredPermission: Permission | string,
): Promise<void> {
  if (!user?.id) {
    throw new ForbiddenException(`Permission requise: ${requiredPermission}`);
  }

  if (user.role === Role.ADMIN && hasPermission(user, requiredPermission)) {
    return;
  }

  const shop = await prisma.shop.findUnique({
    where: { id: shopId },
    select: {
      userId: true,
      members: {
        where: { userId: user.id, isActive: true },
        select: { role: true, customPermissions: true },
        take: 1,
      },
    },
  });

  if (!shop) {
    throw new NotFoundException('Boutique introuvable.');
  }

  if (shop.userId === user.id && hasPermission(user, requiredPermission)) {
    return;
  }

  const member = shop.members[0];
  if (!member || !getEffectiveShopPermissions(member.role, member.customPermissions).includes(requiredPermission)) {
    throw new ForbiddenException(`Permission manquante sur cette boutique: ${requiredPermission}`);
  }
}

export function getUserPermissions(user?: Partial<RequestUserLike> | null): string[] {
  if (!user?.role) {
    return [];
  }

  if (user.permissions != null) return normalizePermissions(user.permissions);
  const role = user.role as Role;
  return [...(ROLE_PERMISSIONS[role] ?? [])];
}

export function hasPermission(user?: Partial<RequestUserLike> | null, permission?: Permission | string): boolean {
  if (!user || !permission) {
    return false;
  }

  const permissions = new Set(normalizePermissions(getUserPermissions(user)));
  return permissions.has(permission);
}

export const PERMISSION_KEY = 'permission';

export const requirePermission = (permission: Permission) =>
  applyDecorators(SetMetadata(PERMISSION_KEY, permission), UseGuards(PermissionGuard));

export const RequirePermission = requirePermission;

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const permission = this.reflector.getAllAndOverride<Permission>(PERMISSION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!permission) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user as RequestUserLike | undefined;

    if (!user) {
      throw new ForbiddenException(`Permission requise: ${permission}`);
    }

    if (!hasPermission(user, permission)) {
      throw new ForbiddenException(`Permission manquante: ${permission}`);
    }

    return true;
  }
}

export function hasObjectPermission(
  user: Partial<RequestUserLike> | null | undefined,
  permission: Permission | string,
  ownerId?: string | null,
): boolean {
  if (!user || !permission) {
    return false;
  }

  if (!hasPermission(user, permission)) {
    return false;
  }

  if (user.role === Role.ADMIN) {
    return true;
  }

  return Boolean(ownerId) && user.id === ownerId;
}

export function canTransitionOrderStatus(
  user: Partial<RequestUserLike> | null | undefined,
  currentStatus: OrderStatus,
  nextStatus: OrderStatus,
  context?: { ownerId?: string | null; shopOwnerId?: string | null; shopAccess?: boolean },
): boolean {
  if (!user) {
    return false;
  }

  if (user.role === Role.ADMIN) {
    return isValidOrderTransition(currentStatus, nextStatus);
  }

  if (context?.shopAccess) {
    if (nextStatus === OrderStatus.CANCELLED) {
      return currentStatus !== OrderStatus.DELIVERED && currentStatus !== OrderStatus.CANCELLED;
    }
    return canProgressMerchantOrder(currentStatus, nextStatus);
  }

  if (user.role === Role.CLIENT) {
    return nextStatus === OrderStatus.CANCELLED && currentStatus === OrderStatus.PENDING;
  }

  if (user.role === Role.MERCHANT) {
    if (context?.shopOwnerId && user.id !== context.shopOwnerId) {
      return false;
    }

    if (nextStatus === OrderStatus.CANCELLED) {
      return currentStatus !== OrderStatus.DELIVERED && currentStatus !== OrderStatus.CANCELLED;
    }

    return canProgressMerchantOrder(currentStatus, nextStatus);
  }

  function canProgressMerchantOrder(currentStatus: OrderStatus, nextStatus: OrderStatus): boolean {
    const allowedProgression: Array<[OrderStatus, OrderStatus]> = [
      [OrderStatus.PENDING, OrderStatus.CONFIRMED],
      [OrderStatus.CONFIRMED, OrderStatus.DELIVERING],
      [OrderStatus.DELIVERING, OrderStatus.DELIVERED],
    ];
    return allowedProgression.some(([from, to]) => from === currentStatus && to === nextStatus);
  }

  if (user.role === Role.DRIVER) {
    return currentStatus === OrderStatus.DELIVERING && nextStatus === OrderStatus.DELIVERED;
  }

  return false;
}

function isValidOrderTransition(currentStatus: OrderStatus, nextStatus: OrderStatus): boolean {
  const validMap: Partial<Record<OrderStatus, OrderStatus[]>> = {
    [OrderStatus.PENDING]: [OrderStatus.CONFIRMED, OrderStatus.CANCELLED],
    [OrderStatus.CONFIRMED]: [OrderStatus.DELIVERING, OrderStatus.CANCELLED],
    [OrderStatus.DELIVERING]: [OrderStatus.DELIVERED, OrderStatus.CANCELLED],
    [OrderStatus.DELIVERED]: [],
    [OrderStatus.CANCELLED]: [],
  };

  return validMap[currentStatus]?.includes(nextStatus) ?? false;
}
