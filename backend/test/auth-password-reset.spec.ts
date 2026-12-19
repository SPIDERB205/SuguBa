import { createHash } from 'crypto';
import { UserStatus } from '@prisma/client';
import { AuthService } from '../src/auth/auth.service';
import { GoogleIdentityService } from '../src/auth/google-identity.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { JwtService } from '@nestjs/jwt';

describe('AuthService password reset', () => {
  const originalEnv = {
    apiKey: process.env.RESEND_API_KEY,
    from: process.env.RESEND_FROM_EMAIL,
    url: process.env.PASSWORD_RESET_URL,
  };

  afterEach(() => {
    if (originalEnv.apiKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = originalEnv.apiKey;
    if (originalEnv.from === undefined) delete process.env.RESEND_FROM_EMAIL;
    else process.env.RESEND_FROM_EMAIL = originalEnv.from;
    if (originalEnv.url === undefined) delete process.env.PASSWORD_RESET_URL;
    else process.env.PASSWORD_RESET_URL = originalEnv.url;
    jest.restoreAllMocks();
  });

  it('returns the same public response when the email is unknown', async () => {
    const prisma = {
      user: { findFirst: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;
    const service = new AuthService({} as JwtService, prisma, {} as GoogleIdentityService);

    const result = await service.requestPasswordReset('absent@example.com');

    expect(result.message).toBe('Si un compte correspond à cette adresse, un lien de réinitialisation sera envoyé.');
    expect(prisma.user.findFirst).toHaveBeenCalled();
  });

  it('stores only a hash of the reset token and sends a short-lived link', async () => {
    process.env.RESEND_API_KEY = 'test-api-key';
    process.env.RESEND_FROM_EMAIL = 'SuguBa <no-reply@example.com>';
    process.env.PASSWORD_RESET_URL = 'https://admin.example.com/';
    const user = { id: 'user-1', email: 'user@example.com', status: UserStatus.ACTIVE };
    const tokenCreate = jest.fn().mockResolvedValue({});
    const tokenUpdateMany = jest.fn().mockResolvedValue({ count: 0 });
    const tx = { passwordResetToken: { create: tokenCreate, updateMany: tokenUpdateMany } };
    const prisma = {
      user: { findFirst: jest.fn().mockResolvedValue(user) },
      passwordResetToken: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    } as unknown as PrismaService;
    const fetch = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true } as Response);
    const service = new AuthService({} as JwtService, prisma, {} as GoogleIdentityService);

    await service.requestPasswordReset(' USER@example.com ');

    const storedHash = tokenCreate.mock.calls[0][0].data.tokenHash as string;
    expect(storedHash).toMatch(/^[a-f0-9]{64}$/);
    expect(tokenCreate.mock.calls[0][0].data.expiresAt.getTime()).toBeGreaterThan(Date.now());
    const emailPayload = JSON.parse(String(fetch.mock.calls[0][1]?.body));
    const link = emailPayload.html.match(/href="([^"]+)"/)?.[1] as string;
    const rawToken = new URL(link).searchParams.get('resetToken');
    expect(rawToken).toBeTruthy();
    expect(rawToken).toBeTruthy();
    expect(createHash('sha256').update(rawToken as string).digest('hex')).toBe(storedHash);
  });

  it('changes the password and revokes active administrator sessions after a valid reset', async () => {
    const userUpdate = jest.fn().mockResolvedValue({});
    const sessionUpdateMany = jest.fn().mockResolvedValue({ count: 2 });
    const tx = {
      passwordResetToken: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      user: { update: userUpdate },
      adminSession: { updateMany: sessionUpdateMany },
    };
    const prisma = {
      passwordResetToken: { findFirst: jest.fn().mockResolvedValue({ id: 'token-1', userId: 'user-1' }) },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    } as unknown as PrismaService;
    const service = new AuthService({} as JwtService, prisma, {} as GoogleIdentityService);

    const result = await service.resetPassword('a'.repeat(64), 'NewStrongPassword123');

    expect(result.message).toContain('mot de passe a été modifié');
    expect(userUpdate).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { passwordHash: expect.any(String) },
    });
    expect(sessionUpdateMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(tx.passwordResetToken.updateMany).toHaveBeenCalledTimes(2);
  });

  it('rejects an invalid, expired, or already-used token', async () => {
    const prisma = {
      passwordResetToken: { findFirst: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;
    const service = new AuthService({} as JwtService, prisma, {} as GoogleIdentityService);

    await expect(service.resetPassword('b'.repeat(64), 'NewStrongPassword123'))
      .rejects.toThrow('invalide ou a expiré');
  });

  it('does not complete a reset if another request already consumed the token', async () => {
    const userUpdate = jest.fn();
    const tx = {
      passwordResetToken: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
      user: { update: userUpdate },
      adminSession: { updateMany: jest.fn() },
    };
    const prisma = {
      passwordResetToken: { findFirst: jest.fn().mockResolvedValue({ id: 'token-1', userId: 'user-1' }) },
      $transaction: jest.fn((callback: (client: typeof tx) => unknown) => callback(tx)),
    } as unknown as PrismaService;
    const service = new AuthService({} as JwtService, prisma, {} as GoogleIdentityService);

    await expect(service.resetPassword('c'.repeat(64), 'NewStrongPassword123'))
      .rejects.toThrow('invalide ou a expiré');
    expect(userUpdate).not.toHaveBeenCalled();
  });
});
