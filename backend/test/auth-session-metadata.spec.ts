import { Role, UserStatus } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { AuthService } from '../src/auth/auth.service';
import { JwtStrategy } from '../src/auth/jwt.strategy';
import { PrismaService } from '../src/prisma/prisma.service';
import { GoogleIdentityService } from '../src/auth/google-identity.service';
import { JwtService } from '@nestjs/jwt';

describe('AuthService admin session metadata', () => {
  it('stores the IP address and user agent when an administrator signs in', async () => {
    const passwordHash = await bcrypt.hash('StrongPassword123', 4);
    const user = {
      id: 'admin-id',
      phone: null,
      username: 'admin',
      name: 'Administrator',
      role: Role.ADMIN,
      status: UserStatus.ACTIVE,
      passwordHash,
    };
    const adminSessionCreate = jest.fn().mockResolvedValue({ id: 'session-id' });
    const prisma = {
      user: {
        findMany: jest.fn().mockResolvedValue([user]),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          isSuperAdmin: false,
          accessRole: { permissions: [] },
          permissionOverrides: [],
        }),
      },
      adminSession: { create: adminSessionCreate },
      adminMfa: { findUnique: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;
    const jwt = { sign: jest.fn().mockReturnValue('signed-token') } as unknown as JwtService;
    const googleIdentity = {} as GoogleIdentityService;
    const service = new AuthService(jwt, prisma, googleIdentity);

    await service.login(
      { identifier: 'admin', password: 'StrongPassword123' },
      { ipAddress: '203.0.113.10', userAgent: 'SuguBa test browser' },
    );

    expect(adminSessionCreate).toHaveBeenCalledWith({
      data: {
        userId: 'admin-id',
        expiresAt: expect.any(Date),
        mfaVerifiedAt: null,
        ipAddress: '203.0.113.10',
        userAgent: 'SuguBa test browser',
      },
      select: { id: true },
    });
  });

  it('limits stored user-agent metadata to 512 characters', async () => {
    const passwordHash = await bcrypt.hash('StrongPassword123', 4);
    const user = {
      id: 'admin-id',
      phone: null,
      username: 'admin',
      name: 'Administrator',
      role: Role.ADMIN,
      status: UserStatus.ACTIVE,
      passwordHash,
    };
    const adminSessionCreate = jest.fn().mockResolvedValue({ id: 'session-id' });
    const prisma = {
      user: {
        findMany: jest.fn().mockResolvedValue([user]),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          isSuperAdmin: false,
          accessRole: { permissions: [] },
          permissionOverrides: [],
        }),
      },
      adminSession: { create: adminSessionCreate },
      adminMfa: { findUnique: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;
    const jwt = { sign: jest.fn().mockReturnValue('signed-token') } as unknown as JwtService;
    const service = new AuthService(jwt, prisma, {} as GoogleIdentityService);
    const longUserAgent = 'a'.repeat(600);

    await service.login(
      { identifier: 'admin', password: 'StrongPassword123' },
      { ipAddress: '203.0.113.10', userAgent: longUserAgent },
    );

    expect(adminSessionCreate.mock.calls[0][0].data.userAgent).toHaveLength(512);
  });
});


describe('AuthService non-admin session lifetime', () => {
  it('issues a 30-day access token to a newly registered client by default', async () => {
    const user = {
      id: 'client-id', phone: null, username: 'client', name: 'Client',
      role: Role.CLIENT, status: UserStatus.ACTIVE,
    };
    const sign = jest.fn().mockReturnValue('client-token');
    const prisma = {
      user: {
        create: jest.fn().mockResolvedValue(user),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          isSuperAdmin: false,
          accessRole: { permissions: [] },
          permissionOverrides: [],
        }),
      },
    } as unknown as PrismaService;
    const service = new AuthService({ sign } as unknown as JwtService, prisma, {} as GoogleIdentityService);

    await service.registerClient({ name: 'Client', username: 'client', password: 'StrongPassword123' } as any);

    expect(sign).toHaveBeenCalledWith(expect.objectContaining({ sub: 'client-id', role: Role.CLIENT }), { expiresIn: '30d' });
  });
});

describe('AuthService administrator logout', () => {
  it('revokes only the authenticated administrator session', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const service = new AuthService(
      {} as JwtService,
      { adminSession: { updateMany } } as unknown as PrismaService,
      {} as GoogleIdentityService,
    );

    await expect(service.logout({ id: 'admin-id', role: Role.ADMIN, phone: null, sessionId: 'session-id' }))
      .resolves.toEqual({ message: 'Déconnexion effectuée.' });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'session-id', userId: 'admin-id', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('rejects an administrator logout without a session identifier', async () => {
    const updateMany = jest.fn();
    const service = new AuthService(
      {} as JwtService,
      { adminSession: { updateMany } } as unknown as PrismaService,
      {} as GoogleIdentityService,
    );

    await expect(service.logout({ id: 'admin-id', role: Role.ADMIN, phone: null }))
      .rejects.toThrow('Session administrateur invalide.');
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('does not attempt admin-session revocation for non-admin accounts', async () => {
    const updateMany = jest.fn();
    const service = new AuthService(
      {} as JwtService,
      { adminSession: { updateMany } } as unknown as PrismaService,
      {} as GoogleIdentityService,
    );

    await expect(service.logout({ id: 'client-id', role: Role.CLIENT, phone: null }))
      .resolves.toEqual({ message: 'Déconnexion effectuée.' });
    expect(updateMany).not.toHaveBeenCalled();
  });
});


describe('AuthService logout and JwtStrategy session enforcement', () => {
  it('rejects the same administrator token immediately after server logout', async () => {
    let revokedAt: Date | null = null;
    const updateMany = jest.fn(async ({ where, data }: any) => {
      if (where.id === 'session-id' && where.userId === 'admin-id' && revokedAt === null) {
        revokedAt = data.revokedAt;
        return { count: 1 };
      }
      return { count: 0 };
    });
    const findFirst = jest.fn(async () => revokedAt === null
      ? { id: 'session-id', mfaVerifiedAt: null }
      : null);
    const prisma = {
      adminSession: { updateMany, findFirst },
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'admin-id',
          phone: null,
          role: Role.ADMIN,
          status: UserStatus.ACTIVE,
          isSuperAdmin: false,
          accessRole: { permissions: [] },
          permissionOverrides: [],
          adminMfa: null,
        }),
      },
    } as unknown as PrismaService;
    const authService = new AuthService({} as JwtService, prisma, {} as GoogleIdentityService);
    const strategy = Object.create(JwtStrategy.prototype) as any;
    strategy.prisma = prisma;

    await authService.logout({
      id: 'admin-id',
      role: Role.ADMIN,
      phone: null,
      sessionId: 'session-id',
    });

    await expect(strategy.validate(
      { originalUrl: '/api/v1/auth/me', method: 'GET' } as any,
      { sub: 'admin-id', sid: 'session-id' },
    )).rejects.toThrow('révoquée ou expirée');
    expect(findFirst).toHaveBeenCalled();
  });
});
