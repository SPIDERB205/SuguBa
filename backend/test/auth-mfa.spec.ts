import { createHmac } from 'crypto';
import { Role, UserStatus } from '@prisma/client';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from '../src/auth/auth.service';
import { GoogleIdentityService } from '../src/auth/google-identity.service';
import { PrismaService } from '../src/prisma/prisma.service';

function totp(secret: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const character of secret) bits += alphabet.indexOf(character).toString(2).padStart(5, '0');
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac('sha1', Buffer.from(bytes)).update(message).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24) | ((digest[offset + 1] & 0xff) << 16) | ((digest[offset + 2] & 0xff) << 8) | (digest[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

describe('AuthService administrator MFA', () => {
  const originalKey = process.env.MFA_ENCRYPTION_KEY;
  const originalMfaRequired = process.env.ADMIN_MFA_REQUIRED;
  const originalNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    delete process.env.ADMIN_MFA_REQUIRED;
    delete process.env.NODE_ENV;
  });

  afterEach(() => {
    if (originalKey === undefined) delete process.env.MFA_ENCRYPTION_KEY;
    else process.env.MFA_ENCRYPTION_KEY = originalKey;
    if (originalMfaRequired === undefined) delete process.env.ADMIN_MFA_REQUIRED;
    else process.env.ADMIN_MFA_REQUIRED = originalMfaRequired;
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    jest.restoreAllMocks();
  });

  it('encrypts the TOTP secret at rest and decrypts it with the configured AES key', () => {
    process.env.MFA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
    const service = new AuthService({} as JwtService, {} as PrismaService, {} as GoogleIdentityService);
    const secret = 'JBSWY3DPEHPK3PXP';
    const encrypted = (service as any).encryptMfaSecret(secret) as string;
    expect(encrypted).not.toContain(secret);
    expect((service as any).decryptMfaSecret(encrypted)).toBe(secret);
  });

  it('validates RFC 6238 six-digit codes and rejects invalid input', () => {
    const service = new AuthService({} as JwtService, {} as PrismaService, {} as GoogleIdentityService);
    const secret = 'JBSWY3DPEHPK3PXP';
    expect((service as any).findTotpCounter(secret, totp(secret))).not.toBeNull();
    expect((service as any).findTotpCounter(secret, 'not-a-code')).toBeNull();
  });

  it('requires setup for a privileged administrator without an enrolled factor', async () => {
    const user = { id: 'admin-1', phone: null, username: 'admin', name: 'Admin', role: Role.ADMIN, status: UserStatus.ACTIVE };
    const prisma = {
      user: { findUniqueOrThrow: jest.fn().mockResolvedValue({ isSuperAdmin: true, accessRole: { permissions: [] }, permissionOverrides: [] }) },
      adminMfa: { findUnique: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;
    const jwt = { sign: jest.fn().mockReturnValue('short-lived-setup-token') } as unknown as JwtService;
    const service = new AuthService(jwt, prisma, {} as GoogleIdentityService);

    const result = await (service as any).startAdminAuthentication(user);

    expect(result).toEqual({ mfaSetupRequired: true, setupToken: 'short-lived-setup-token' });
    expect(jwt.sign).toHaveBeenCalledWith({ sub: 'admin-1', purpose: 'admin_mfa_setup' }, { expiresIn: '10m' });
  });

  it('issues a server session only after a valid TOTP challenge and records the event', async () => {
    process.env.MFA_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString('base64');
    const secret = 'JBSWY3DPEHPK3PXP';
    const user = { id: 'admin-2', phone: null, username: 'admin2', name: 'Admin 2', role: Role.ADMIN, status: UserStatus.ACTIVE };
    const encryptor = new AuthService({} as JwtService, {} as PrismaService, {} as GoogleIdentityService);
    const encrypted = (encryptor as any).encryptMfaSecret(secret) as string;
    const auditCreate = jest.fn().mockResolvedValue({});
    const sessionCreate = jest.fn().mockResolvedValue({ id: 'session-1' });
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue(user),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ isSuperAdmin: true, accessRole: { permissions: [] }, permissionOverrides: [] }),
      },
      adminMfa: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'mfa-1', userId: user.id, secretEncrypted: encrypted, enabledAt: new Date(),
          pendingSecretEncrypted: null, pendingExpiresAt: null, lastUsedStep: null, createdAt: new Date(), updatedAt: new Date(),
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      adminSession: { create: sessionCreate },
      adminSecurityAudit: { create: auditCreate },
    } as unknown as PrismaService;
    const jwt = {
      verifyAsync: jest.fn().mockResolvedValue({ sub: user.id, purpose: 'admin_mfa_challenge' }),
      sign: jest.fn().mockReturnValue('access-token'),
    } as unknown as JwtService;
    const service = new AuthService(jwt, prisma, {} as GoogleIdentityService);

    const result = await service.verifyMfaChallenge('challenge-token', totp(secret), {
      ipAddress: '203.0.113.10',
      userAgent: 'Test browser',
    });

    expect(result.access_token).toBe('access-token');
    expect(prisma.adminMfa.updateMany).toHaveBeenCalled();
    expect(sessionCreate).toHaveBeenCalled();
    expect(auditCreate).toHaveBeenCalledWith({
      data: { userId: user.id, action: 'MFA_LOGIN_VERIFIED', ipAddress: '203.0.113.10', userAgent: 'Test browser' },
    });
  });

  it('rejects replayed TOTP steps', async () => {
    process.env.MFA_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString('base64');
    const secret = 'JBSWY3DPEHPK3PXP';
    const user = { id: 'admin-3', phone: null, username: 'admin3', name: 'Admin 3', role: Role.ADMIN, status: UserStatus.ACTIVE };
    const encryptor = new AuthService({} as JwtService, {} as PrismaService, {} as GoogleIdentityService);
    const encrypted = (encryptor as any).encryptMfaSecret(secret) as string;
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(user) },
      adminMfa: {
        findUnique: jest.fn().mockResolvedValue({ id: 'mfa-2', userId: user.id, secretEncrypted: encrypted, enabledAt: new Date() }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      adminMfaRecoveryCode: { findFirst: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;
    const jwt = { verifyAsync: jest.fn().mockResolvedValue({ sub: user.id, purpose: 'admin_mfa_challenge' }) } as unknown as JwtService;
    const service = new AuthService(jwt, prisma, {} as GoogleIdentityService);

    await expect(service.verifyMfaChallenge('challenge-token', totp(secret))).rejects.toThrow('Code MFA invalide');
  });
  it('returns the latest MFA security events only to a superadministrator', async () => {
    const events = [{ id: 'audit-1', action: 'MFA_ENABLED', createdAt: new Date() }];
    const findMany = jest.fn().mockResolvedValue(events);
    const prisma = { adminSecurityAudit: { findMany } } as unknown as PrismaService;
    const service = new AuthService({} as JwtService, prisma, {} as GoogleIdentityService);

    const result = await service.getMfaSecurityAudits({
      id: 'root-1', phone: null, role: Role.ADMIN, isSuperAdmin: true,
    });

    expect(result).toEqual({ items: events, limit: 50 });
    expect(findMany).toHaveBeenCalledWith({
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true, action: true, ipAddress: true, userAgent: true, createdAt: true,
        user: { select: { id: true, name: true, username: true, email: true } },
      },
    });
  });

  it('denies MFA security audit access to non-superadministrators', async () => {
    const findMany = jest.fn();
    const prisma = { adminSecurityAudit: { findMany } } as unknown as PrismaService;
    const service = new AuthService({} as JwtService, prisma, {} as GoogleIdentityService);

    await expect(service.getMfaSecurityAudits({
      id: 'admin-2', phone: null, role: Role.ADMIN, isSuperAdmin: false,
    })).rejects.toThrow('Accès réservé au superadministrateur.');
    expect(findMany).not.toHaveBeenCalled();
  });

  it('skips mandatory MFA setup in non-production when ADMIN_MFA_REQUIRED is false and MFA is not enrolled', async () => {
    process.env.NODE_ENV = 'development';
    process.env.ADMIN_MFA_REQUIRED = 'false';
    const user = { id: 'admin-1', phone: null, username: 'admin', name: 'Admin', role: Role.ADMIN, status: UserStatus.ACTIVE };
    const prisma = {
      user: { findUniqueOrThrow: jest.fn().mockResolvedValue({ isSuperAdmin: true, accessRole: { permissions: [] }, permissionOverrides: [] }) },
      adminMfa: { findUnique: jest.fn().mockResolvedValue(null) },
      adminSession: { create: jest.fn().mockResolvedValue({ id: 'session-1' }) },
    } as unknown as PrismaService;
    const jwt = { sign: jest.fn().mockReturnValue('access-token') } as unknown as JwtService;
    const service = new AuthService(jwt, prisma, {} as GoogleIdentityService);

    const result = await (service as any).startAdminAuthentication(user);

    expect(result.access_token).toBe('access-token');
    expect(result.mfaSetupRequired).toBeUndefined();
  });

  it('keeps mandatory MFA enforced in production even when ADMIN_MFA_REQUIRED is false', async () => {
    process.env.NODE_ENV = 'production';
    process.env.ADMIN_MFA_REQUIRED = 'false';
    const user = { id: 'admin-1', phone: null, username: 'admin', name: 'Admin', role: Role.ADMIN, status: UserStatus.ACTIVE };
    const prisma = {
      user: { findUniqueOrThrow: jest.fn().mockResolvedValue({ isSuperAdmin: true, accessRole: { permissions: [] }, permissionOverrides: [] }) },
      adminMfa: { findUnique: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;
    const jwt = { sign: jest.fn().mockReturnValue('short-lived-setup-token') } as unknown as JwtService;
    const service = new AuthService(jwt, prisma, {} as GoogleIdentityService);

    const result = await (service as any).startAdminAuthentication(user);

    expect(result).toEqual({ mfaSetupRequired: true, setupToken: 'short-lived-setup-token' });
  });

  it('allows an authenticated admin to enroll MFA voluntarily and marks current session verified', async () => {
    process.env.MFA_ENCRYPTION_KEY = Buffer.alloc(32, 5).toString('base64');
    const user = { id: 'admin-4', phone: '+22360000099', username: 'admin4', email: null, name: 'Admin 4', role: Role.ADMIN, status: UserStatus.ACTIVE };
    let storedPending = '';
    const adminSessionUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const adminSecurityAuditCreate = jest.fn().mockResolvedValue({});
    const tx = {
      adminMfa: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      adminMfaRecoveryCode: { deleteMany: jest.fn().mockResolvedValue({ count: 0 }), createMany: jest.fn().mockResolvedValue({ count: 10 }) },
      adminSession: { updateMany: adminSessionUpdateMany },
      adminSecurityAudit: { create: adminSecurityAuditCreate },
    };
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue(user) },
      adminMfa: {
        findUnique: jest.fn().mockImplementation(async () => storedPending
          ? { id: 'mfa-4', userId: user.id, enabledAt: null, pendingSecretEncrypted: storedPending, pendingExpiresAt: new Date(Date.now() + 60_000) }
          : null),
        upsert: jest.fn().mockImplementation(async ({ create }) => {
          storedPending = create.pendingSecretEncrypted;
          return {};
        }),
      },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    } as unknown as PrismaService;
    const service = new AuthService({} as JwtService, prisma, {} as GoogleIdentityService);

    const setup = await service.setupAuthenticatedMfa({ id: user.id, phone: user.phone, role: Role.ADMIN, sessionId: 'session-4' });
    expect(setup.secret).toHaveLength(32);

    const enabled = await service.enableAuthenticatedMfa(
      { id: user.id, phone: user.phone, role: Role.ADMIN, sessionId: 'session-4' },
      totp(setup.secret),
      { ipAddress: '127.0.0.1', userAgent: 'Jest' },
    );

    expect(enabled.enabled).toBe(true);
    expect(enabled.recoveryCodes).toHaveLength(10);
    expect(adminSessionUpdateMany).toHaveBeenCalledWith({
      where: { id: 'session-4', userId: user.id, revokedAt: null },
      data: { mfaVerifiedAt: expect.any(Date) },
    });
    expect(adminSecurityAuditCreate).toHaveBeenCalledWith({
      data: { userId: user.id, action: 'MFA_ENABLED', ipAddress: '127.0.0.1', userAgent: 'Jest' },
    });
  });

  it('rejects voluntary admin MFA enrollment for non-admin users', async () => {
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'client-1', role: Role.CLIENT, status: UserStatus.ACTIVE }) },
    } as unknown as PrismaService;
    const service = new AuthService({} as JwtService, prisma, {} as GoogleIdentityService);

    await expect(service.setupAuthenticatedMfa({ id: 'client-1', phone: null, role: Role.CLIENT }))
      .rejects.toThrow('administrateur actif');
  });

});
