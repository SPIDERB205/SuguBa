import { createHmac } from 'crypto';
import { ServiceUnavailableException } from '@nestjs/common';
import { EmailOtpService } from '../src/auth/email-otp.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { ResendEmailOtpProvider } from '../src/auth/resend-email-otp.provider';
import { emailOtpVerifySchema } from '../src/common/validation/schemas';

describe('EmailOtpService', () => {
  const originalSecret = process.env.OTP_HASH_SECRET;
  afterEach(() => {
    if (originalSecret === undefined) delete process.env.OTP_HASH_SECRET;
    else process.env.OTP_HASH_SECRET = originalSecret;
    jest.restoreAllMocks();
  });

  it('sends a six-digit code, stores only its HMAC and applies a five-minute expiry', async () => {
    process.env.OTP_HASH_SECRET = 'test-secret-with-at-least-32-characters';
    const createdAt = new Date();
    const create = jest.fn().mockImplementation(async ({ data }) => {
      expect(data.tokenHash).toMatch(/^[a-f0-9]{64}$/);
      expect(data.tokenHash).not.toMatch(/^\d{6}$/);
      expect(data.expiresAt.getTime() - createdAt.getTime()).toBeGreaterThanOrEqual(299_000);
      return { id: 'otp-1' };
    });
    const prisma = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'user-1', email: 'client@example.com', emailVerifiedAt: null, status: 'ACTIVE' }) },
      emailVerificationOtp: { findFirst: jest.fn().mockResolvedValue(null), updateMany: jest.fn().mockResolvedValue({ count: 1 }), create, deleteMany: jest.fn() },
    } as unknown as PrismaService;
    const send = jest.fn().mockResolvedValue(undefined);
    const service = new EmailOtpService(prisma, { sendVerificationCode: send } as unknown as ResendEmailOtpProvider);

    const result = await service.request('user-1');

    expect(send).toHaveBeenCalledWith('client@example.com', expect.stringMatching(/^\d{6}$/));
    expect(result.expiresInSeconds).toBe(300);
  });

  it('rejects requests when the account has no email address', async () => {
    const prisma = { user: { findUnique: jest.fn().mockResolvedValue({ id: 'user-1', email: null, emailVerifiedAt: null, status: 'ACTIVE' }) } } as unknown as PrismaService;
    const service = new EmailOtpService(prisma, {} as ResendEmailOtpProvider);
    await expect(service.request('user-1')).rejects.toThrow('Ajoutez une adresse e-mail');
  });

  it('verifies once and records the email verification timestamp', async () => {
    process.env.OTP_HASH_SECRET = 'test-secret-with-at-least-32-characters';
    const code = '123456';
    const tokenHash = createHmac('sha256', process.env.OTP_HASH_SECRET).update('user-1:' + code).digest('hex');
    const otp = { id: 'otp-1', userId: 'user-1', tokenHash, expiresAt: new Date(Date.now() + 60_000), attempts: 0, consumedAt: null, createdAt: new Date() };
    const otpUpdateMany = jest.fn().mockResolvedValue({ count: 1 });
    const userUpdate = jest.fn().mockResolvedValue({});
    const prisma = {
      emailVerificationOtp: { findFirst: jest.fn().mockResolvedValue(otp) },
      $transaction: jest.fn(async (callback) => callback({
        emailVerificationOtp: { updateMany: otpUpdateMany },
        user: { update: userUpdate },
      })),
    } as unknown as PrismaService;
    const service = new EmailOtpService(prisma, {} as ResendEmailOtpProvider);

    const result = await service.verify('user-1', code);

    expect(result.verified).toBe(true);
    expect(userUpdate).toHaveBeenCalledWith({ where: { id: 'user-1' }, data: { emailVerifiedAt: expect.any(Date) } });
    expect(otpUpdateMany).toHaveBeenCalledTimes(2);
  });

  it('rejects an incorrect code and increments attempts atomically', async () => {
    process.env.OTP_HASH_SECRET = 'test-secret-with-at-least-32-characters';
    const prisma = {
      emailVerificationOtp: {
        findFirst: jest.fn().mockResolvedValue({ id: 'otp-1', tokenHash: 'a'.repeat(64), expiresAt: new Date(Date.now() + 60_000), attempts: 0 }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    } as unknown as PrismaService;
    const service = new EmailOtpService(prisma, {} as ResendEmailOtpProvider);
    await expect(service.verify('user-1', '000000')).rejects.toThrow('Code invalide ou expiré.');
    expect(prisma.emailVerificationOtp.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'otp-1', attempts: { lt: 5 } }),
      data: { attempts: { increment: 1 } },
    }));
  });

  it('validates six-digit email OTP codes cleanly', () => {
    expect(emailOtpVerifySchema.safeParse({ code: ' 123456 ' }).success).toBe(true);
    expect(emailOtpVerifySchema.safeParse({ code: '12345' }).success).toBe(false);
    expect(emailOtpVerifySchema.safeParse({ code: '\\d{6}' }).success).toBe(false);
  });

  it('logs Resend HTTP failure details and throws ServiceUnavailableException', async () => {
    const originalApiKey = process.env.RESEND_API_KEY;
    const originalFrom = process.env.RESEND_FROM_EMAIL;
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.RESEND_FROM_EMAIL = 'SuguBa <onboarding@resend.dev>';
    try {
      const provider = new ResendEmailOtpProvider();
      const warnSpy = jest.spyOn((provider as any).logger, 'warn').mockImplementation(() => undefined);
      jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: false,
        status: 403,
        text: jest.fn().mockResolvedValue('{"message":"You can only send testing emails to your own email address"}'),
      } as unknown as Response);

      await expect(provider.sendVerificationCode('other@example.com', '123456'))
        .rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('HTTP 403'));
    } finally {
      if (originalApiKey === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = originalApiKey;
      if (originalFrom === undefined) delete process.env.RESEND_FROM_EMAIL;
      else process.env.RESEND_FROM_EMAIL = originalFrom;
    }
  });
});
