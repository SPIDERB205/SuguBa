import { JwtService } from '@nestjs/jwt';
import { PaymentMethod, Prisma, Role, ShopMemberRole, UserStatus } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { AuthService } from '../src/auth/auth.service';
import { GoogleIdentityService } from '../src/auth/google-identity.service';
import { ConversationsService } from '../src/conversations/conversations.service';
import { FavoritesService } from '../src/favorites/favorites.service';
import { PERMISSIONS } from '../src/lib/permissions';
import { PrismaService } from '../src/prisma/prisma.service';
import { createUserSchema, loginSchema, updateUserSchema } from '../src/common/validation/schemas';
import { UsersService } from '../src/users/users.service';
import { OrdersController } from '../src/orders/orders.controller';
import { OrdersService } from '../src/orders/orders.service';
import { CreateOrderDto } from '../src/orders/dto/create-order.dto';
import { ZodValidationPipe } from '../src/common/pipes/zod-validation.pipe';

describe('client features', () => {
  const client = { id: 'customer', phone: null, role: Role.CLIENT };
  const owner = { id: 'owner', phone: null, role: Role.MERCHANT };
  const stranger = { id: 'stranger', phone: null, role: Role.CLIENT };
  const superAdmin = { id: 'super', phone: null, role: Role.ADMIN, isSuperAdmin: true };
  const access = { isSuperAdmin: false, accessRole: { permissions: [] }, permissionOverrides: [] };

  it('returns actionable login validation errors without exposing submitted values', () => {
    const pipe = new ZodValidationPipe(loginSchema);
    try {
      pipe.transform({ identifier: 'a', password: 'abc' });
      throw new Error('Expected validation to fail');
    } catch (error) {
      expect(error).toMatchObject({
        status: 400,
        response: {
          errors: [
            'identifier: Le pseudo ou l’adresse e-mail doit contenir au moins 2 caractères.',
            'password: Le mot de passe doit contenir au moins 8 caractères.',
          ],
        },
      });
    }
    expect(loginSchema.safeParse({ identifier: 'admin', password: 'password123' }).success).toBe(true);
  });

  it('authenticates with a normalized email without changing username login', async () => {
    const user = {
      id: 'admin', phone: null, username: 'admin', name: 'Admin',
      role: Role.ADMIN, status: UserStatus.ACTIVE,
      passwordHash: await bcrypt.hash('password123', 4),
    };
    const findFirst = jest.fn().mockResolvedValue(user);
    const service = new AuthService(
      new JwtService({ secret: 'test-secret' }),
      { user: { findFirst, findUniqueOrThrow: jest.fn().mockResolvedValue(access) }, adminSession: { create: jest.fn().mockResolvedValue({ id: 'session-admin' }) }, adminMfa: { findUnique: jest.fn().mockResolvedValue(null) } } as unknown as PrismaService,
      {} as GoogleIdentityService,
    );
    const input = loginSchema.parse({ email: '  Admin@Example.com ', password: 'password123' });
    const loginResult = await service.login(input);
    expect('user' in loginResult ? loginResult.user.id : null).toBe('admin');
    expect(findFirst.mock.calls[0][0].where.AND).toEqual([
      { email: { equals: 'admin@example.com', mode: 'insensitive' } },
    ]);
    await service.login({ username: 'admin', password: 'password123' });
    expect(findFirst.mock.calls[1][0].where.AND).toEqual([{ username: 'admin' }]);
    await expect(service.login({ email: 'admin@example.com', password: 'wrong-password' }))
      .rejects.toMatchObject({ status: 401 });
    expect(loginSchema.safeParse({ email: 'invalid', password: 'password123' }).success).toBe(false);
  });

  it('accepts a single username or email identifier and rejects ambiguous matches', async () => {
    const user = {
      id: 'admin', phone: null, username: 'admin', name: 'Admin',
      role: Role.ADMIN, status: UserStatus.ACTIVE,
      passwordHash: await bcrypt.hash('password123', 4),
    };
    const findMany = jest.fn().mockResolvedValue([user]);
    const service = new AuthService(
      new JwtService({ secret: 'test-secret' }),
      { user: { findMany, findUniqueOrThrow: jest.fn().mockResolvedValue(access) }, adminSession: { create: jest.fn().mockResolvedValue({ id: 'session-admin' }) }, adminMfa: { findUnique: jest.fn().mockResolvedValue(null) } } as unknown as PrismaService,
      {} as GoogleIdentityService,
    );
    await service.login(loginSchema.parse({ identifier: ' admin ', password: 'password123' }));
    await service.login(loginSchema.parse({ identifier: 'Admin@Example.com', password: 'password123' }));
    expect(findMany.mock.calls[1][0].where.OR).toEqual([
      { username: 'Admin@Example.com' },
      { email: { equals: 'Admin@Example.com', mode: 'insensitive' } },
    ]);
    findMany.mockResolvedValueOnce([user, { ...user, id: 'other' }]);
    await expect(service.login({ identifier: 'ambiguous', password: 'password123' }))
      .rejects.toMatchObject({ status: 401 });
    expect(loginSchema.safeParse({ identifier: 'admin', username: 'other', password: 'password123' }).success).toBe(false);
  });

  it('normalizes admin-managed emails, rejects duplicates, and allows clearing an email', async () => {
    const create = jest.fn().mockResolvedValue({});
    const update = jest.fn().mockResolvedValue({});
    const findFirst = jest.fn().mockResolvedValue(null);
    const prisma = { user: { create, update, findFirst, findUnique: jest.fn().mockResolvedValue({ id: 'user' }) } };
    const service = new UsersService(prisma as unknown as PrismaService);
    const input = createUserSchema.parse({
      name: 'Client', phone: '+22360000000', username: 'client', password: 'password123',
      role: Role.CLIENT, email: '  Test@Example.com ',
    });
    await service.create(input, superAdmin);
    expect(create.mock.calls[0][0].data.email).toBe('test@example.com');
    findFirst.mockResolvedValueOnce({ phone: null, username: null, email: 'TEST@example.com' });
    await expect(service.update('user', updateUserSchema.parse({ email: 'Test@Example.com' }), superAdmin))
      .rejects.toMatchObject({ status: 409 });
    expect(findFirst.mock.calls[1][0].where.id).toEqual({ not: 'user' });
    await service.update('user', updateUserSchema.parse({ email: null }), superAdmin);
    expect(update.mock.calls[0][0].data.email).toBeNull();
    create.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError('duplicate', { code: 'P2002', clientVersion: 'test' }));
    await expect(service.create(input, superAdmin)).rejects.toMatchObject({ status: 409 });
    expect(createUserSchema.safeParse({ ...input, email: 'invalid' }).success).toBe(false);
  });

  it('restricts global permission changes to superadmins and stores role overrides', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: 'target' }]),
      user: { findUnique: jest.fn().mockResolvedValue({
        isSuperAdmin: false,
        accessRole: { permissions: [{ permissionCode: 'products.view_product' }] },
        permissionOverrides: [],
      }) },
      accessPermission: { findMany: jest.fn().mockResolvedValue([
        { code: 'products.view_product' }, { code: 'products.add_product' },
      ]) },
      userPermission: { deleteMany: jest.fn(), createMany: jest.fn() },
      adminPermissionAudit: { create: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn((callback) => callback(tx)),
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'target', role: Role.CLIENT, isSuperAdmin: false }) },
    };
    const service = new UsersService(prisma as unknown as PrismaService);
    const admin = { id: 'admin', phone: null, role: Role.ADMIN, isSuperAdmin: false };
    await expect(service.setPermissions('target', [], admin)).rejects.toMatchObject({ status: 403 });
    await expect(service.update('target', { role: Role.ADMIN }, admin)).rejects.toMatchObject({ status: 403 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    await service.setPermissions('target', ['products.add_product'], superAdmin);
    expect(tx.userPermission.createMany).toHaveBeenCalledWith({ data: [
      { userId: 'target', permissionCode: 'products.view_product', allowed: false },
      { userId: 'target', permissionCode: 'products.add_product', allowed: true },
    ] });
    tx.user.findUnique.mockResolvedValueOnce({ isSuperAdmin: true, accessRole: { permissions: [] }, permissionOverrides: [] });
    await expect(service.setPermissions('target', [], superAdmin)).rejects.toMatchObject({ status: 403 });
    tx.user.findUnique.mockResolvedValueOnce({
      isSuperAdmin: false,
      accessRole: { permissions: [{ permissionCode: 'subscriptions.view_subscription' }] },
      permissionOverrides: [],
    });
    tx.accessPermission.findMany.mockResolvedValueOnce([{ code: 'subscriptions.view_subscription' }]);
    await expect(service.setPermissions('target', [], superAdmin)).resolves.toEqual({
      permissions: ['subscriptions.view_subscription'],
    });
  });

  it('allows shop-specific grants despite global revocation but denies a revoked owner permission', async () => {
    const { assertShopPermission, resolvePermissions } = require('../src/lib/permissions');
    const permission = PERMISSIONS.products.change_product;
    expect(resolvePermissions([permission], [{ permissionCode: permission, allowed: false }], false)).toEqual([]);
    const prisma = {
      shop: { findUnique: jest.fn().mockResolvedValue({
        userId: 'owner', members: [{ role: ShopMemberRole.CATALOG_AGENT, customPermissions: [] }],
      }) },
    } as unknown as PrismaService;
    await assertShopPermission(prisma, { id: 'agent', role: Role.CLIENT, permissions: [] }, 'shop', permission);
    (prisma.shop.findUnique as jest.Mock).mockResolvedValueOnce({ userId: 'owner', members: [] });
    await expect(assertShopPermission(prisma, { id: 'owner', role: Role.MERCHANT, permissions: [] }, 'shop', permission))
      .rejects.toMatchObject({ status: 403 });
  });

  it('rejects orders for another customer and revoked ordering permission', async () => {
    const create = jest.fn();
    const controller = new OrdersController({ create } as unknown as OrdersService);
    const dto: CreateOrderDto = { customerId: 'other', shopId: 'shop', paymentMethod: PaymentMethod.CASH_ON_DELIVERY, items: [] };
    await expect(controller.create(client, dto)).rejects.toMatchObject({ status: 403 });
    await expect(controller.create({ ...client, permissions: [] }, { ...dto, customerId: 'customer' }))
      .rejects.toMatchObject({ status: 403 });
    expect(create).not.toHaveBeenCalled();
  });

  it('creates a password account and rejects duplicate usernames', async () => {
    const user = { id: 'customer', name: 'Client', username: 'client', phone: null, role: Role.CLIENT, status: UserStatus.ACTIVE };
    const create = jest.fn().mockResolvedValue(user);
    const prisma = { user: { create, findUniqueOrThrow: jest.fn().mockResolvedValue(access) } };
    const service = new AuthService(new JwtService({ secret: 'test-secret' }), prisma as unknown as PrismaService, {} as GoogleIdentityService);
    const result = await service.registerClient({ name: 'Client', username: 'client', password: 'password123' });
    expect(result.user.id).toBe('customer');
    expect(await bcrypt.compare('password123', create.mock.calls[0][0].data.passwordHash)).toBe(true);
    expect(create.mock.calls[0][0].data.role).toBe(Role.CLIENT);
    create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('duplicate', { code: 'P2002', clientVersion: 'test' }));
    await expect(service.registerClient({ name: 'Client', username: 'client', password: 'password123' })).rejects.toMatchObject({ status: 409 });
  });

  it('uses the verified Google subject and rejects suspended accounts', async () => {
    const verify = jest.fn().mockResolvedValue({ subject: 'verified-subject', name: 'Client' });
    const upsert = jest.fn().mockResolvedValue({ id: 'customer', phone: null, username: null, name: 'Client', role: Role.CLIENT, status: UserStatus.SUSPENDED });
    const service = new AuthService(
      new JwtService({ secret: 'test-secret' }),
      { user: { upsert } } as unknown as PrismaService,
      { verify } as unknown as GoogleIdentityService,
    );
    await expect(service.googleLogin('token')).rejects.toMatchObject({ status: 401 });
    expect(verify).toHaveBeenCalledWith('token');
    expect(upsert.mock.calls[0][0].where).toEqual({ googleSubject: 'verified-subject' });
  });

  it('isolates favorites and rejects products that are not public', async () => {
    const prisma = {
      product: { findFirst: jest.fn().mockResolvedValue(null) },
      favorite: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0), deleteMany: jest.fn().mockResolvedValue({ count: 0 }) },
    };
    const service = new FavoritesService(prisma as unknown as PrismaService);
    await expect(service.add('customer', 'hidden')).rejects.toMatchObject({ status: 404 });
    await service.list('customer', 2, 20);
    expect(prisma.favorite.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ userId: 'customer', product: expect.objectContaining({ isPublished: true }) }),
      skip: 20,
    }));
    await service.remove('customer', 'product');
    expect(prisma.favorite.deleteMany).toHaveBeenCalledWith({ where: { userId: 'customer', productId: 'product' } });
  });

  it('restricts conversation reading and replying to the customer, owner and permitted agents', async () => {
    const findUnique = jest.fn().mockResolvedValue({ id: 'conversation', customerId: 'customer', shopId: 'shop' });
    const shopFind = jest.fn().mockResolvedValue({ userId: 'owner', members: [] });
    const findMany = jest.fn().mockResolvedValue([]);
    const tx = {
      shopMessage: { create: jest.fn().mockResolvedValue({ id: 'message', createdAt: new Date() }) },
      shopConversation: { update: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      shopConversation: { findUnique, findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
      shop: { findUnique: shopFind },
      shopMessage: { findMany, count: jest.fn().mockResolvedValue(0) },
      $transaction: jest.fn((callback) => callback(tx)),
    };
    const service = new ConversationsService(prisma as unknown as PrismaService);
    await service.list(client, undefined, 1, 20);
    expect(prisma.shopConversation.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { customerId: 'customer' } }));
    await expect(service.list(stranger, 'shop', 1, 20)).rejects.toMatchObject({ status: 403 });
    await service.messages(client, 'conversation', 1, 20);
    await service.send(owner, 'conversation', 'Bonjour');
    await expect(service.messages(stranger, 'conversation', 1, 20)).rejects.toMatchObject({ status: 403 });
    await expect(service.messages({ ...stranger, role: Role.ADMIN }, 'conversation', 1, 20)).rejects.toMatchObject({ status: 403 });
    shopFind.mockResolvedValue({ userId: 'owner', members: [{ role: ShopMemberRole.CATALOG_AGENT, customPermissions: [PERMISSIONS.messages.view_message] }] });
    await service.messages(stranger, 'conversation', 1, 20);
    await expect(service.send(stranger, 'conversation', 'Bonjour')).rejects.toMatchObject({ status: 403 });
    expect(tx.shopMessage.create).toHaveBeenCalledTimes(1);
  });
});
