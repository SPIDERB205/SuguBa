import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Role, UserStatus } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateUserInput,
  UpdateUserInput,
  UserListQueryInput,
} from '../common/validation/schemas';
import { resolvePermissions } from '../lib/permissions';
import { RequestUser } from '../common/types/request-user.type';

const delegablePermissions = new Set([
  'shops.view_shop', 'shops.add_shop', 'shops.change_shop', 'shops.verify_shop',
  'products.view_product', 'products.add_product', 'products.change_product', 'products.delete_product',
  'orders.view_order', 'orders.add_order', 'orders.change_order_status', 'orders.cancel_order', 'orders.assign_driver',
  'claims.view_claim', 'claims.manage_claim',
  'messages.view_message', 'messages.reply_message',
]);

const unavailablePermissions = new Set([
  'subscriptions.view_subscription',
  'subscriptions.manage_subscription',
]);

@Injectable()
export class UsersService {
  private readonly logger = new Logger(UsersService.name);

  constructor(private readonly prisma: PrismaService) {}

  async list(query: UserListQueryInput) {
    const where: Prisma.UserWhereInput = {};

    if (query.q) {
      where.OR = [
        { name: { contains: query.q, mode: 'insensitive' } },
        { phone: { contains: query.q, mode: 'insensitive' } },
        { username: { contains: query.q, mode: 'insensitive' } },
        { email: { contains: query.q, mode: 'insensitive' } },
      ];
    }
    if (query.role) where.role = query.role;
    if (query.status) where.status = query.status as UserStatus;

    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        select: {
          id: true,
          phone: true,
          email: true,
          username: true,
          isSuperAdmin: true,
          accessRole: { select: { permissions: { select: { permissionCode: true } } } },
          permissionOverrides: { select: { permissionCode: true, allowed: true } },
          name: true,
          photoUrl: true,
          role: true,
          status: true,
          isMock: true,
          createdAt: true,
          updatedAt: true,
          _count: { select: { shops: true, shopMemberships: true, customerOrders: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      items: items.map(({ accessRole, permissionOverrides, ...user }) => ({
        ...user,
        permissions: resolvePermissions(accessRole.permissions.map((item) => item.permissionCode), permissionOverrides, user.isSuperAdmin),
      })),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async findOne(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        phone: true,
        email: true,
        username: true,
        isSuperAdmin: true,
        accessRole: { select: { permissions: { select: { permissionCode: true } } } },
        permissionOverrides: { select: { permissionCode: true, allowed: true } },
        name: true,
        photoUrl: true,
        role: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        shops: {
          select: { id: true, name: true, isPublished: true, isVerified: true },
        },
        shopMemberships: {
          select: {
            id: true,
            role: true,
            isActive: true,
            customPermissions: true,
            shop: { select: { id: true, name: true } },
          },
        },
        _count: { select: { customerOrders: true, processedOrders: true } },
      },
    });
    if (!user) throw new NotFoundException('Utilisateur introuvable.');

    const { accessRole, permissionOverrides, ...details } = user;
    return {
      ...details,
      permissions: resolvePermissions(accessRole.permissions.map((item) => item.permissionCode), permissionOverrides, user.isSuperAdmin),
    };
  }

  async create(dto: CreateUserInput, actor: RequestUser) {
    if (!actor.isSuperAdmin) throw new ForbiddenException('Seul le superadmin peut attribuer un rôle global.');
    await this.assertUniqueIdentity(dto.phone, dto.username, dto.email);
    const passwordHash = await bcrypt.hash(dto.password, 12);

    try {
      return await this.prisma.user.create({
        data: {
          phone: dto.phone,
          username: dto.username || null,
          email: dto.email || null,
          passwordHash,
          name: dto.name,
          role: dto.role,
          status: dto.status as UserStatus,
          photoUrl: dto.photoUrl || null,
          isMock: false,
        },
        select: {
          id: true,
          phone: true,
          email: true,
          username: true,
          name: true,
          role: true,
          status: true,
          createdAt: true,
        },
      });
    } catch (error) {
      this.throwIdentityConflict(error);
    }
  }

  async update(id: string, dto: UpdateUserInput, actor: RequestUser) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('Utilisateur introuvable.');

    if (user.isSuperAdmin && (
      (dto.role !== undefined && dto.role !== Role.ADMIN) ||
      (dto.status !== undefined && dto.status !== UserStatus.ACTIVE)
    )) {
      throw new ForbiddenException('Le compte superadmin doit rester administrateur actif.');
    }
    if (!actor.isSuperAdmin && (
      user.isSuperAdmin ||
      (dto.role !== undefined && dto.role !== user.role) ||
      (user.role === Role.ADMIN && user.id !== actor.id) ||
      (dto.password !== undefined && user.id !== actor.id)
    )) {
      throw new ForbiddenException('Seul le superadmin peut modifier ces accès.');
    }

    if (dto.phone || dto.username !== undefined || dto.email !== undefined) {
      await this.assertUniqueIdentity(dto.phone, dto.username, dto.email, id);
    }

    const passwordHash = dto.password ? await bcrypt.hash(dto.password, 12) : undefined;
    const shouldRevokeAdminSessions = Boolean(passwordHash)
      || (dto.status !== undefined && dto.status !== UserStatus.ACTIVE)
      || (dto.role !== undefined && dto.role !== user.role);

    const data = {
      phone: dto.phone,
      username:
        dto.username === undefined ? undefined : dto.username || null,
      email: dto.email === undefined ? undefined : dto.email || null,
      name: dto.name,
      role: dto.role,
      status: dto.status as UserStatus | undefined,
      photoUrl:
        dto.photoUrl === undefined ? undefined : dto.photoUrl || null,
      passwordHash,
    };
    const select = {
      id: true,
      phone: true,
      email: true,
      username: true,
      name: true,
      role: true,
      status: true,
      updatedAt: true,
    };

    try {
      if (!shouldRevokeAdminSessions) {
        return await this.prisma.user.update({ where: { id }, data, select });
      }
      return await this.prisma.$transaction(async (tx) => {
        const updated = await tx.user.update({ where: { id }, data, select });
        await tx.adminSession.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        return updated;
      });
    } catch (error) {
      this.throwIdentityConflict(error);
    }
  }

