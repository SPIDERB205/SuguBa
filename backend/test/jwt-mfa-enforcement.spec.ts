import { Role, UserStatus } from '@prisma/client';
import { JwtStrategy } from '../src/auth/jwt.strategy';
import { PrismaService } from '../src/prisma/prisma.service';

describe('JwtStrategy MFA enforcement', () => {
  const request = { originalUrl: '/api/v1/auth/me', method: 'GET' } as any;
  const originalMfaRequired = process.env.ADMIN_MFA_REQUIRED;
  const originalNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    delete process.env.ADMIN_MFA_REQUIRED;
    delete process.env.NODE_ENV;
  });

  afterEach(() => {
    if (originalMfaRequired === undefined) delete process.env.ADMIN_MFA_REQUIRED;
    else process.env.ADMIN_MFA_REQUIRED = originalMfaRequired;
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
  });

  function strategyWith(prisma: unknown) {
    const strategy = Object.create(JwtStrategy.prototype) as any;
    strategy.prisma = prisma;
    return strategy as JwtStrategy;
  }

  it('rejects a privileged administrator session that did not complete MFA', async () => {
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({
        id: 'admin-1', phone: null, role: Role.ADMIN, status: UserStatus.ACTIVE, isSuperAdmin: true,
        accessRole: { permissions: [] }, permissionOverrides: [], adminMfa: { enabledAt: new Date() },
      }) },
      adminSession: { findFirst: jest.fn().mockResolvedValue({ id: 'session-1', mfaVerifiedAt: null }) },
    } as unknown as PrismaService;
    const strategy = strategyWith(prisma);

    await expect(strategy.validate(request, { sub: 'admin-1', sid: 'session-1' }))
      .rejects.toThrow('vérification MFA est obligatoire');
  });

  it('accepts a privileged administrator session only when MFA is enrolled and verified', async () => {
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({
        id: 'admin-2', phone: null, role: Role.ADMIN, status: UserStatus.ACTIVE, isSuperAdmin: true,
        accessRole: { permissions: [] }, permissionOverrides: [], adminMfa: { enabledAt: new Date() },
      }) },
      adminSession: { findFirst: jest.fn().mockResolvedValue({ id: 'session-2', mfaVerifiedAt: new Date() }) },
    } as unknown as PrismaService;
    const strategy = strategyWith(prisma);

    const result = await strategy.validate(request, { sub: 'admin-2', sid: 'session-2' }) as { sessionId?: string; isSuperAdmin?: boolean };

    expect(result.sessionId).toBe('session-2');
    expect(result.isSuperAdmin).toBe(true);
  });

  it('does not require MFA for an administrator without privileged permissions', async () => {
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({
        id: 'admin-3', phone: null, role: Role.ADMIN, status: UserStatus.ACTIVE, isSuperAdmin: false,
        accessRole: { permissions: [{ permissionCode: 'shops.view_shop' }] },
        permissionOverrides: [], adminMfa: null,
      }) },
      adminSession: { findFirst: jest.fn().mockResolvedValue({ id: 'session-3', mfaVerifiedAt: null }) },
    } as unknown as PrismaService;
    const strategy = strategyWith(prisma);

    const result = await strategy.validate(request, { sub: 'admin-3', sid: 'session-3' }) as { sessionId?: string };

    expect(result.sessionId).toBe('session-3');
  });

  it('allows superadmin without enrolled MFA in non-production when ADMIN_MFA_REQUIRED is false', async () => {
    process.env.NODE_ENV = 'development';
    process.env.ADMIN_MFA_REQUIRED = 'false';
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({
        id: 'admin-1', phone: null, role: Role.ADMIN, status: UserStatus.ACTIVE, isSuperAdmin: true,
        accessRole: { permissions: [] }, permissionOverrides: [], adminMfa: null,
      }) },
      adminSession: { findFirst: jest.fn().mockResolvedValue({ id: 'session-1', mfaVerifiedAt: null }) },
    } as unknown as PrismaService;
    const strategy = strategyWith(prisma);

    const result = await strategy.validate(request, { sub: 'admin-1', sid: 'session-1' }) as { sessionId?: string; isSuperAdmin?: boolean };

    expect(result.sessionId).toBe('session-1');
    expect(result.isSuperAdmin).toBe(true);
  });
});


describe('JwtStrategy administrator session and permission checks', () => {
  const request = { originalUrl: '/api/v1/auth/me', method: 'GET' } as any;
  const originalMfaRequired = process.env.ADMIN_MFA_REQUIRED;
  const originalNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    delete process.env.ADMIN_MFA_REQUIRED;
    delete process.env.NODE_ENV;
  });

  afterEach(() => {
    if (originalMfaRequired === undefined) delete process.env.ADMIN_MFA_REQUIRED;
    else process.env.ADMIN_MFA_REQUIRED = originalMfaRequired;
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
  });

  function strategyWith(prisma: unknown) {
    const strategy = Object.create(JwtStrategy.prototype) as any;
    strategy.prisma = prisma;
    return strategy as JwtStrategy;
  }

  it('rejects a revoked or expired administrator session', async () => {
    const findFirst = jest.fn().mockResolvedValue(null);
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({
        id: 'admin-4', phone: null, role: Role.ADMIN, status: UserStatus.ACTIVE, isSuperAdmin: false,
        accessRole: { permissions: [{ permissionCode: 'shops.view_shop' }] },
        permissionOverrides: [], adminMfa: null,
      }) },
      adminSession: { findFirst },
    } as unknown as PrismaService;
    const strategy = strategyWith(prisma);

    await expect(strategy.validate(request, { sub: 'admin-4', sid: 'revoked-session' }))
      .rejects.toThrow('révoquée ou expirée');
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        id: 'revoked-session',
        userId: 'admin-4',
        revokedAt: null,
        expiresAt: { gt: expect.any(Date) },
      },
      select: { id: true, mfaVerifiedAt: true },
    });
  });

  it('uses database permissions and ignores privilege claims copied into the JWT', async () => {
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({
        id: 'admin-5', phone: null, role: Role.ADMIN, status: UserStatus.ACTIVE, isSuperAdmin: false,
        accessRole: { permissions: [{ permissionCode: 'shops.view_shop' }] },
        permissionOverrides: [], adminMfa: null,
      }) },
      adminSession: { findFirst: jest.fn().mockResolvedValue({ id: 'session-5', mfaVerifiedAt: null }) },
    } as unknown as PrismaService;
    const strategy = strategyWith(prisma);

    const result = await strategy.validate(request, {
      sub: 'admin-5', sid: 'session-5', isSuperAdmin: true, permissions: ['finance.manage'],
    } as any) as { isSuperAdmin: boolean; permissions: string[] };

    expect(result.isSuperAdmin).toBe(false);
    expect(result.permissions).toEqual(['shops.view_shop']);
  });

  it('requires MFA when a sensitive permission is currently assigned in the database', async () => {
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({
        id: 'admin-6', phone: null, role: Role.ADMIN, status: UserStatus.ACTIVE, isSuperAdmin: false,
        accessRole: { permissions: [{ permissionCode: 'finance.view_reports' }] },
        permissionOverrides: [], adminMfa: null,
      }) },
      adminSession: { findFirst: jest.fn().mockResolvedValue({ id: 'session-6', mfaVerifiedAt: null }) },
    } as unknown as PrismaService;
    const strategy = strategyWith(prisma);

    await expect(strategy.validate(request, { sub: 'admin-6', sid: 'session-6' }))
      .rejects.toThrow('vérification MFA est obligatoire');
  });
});
