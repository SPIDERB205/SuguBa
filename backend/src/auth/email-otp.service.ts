import { Injectable, Logger, HttpException, HttpStatus, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { ResendEmailOtpProvider } from './resend-email-otp.provider';

@Injectable()
export class EmailOtpService {
  private readonly logger = new Logger(EmailOtpService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailProvider: ResendEmailOtpProvider,
  ) {}

  private hashCode(userId: string, code: string): string {
    const secret = process.env.OTP_HASH_SECRET;
    if (!secret || secret.length < 32) {
      throw new BadRequestException('La vérification e-mail n’est pas encore configurée.');
    }
    return createHmac('sha256', secret).update(userId + ':' + code).digest('hex');
  }

  async request(userId: string): Promise<{ message: string; expiresInSeconds: number }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, emailVerifiedAt: true, status: true },
    });
    if (!user || !user.email) {
      throw new BadRequestException('Ajoutez une adresse e-mail à votre compte avant de la vérifier.');
    }
    if (user.emailVerifiedAt) {
      return { message: 'Votre adresse e-mail est déjà vérifiée.', expiresInSeconds: 0 };
    }
    if (user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Ce compte ne peut pas effectuer cette opération.');
    }

    const now = new Date();
    const recent = await this.prisma.emailVerificationOtp.findFirst({
      where: { userId, createdAt: { gt: new Date(now.getTime() - 60_000) } },
      select: { id: true },
    });
    if (recent) {
      throw new HttpException('Veuillez attendre avant de demander un nouveau code.', HttpStatus.TOO_MANY_REQUESTS);
    }

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const tokenHash = this.hashCode(userId, code);
    await this.prisma.emailVerificationOtp.updateMany({
      where: { userId, consumedAt: null },
      data: { consumedAt: now },
    });
    const otp = await this.prisma.emailVerificationOtp.create({
      data: { userId, tokenHash, expiresAt: new Date(now.getTime() + 5 * 60_000) },
      select: { id: true },
    });

    try {
      await this.emailProvider.sendVerificationCode(user.email, code);
    } catch (error) {
      await this.prisma.emailVerificationOtp.deleteMany({ where: { id: otp.id } });
      this.logger.warn('Échec de livraison du code OTP e-mail pour le compte ' + userId + '.');
      throw error;
    }

    return { message: 'Un code de vérification a été envoyé à votre adresse e-mail.', expiresInSeconds: 300 };
  }

  async verify(userId: string, code: string): Promise<{ verified: true; message: string }> {
    const now = new Date();
    const otp = await this.prisma.emailVerificationOtp.findFirst({
      where: { userId, consumedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: 'desc' },
    });
    if (!otp || otp.attempts >= 5) {
      throw new UnauthorizedException('Code invalide ou expiré.');
    }

    const expected = Buffer.from(otp.tokenHash, 'hex');
    const actual = Buffer.from(this.hashCode(userId, code), 'hex');
    const valid = expected.length === actual.length && timingSafeEqual(expected, actual);
    if (!valid) {
      const attempt = await this.prisma.emailVerificationOtp.updateMany({
        where: { id: otp.id, consumedAt: null, expiresAt: { gt: now }, attempts: { lt: 5 } },
        data: { attempts: { increment: 1 } },
      });
      if (!attempt.count) throw new UnauthorizedException('Code invalide ou expiré.');
      throw new UnauthorizedException('Code invalide ou expiré.');
    }

    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.emailVerificationOtp.updateMany({
        where: { id: otp.id, consumedAt: null, expiresAt: { gt: now }, attempts: { lt: 5 } },
        data: { consumedAt: now },
      });
      if (claimed.count !== 1) throw new UnauthorizedException('Code invalide ou expiré.');
      await tx.user.update({
        where: { id: userId },
        data: { emailVerifiedAt: now },
      });
      await tx.emailVerificationOtp.updateMany({
        where: { userId, id: { not: otp.id }, consumedAt: null },
        data: { consumedAt: now },
      });
    });

    return { verified: true, message: 'Votre adresse e-mail a été vérifiée.' };
  }
}