  async deactivate(id: string, actor: RequestUser) {
    if (id === actor.id) {
      throw new BadRequestException('Vous ne pouvez pas désactiver votre propre compte.');
    }
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('Utilisateur introuvable.');
    if (user.isSuperAdmin || (!actor.isSuperAdmin && user.role === Role.ADMIN)) {
      throw new ForbiddenException('Seul le superadmin peut désactiver ce compte.');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id },
        data: { status: UserStatus.DELETED },
        select: { id: true, status: true },
      });
      await tx.adminSession.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return updated;
    });
  }

  async listRolePermissions(actor: RequestUser) {
    if (!actor.isSuperAdmin) throw new ForbiddenException('Réservé au superadmin.');
    const roles = await this.prisma.accessRole.findMany({
      select: { code: true, permissions: { select: { permissionCode: true } } },
      orderBy: { code: 'asc' },
    });
    return roles.map((role) => ({
      code: role.code,
      permissions: role.permissions.map((item) => item.permissionCode).sort(),
    }));
  }

  async setRolePermissions(role: Role, permissions: string[], actor: RequestUser) {
    if (!actor.isSuperAdmin) throw new ForbiddenException('Réservé au superadmin.');
    if (new Set(permissions).size !== permissions.length) throw new BadRequestException('Permissions en double.');
    return this.prisma.$transaction(async (tx) => {
      const catalog = await tx.accessPermission.findMany({ select: { code: true } });
      if (permissions.some((code) => !catalog.some((entry) => entry.code === code))) {
        throw new BadRequestException('Permission inconnue.');
      }
      const previous = await tx.rolePermission.findMany({
        where: { roleCode: role },
        select: { permissionCode: true },
      });
      // Subscription permissions are intentionally deferred. Preserve their current
      // role-level state while allowing all other permissions to be updated.
      const preservedUnavailable = previous
        .map((item) => item.permissionCode)
        .filter((code) => unavailablePermissions.has(code));
      const nextPermissions = [
        ...permissions.filter((code) => !unavailablePermissions.has(code)),
        ...preservedUnavailable,
      ];
      await tx.rolePermission.deleteMany({ where: { roleCode: role } });
      if (nextPermissions.length) {
        await tx.rolePermission.createMany({
          data: nextPermissions.map((permissionCode) => ({ roleCode: role, permissionCode })),
        });
      }
      const next = [...nextPermissions].sort();
      this.logger.log(
        `Role permissions updated by ${actor.id} for ${role}: ${JSON.stringify({
          before: previous.map((item) => item.permissionCode).sort(),
          after: next,
        })}`,
      );
      return { code: role, permissions: next };
    });
  }

  async permissionCatalog(actor: RequestUser) {
    if (!actor.isSuperAdmin && !actor.permissions?.includes('users.manage_permissions')) {
      throw new ForbiddenException('Permission manquante pour gérer les permissions.');
    }
    const permissions = await this.prisma.accessPermission.findMany({ select: { code: true }, orderBy: { code: 'asc' } });
    return permissions.map((permission) => ({
      ...permission,
      editable: actor.isSuperAdmin
        ? !unavailablePermissions.has(permission.code)
        : delegablePermissions.has(permission.code),
    }));
  }

  async setPermissions(id: string, permissions: string[], actor: RequestUser) {
    if (!actor.isSuperAdmin && !actor.permissions?.includes('users.manage_permissions')) {
      throw new ForbiddenException('Permission manquante pour gérer les permissions.');
    }
    if (id === actor.id) throw new ForbiddenException('Vous ne pouvez pas modifier vos propres permissions.');
    const selected = new Set(permissions);
    if (selected.size !== permissions.length) throw new BadRequestException('Permissions en double.');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${id} FOR UPDATE`;
      const user = await tx.user.findUnique({
        where: { id },
        select: {
          role: true,
          isSuperAdmin: true,
          accessRole: { select: { permissions: { select: { permissionCode: true } } } },
          permissionOverrides: { select: { permissionCode: true, allowed: true } },
        },
      });
      if (!user) throw new NotFoundException('Utilisateur introuvable.');
      if (user.isSuperAdmin) throw new ForbiddenException('Les permissions du superadmin ne peuvent pas être modifiées.');
      if (!actor.isSuperAdmin && user.role !== Role.ADMIN) {
        throw new ForbiddenException('Vous pouvez uniquement gérer les permissions des administrateurs.');
      }
      const catalog = await tx.accessPermission.findMany({ select: { code: true } });
      const catalogCodes = new Set(catalog.map((entry) => entry.code));
      if (permissions.some((code) => !catalogCodes.has(code))) throw new BadRequestException('Permission inconnue.');

      const base = new Set(user.accessRole.permissions.map((item) => item.permissionCode));
      const current = new Set(resolvePermissions([...base], user.permissionOverrides, false));
      if (!actor.isSuperAdmin) {
        for (const code of catalogCodes) {
          if (!delegablePermissions.has(code) && selected.has(code) !== current.has(code)) {
            throw new ForbiddenException(`Cette permission est réservée au superadministrateur: ${code}`);
          }
        }
      }
      // Subscription permissions are intentionally deferred. Ignore incoming
      // changes for these codes and retain each user's effective current state.
      const effectiveSelected = new Set(
        [...selected].filter((code) => !unavailablePermissions.has(code)),
      );
      for (const code of unavailablePermissions) {
        if (current.has(code)) effectiveSelected.add(code);
      }
      const beforePermissions = [...current].sort();
      const afterPermissions = [...effectiveSelected].sort();
      const overrides = catalog
        .filter((entry) => effectiveSelected.has(entry.code) !== base.has(entry.code))
        .map((entry) => ({ userId: id, permissionCode: entry.code, allowed: effectiveSelected.has(entry.code) }));
      await tx.userPermission.deleteMany({ where: { userId: id } });
      if (overrides.length) await tx.userPermission.createMany({ data: overrides });
      await tx.adminPermissionAudit.create({ data: {
        actorId: actor.id,
        targetUserId: id,
        beforePermissions,
        afterPermissions,
      } });
      return { permissions: afterPermissions };
    });
  }


  async adminSessions(actor: RequestUser) {
    if (!actor.isSuperAdmin) throw new ForbiddenException('Réservé au superadmin.');
    const items = await this.prisma.adminSession.findMany({ where: { user: { role: Role.ADMIN } }, orderBy: { createdAt: 'desc' }, take: 100, select: { id:true,userId:true,createdAt:true,expiresAt:true,revokedAt:true,userAgent:true,ipAddress:true,user:{select:{name:true,email:true,role:true,isSuperAdmin:true}} } });
    return { items: items.map(item=>({...item,isCurrent:item.id===actor.sessionId,isActive:!item.revokedAt&&item.expiresAt>new Date()})), total:items.length };
  }

  async revokeAdminSession(id: string, actor: RequestUser) {
    if (!actor.isSuperAdmin) throw new ForbiddenException('Réservé au superadmin.');
    const result = await this.prisma.adminSession.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (!result.count) throw new NotFoundException('Session introuvable ou déjà révoquée.');
    return { id, revoked: true };
  }

  async adminAuditLogs(actor: RequestUser) {
    if (!actor.isSuperAdmin) throw new ForbiddenException('Réservé au superadmin.');
    const take = 100;
    const [orders, claims, expenses, periods, paymentInstructions, payouts, permissionChanges] = await Promise.all([
      this.prisma.orderAudit.findMany({ take, orderBy: { createdAt: 'desc' }, select: { id:true, action:true, reason:true, fromStatus:true, toStatus:true, createdAt:true, actor:{select:{id:true,name:true,role:true}}, order:{select:{id:true}} } }),
      this.prisma.claimAudit.findMany({ take, orderBy: { createdAt: 'desc' }, select: { id:true, action:true, note:true, fromStatus:true, toStatus:true, createdAt:true, actor:{select:{id:true,name:true,role:true}}, claim:{select:{id:true,subject:true}} } }),
      this.prisma.expenseAudit.findMany({ take, orderBy: { createdAt: 'desc' }, select: { id:true, action:true, note:true, fromStatus:true, toStatus:true, createdAt:true, actor:{select:{id:true,name:true,role:true}}, expense:{select:{id:true,title:true}} } }),
      this.prisma.financePeriodAudit.findMany({ take, orderBy: { createdAt: 'desc' }, select: { id:true, action:true, details:true, createdAt:true, actor:{select:{id:true,name:true,role:true}}, period:{select:{id:true,periodKey:true}} } }),
      this.prisma.paymentInstructionAudit.findMany({ take, orderBy: { createdAt: 'desc' }, select: { id:true, reason:true, createdAt:true, actor:{select:{id:true,name:true,role:true}} } }),
      this.prisma.merchantPayoutAudit.findMany({ take, orderBy: { createdAt: 'desc' }, select: { id:true, action:true, reason:true, details:true, createdAt:true, actor:{select:{id:true,name:true,role:true}}, payout:{select:{id:true,status:true}} } }),
      this.prisma.adminPermissionAudit.findMany({ take, orderBy: { createdAt: 'desc' }, select: { id:true, beforePermissions:true, afterPermissions:true, createdAt:true, actor:{select:{id:true,name:true,role:true}}, targetUser:{select:{id:true,name:true,role:true}} } }),
    ]);
    const items = [
      ...orders.map((event) => ({ id: `order:${event.id}`, source:'ORDER', action:event.action, occurredAt:event.createdAt, actor:event.actor, reference:event.order.id, details:{ reason:event.reason, fromStatus:event.fromStatus, toStatus:event.toStatus } })),
      ...claims.map((event) => ({ id: `claim:${event.id}`, source:'CLAIM', action:event.action, occurredAt:event.createdAt, actor:event.actor, reference:event.claim.id, details:{ subject:event.claim.subject, note:event.note, fromStatus:event.fromStatus, toStatus:event.toStatus } })),
      ...expenses.map((event) => ({ id: `expense:${event.id}`, source:'EXPENSE', action:event.action, occurredAt:event.createdAt, actor:event.actor, reference:event.expense.id, details:{ title:event.expense.title, note:event.note, fromStatus:event.fromStatus, toStatus:event.toStatus } })),
      ...periods.map((event) => ({ id: `finance-period:${event.id}`, source:'FINANCE_PERIOD', action:event.action, occurredAt:event.createdAt, actor:event.actor, reference:event.period.periodKey, details:event.details })),
      ...paymentInstructions.map((event) => ({ id: `payment-instructions:${event.id}`, source:'PAYMENT_SETTINGS', action:'PAYMENT_INSTRUCTIONS_UPDATED', occurredAt:event.createdAt, actor:event.actor, reference:event.id, details:{ reason:event.reason } })),
      ...payouts.map((event) => ({ id: `payout:${event.id}`, source:'PAYOUT', action:event.action, occurredAt:event.createdAt, actor:event.actor, reference:event.payout.id, details:{ reason:event.reason, status:event.payout.status, metadata:event.details } })),
      ...permissionChanges.map((event) => ({ id: `admin-permissions:${event.id}`, source:'ADMIN_PERMISSIONS', action:'ADMIN_PERMISSIONS_UPDATED', occurredAt:event.createdAt, actor:event.actor, reference:event.targetUser.id, details:{ targetName:event.targetUser.name, targetRole:event.targetUser.role, beforePermissions:event.beforePermissions, afterPermissions:event.afterPermissions } })),
    ].sort((a,b)=>b.occurredAt.getTime()-a.occurredAt.getTime()).slice(0,200);
    return { items, total: items.length };
  }

  async customerPayments(customerId: string) {
    const customer = await this.prisma.user.findUnique({
      where: { id: customerId },
      select: { id: true, role: true },
    });
    if (!customer || customer.role !== Role.CLIENT) throw new NotFoundException('Client introuvable.');

    const payments = await this.prisma.paymentTransaction.findMany({
      where: { order: { customerId } },
      select: {
        id: true,
        orderId: true,
        provider: true,
        status: true,
        amount: true,
        mobileMoneyFee: true,
        currency: true,
        phone: true,
        providerReference: true,
        externalTransactionId: true,
        paidAt: true,
        createdAt: true,
        updatedAt: true,
        order: { select: { id: true, status: true, totalAmount: true, createdAt: true } },
        refunds: {
          select: { id: true, amount: true, currency: true, status: true, reason: true, processedAt: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    return {
      items: payments.map((payment) => ({
        ...payment,
        amount: payment.amount.toString(),
        mobileMoneyFee: payment.mobileMoneyFee.toString(),
        order: payment.order ? { ...payment.order, totalAmount: payment.order.totalAmount.toString() } : null,
        refunds: payment.refunds.map((refund) => ({ ...refund, amount: refund.amount.toString() })),
      })),
      total: payments.length,
    };
  }

  async customerActivity(customerId: string) {
    const customer = await this.prisma.user.findUnique({
      where: { id: customerId },
      select: { id: true, role: true },
    });
    if (!customer || customer.role !== Role.CLIENT) throw new NotFoundException('Client introuvable.');

    const [orders, payments, claims] = await Promise.all([
      this.prisma.order.findMany({
        where: { customerId },
        select: {
          id: true,
          createdAt: true,
          status: true,
          audits: {
            select: {
              id: true,
              action: true,
              fromStatus: true,
              toStatus: true,
              reason: true,
              details: true,
              createdAt: true,
              actor: { select: { id: true, name: true, role: true } },
            },
            orderBy: { createdAt: 'desc' },
            take: 100,
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.prisma.paymentTransaction.findMany({
        where: { order: { customerId } },
        select: {
          id: true,
          orderId: true,
          status: true,
          provider: true,
          amount: true,
          currency: true,
          paidAt: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),      this.prisma.claim.findMany({
        where: { customerId },
        select: {
          id: true,
          subject: true,
          createdAt: true,
          status: true,
          audits: {
            select: {
              id: true, action: true, fromStatus: true, toStatus: true,
              note: true, createdAt: true,
              actor: { select: { id: true, name: true, role: true } },
            },
            orderBy: { createdAt: 'desc' },
            take: 100,
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),

    ]);

    const events = [
      ...orders.map((order) => ({
        id: `order-created:${order.id}`,
        type: 'ORDER_CREATED',
        occurredAt: order.createdAt,
        orderId: order.id,
        metadata: { status: order.status },
      })),
      ...orders.flatMap((order) => order.audits.map((audit) => ({
        id: `order-audit:${audit.id}`,
        type: audit.action,
        occurredAt: audit.createdAt,
        orderId: order.id,
        actor: audit.actor,
        metadata: {
          fromStatus: audit.fromStatus,
          toStatus: audit.toStatus,
          reason: audit.reason,
          details: audit.details,
        },
      }))),
      ...claims.map((claim) => ({
        id: `claim-created:${claim.id}`,
        type: 'CLAIM_CREATED',
        occurredAt: claim.createdAt,
        metadata: { claimId: claim.id, subject: claim.subject, status: claim.status },
      })),
      ...claims.flatMap((claim) => claim.audits.map((audit) => ({
        id: `claim-audit:${audit.id}`,
        type: audit.action,
        occurredAt: audit.createdAt,
        actor: audit.actor,
        metadata: {
          claimId: claim.id,
          subject: claim.subject,
          fromStatus: audit.fromStatus,
          toStatus: audit.toStatus,
          note: audit.note,
        },
      }))),
      ...payments.map((payment) => ({
        id: `payment:${payment.id}`,
        type: `PAYMENT_${payment.status}`,
        occurredAt: payment.paidAt ?? payment.updatedAt ?? payment.createdAt,
        orderId: payment.orderId,
        metadata: {
          paymentId: payment.id,
          provider: payment.provider,
          amount: payment.amount.toString(),
          currency: payment.currency,
          status: payment.status,
        },
      })),
    ];

    events.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime());
    return { items: events.slice(0, 200), total: events.length };
  }

  private async assertUniqueIdentity(
    phone?: string,
    username?: string | null,
    email?: string | null,
    exceptId?: string,
  ) {
    if (!phone && !username && !email) return;
    const existing = await this.prisma.user.findFirst({
      where: {
        OR: [
          ...(phone ? [{ phone }] : []),
          ...(username ? [{ username }] : []),
          ...(email ? [{ email: { equals: email, mode: 'insensitive' as const } }] : []),
        ],
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { phone: true, username: true, email: true },
    });
    if (phone && existing?.phone === phone) {
      throw new ConflictException('Ce téléphone est déjà utilisé.');
    }
    if (username && existing?.username === username) {
      throw new ConflictException('Ce pseudo est déjà utilisé.');
    }
    if (email && existing?.email?.toLowerCase() === email.toLowerCase()) {
      throw new ConflictException('Cette adresse e-mail est déjà utilisée.');
    }
  }

  private throwIdentityConflict(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictException('Ce téléphone, pseudo ou e-mail est déjà utilisé.');
    }
    throw error;
  }
}
