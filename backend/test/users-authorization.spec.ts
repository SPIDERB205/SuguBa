import { ForbiddenException } from '@nestjs/common';
import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role, UserStatus } from '@prisma/client';
import { ROLES_KEY, RolesGuard } from '../src/common/guards/roles.guard';
import { UsersService } from '../src/users/users.service';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Users authorization', () => {
  const reflector = {
    getAllAndOverride: jest.fn().mockReturnValue([Role.ADMIN]),
  } as unknown as Reflector;
  const guard = new RolesGuard(reflector);

  function contextWithUser(user: unknown): ExecutionContext {
    return {
      switchToHttp: () => ({
        getRequest: () => ({ user }),
      }),
      getHandler: () => undefined,
      getClass: () => undefined,
    } as unknown as ExecutionContext;
  }

  it('accepts an authenticated administrator', () => {
    expect(guard.canActivate(contextWithUser({ id: 'admin', role: Role.ADMIN }))).toBe(true);
  });

  it('rejects a non-admin after authentication', () => {
    expect(() =>
      guard.canActivate(contextWithUser({ id: 'client', role: Role.CLIENT })),
    ).toThrow(ForbiddenException);
  });

  it('still rejects requests with no authenticated role', () => {
    expect(() => guard.canActivate(contextWithUser(undefined))).toThrow(
      'Accès refusé : rôle utilisateur manquant.',
    );
  });
});

describe('UsersService lifecycle and role permissions', () => {
  it('revokes active admin sessions when deactivating an account', async () => {
    const adminSessionUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const tx = {
      user: { update: jest.fn().mockResolvedValue({ id: 'admin-2', status: UserStatus.DELETED }) },
      adminSession: { updateMany: adminSessionUpdateMany },
    };
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'admin-2', role: Role.ADMIN, isSuperAdmin: false }) },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    } as unknown as PrismaService;
    const service = new UsersService(prisma);

    const result = await service.deactivate('admin-2', { id: 'root-1', phone: null, role: Role.ADMIN, isSuperAdmin: true });

    expect(result).toEqual({ id: 'admin-2', status: UserStatus.DELETED });
    expect(adminSessionUpdateMany).toHaveBeenCalledWith({
      where: { userId: 'admin-2', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('revokes active admin sessions when suspending or changing role/password, and keeps them on name edits', async () => {
    const adminSessionUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const directUserUpdate = jest.fn().mockResolvedValue({ id: 'admin-2', name: 'Nouveau Nom' });
    const tx = {
      user: { update: jest.fn().mockResolvedValue({ id: 'admin-2', status: UserStatus.SUSPENDED }) },
      adminSession: { updateMany: adminSessionUpdateMany },
    };
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'admin-2', role: Role.ADMIN, status: UserStatus.ACTIVE, isSuperAdmin: false }), update: directUserUpdate },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    } as unknown as PrismaService;
    const service = new UsersService(prisma);
    const root = { id: 'root-1', phone: null, role: Role.ADMIN, isSuperAdmin: true };

    await service.update('admin-2', { status: 'SUSPENDED' }, root);
    expect(adminSessionUpdateMany).toHaveBeenCalledTimes(1);

    await service.update('admin-2', { name: 'Nouveau Nom' }, root);
    expect(directUserUpdate).toHaveBeenCalledTimes(1);
    expect(adminSessionUpdateMany).toHaveBeenCalledTimes(1);
  });

  it('logs role permission updates when superadmin updates role defaults', async () => {
    const tx = {
      accessPermission: { findMany: jest.fn().mockResolvedValue([{ code: 'shops.view_shop' }, { code: 'orders.view_order' }]) },
      rolePermission: {
        findMany: jest.fn().mockResolvedValue([{ permissionCode: 'shops.view_shop' }]),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
        createMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
    };
    const prisma = {
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    } as unknown as PrismaService;
    const service = new UsersService(prisma);
    const logSpy = jest.spyOn((service as any).logger, 'log').mockImplementation(() => undefined);

    const result = await service.setRolePermissions(
      Role.CLIENT,
      ['orders.view_order', 'shops.view_shop'],
      { id: 'root-1', phone: null, role: Role.ADMIN, isSuperAdmin: true },
    );

    expect(result).toEqual({ code: Role.CLIENT, permissions: ['orders.view_order', 'shops.view_shop'] });
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('Role permissions updated by root-1 for CLIENT'));
  });
});
