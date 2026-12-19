import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { UserStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { getJwtSecret } from './jwt.config';
import { isAdminMfaMandatory, resolvePermissions } from '../lib/permissions';
import { Request } from 'express';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(configService: ConfigService, private readonly prisma: PrismaService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: getJwtSecret(configService),
      passReqToCallback: true,
    });
  }

  async validate(request: Request, payload: { sub: string; sid?: string; onboarding?: boolean; shopId?: string }) {
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true, phone: true, role: true, status: true, isSuperAdmin: true,
        accessRole: { select: { permissions: { select: { permissionCode: true } } } },
        permissionOverrides: { select: { permissionCode: true, allowed: true } },
        adminMfa: { select: { enabledAt: true } },
      },
    });

    if (!user) throw new UnauthorizedException('Compte introuvable ou inactif.');

    if (payload.onboarding === true) {
      const path = request.originalUrl.split('?')[0];
      const isDocumentRoute = /^\/api\/v1\/shops\/[^/]+\/documents(?:\/[^/]+\/file)?$/.test(path)
        || /^\/shops\/[^/]+\/documents(?:\/[^/]+\/file)?$/.test(path);
      const isShopConsentRoute = /^\/api\/v1\/shops\/[^/]+\/notification-preferences$/.test(path)
        || /^\/shops\/[^/]+\/notification-preferences$/.test(path);
      const isNotificationPreferenceRoute = isShopConsentRoute;
      const isNotificationRoute = /^\/api\/v1\/notifications(?:\/[^/]+\/read|\/read-all)?$/.test(path)
        || /^\/notifications(?:\/[^/]+\/read|\/read-all)?$/.test(path);
      const allowedDocumentRequest = isDocumentRoute && ['GET', 'POST'].includes(request.method);
      const allowedNotificationPreferenceRequest = isNotificationPreferenceRoute && request.method === 'PATCH';
      const allowedNotificationRequest = (isNotificationRoute && ['GET', 'PATCH'].includes(request.method))
        || allowedNotificationPreferenceRequest;
      if (user.role !== 'MERCHANT' || user.status !== UserStatus.PENDING || !payload.shopId || (!allowedDocumentRequest && !allowedNotificationRequest)) {
        throw new UnauthorizedException('Jeton d’onboarding limité au suivi du dossier marchand.');
      }
      const shop = await this.prisma.shop.findFirst({ where: { id: payload.shopId, userId: user.id }, select: { id: true } });
      if (!shop) throw new UnauthorizedException('Dossier marchand invalide.');
      if (isDocumentRoute && !path.includes(`/shops/${shop.id}/documents`)) throw new UnauthorizedException('Dossier marchand invalide.');
      if (
        isNotificationPreferenceRoute &&
        path !== `/shops/${shop.id}/notification-preferences` &&
        path !== `/api/v1/shops/${shop.id}/notification-preferences`
      ) {
        throw new UnauthorizedException('Dossier marchand invalide.');
      }
      return { id: user.id, phone: user.phone, role: user.role, status: user.status, isSuperAdmin: false, permissions: [], onboarding: true, onboardingShopId: shop.id };
    }

    if (user.status !== UserStatus.ACTIVE) throw new UnauthorizedException('Compte introuvable ou inactif.');

    const permissions = resolvePermissions(
      user.accessRole.permissions.map((permission) => permission.permissionCode),
      user.permissionOverrides,
      user.isSuperAdmin,
    );
    const requiresMfa = user.role === 'ADMIN' && (
      Boolean(user.adminMfa?.enabledAt) || isAdminMfaMandatory(user.isSuperAdmin, permissions)
    );

    let sessionId: string | undefined;
    if (user.role === 'ADMIN') {
      if (!payload.sid) throw new UnauthorizedException('Session administrateur invalide. Veuillez vous reconnecter.');
      const session = await this.prisma.adminSession.findFirst({
        where: { id: payload.sid, userId: user.id, revokedAt: null, expiresAt: { gt: new Date() } },
        select: { id: true, mfaVerifiedAt: true },
      });
      if (!session) throw new UnauthorizedException('Session administrateur révoquée ou expirée.');
      if (requiresMfa && (!user.adminMfa?.enabledAt || !session.mfaVerifiedAt)) {
        throw new UnauthorizedException('Une vérification MFA est obligatoire. Déconnectez-vous puis reconnectez-vous.');
      }
      sessionId = session.id;
    }

    return {
      id: user.id,
      ...(sessionId ? { sessionId } : {}),
      phone: user.phone,
      role: user.role,
      status: user.status,
      isSuperAdmin: user.isSuperAdmin,
      permissions,
    };
  }
}
