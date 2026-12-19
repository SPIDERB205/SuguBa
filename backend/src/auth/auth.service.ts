import { ConflictException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma, Role, SubscriptionStatus, User, UserStatus } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { getEffectiveShopPermissions, resolvePermissions } from '../lib/permissions';
import { LoginInput } from '../common/validation/schemas';
import { ClientRegistrationInput, MerchantRegistrationInput } from '../common/validation/schemas';
import { GoogleIdentityService } from './google-identity.service';
import { RequestUser } from '../common/types/request-user.type';

@Injectable()
export class AuthService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
    private readonly googleIdentity: GoogleIdentityService,
  ) {}

  async login(loginInput: LoginInput) {
    const user = loginInput.identifier
      ? await this.findByIdentifier(loginInput.identifier)
      : await this.prisma.user.findFirst({
          where: {
            AND: [
              ...(loginInput.id ? [{ id: loginInput.id }] : []),
              ...(loginInput.username ? [{ username: loginInput.username }] : []),
              ...(loginInput.phone ? [{ phone: loginInput.phone }] : []),
              ...(loginInput.email ? [{ email: { equals: loginInput.email, mode: 'insensitive' as const } }] : []),
            ],
          },
        });

    if (!user || !user.passwordHash) {
      throw new UnauthorizedException('Identifiants invalides.');
    }

    const passwordMatches = await bcrypt.compare(loginInput.password, user.passwordHash);
    if (!passwordMatches) {
      throw new UnauthorizedException('Identifiants invalides.');
    }

    if (user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Ce compte n’est pas actif.');
    }

    return this.issueSession(user);
  }

  async loginMerchantDossier(loginInput: LoginInput) {
    const user = loginInput.identifier
      ? await this.findByIdentifier(loginInput.identifier)
      : await this.prisma.user.findFirst({
          where: {
            AND: [
              ...(loginInput.id ? [{ id: loginInput.id }] : []),
              ...(loginInput.username ? [{ username: loginInput.username }] : []),
              ...(loginInput.phone ? [{ phone: loginInput.phone }] : []),
              ...(loginInput.email ? [{ email: { equals: loginInput.email, mode: 'insensitive' as const } }] : []),
            ],
          },
        });

    if (!user || user.role !== Role.MERCHANT || !user.passwordHash ||
        !(await bcrypt.compare(loginInput.password, user.passwordHash))) {
      throw new UnauthorizedException('Identifiants marchand invalides.');
    }

    const shop = await this.prisma.shop.findFirst({
      where: { userId: user.id },
      select: {
        id: true,
        name: true,
        isVerified: true,
        isPublished: true,
        externalNotificationsConsent: true,
      },
    });
    if (!shop) throw new UnauthorizedException('Aucun dossier marchand associé à ce compte.');

    const access_token = user.status === UserStatus.PENDING
      ? this.jwtService.sign(
          { sub: user.id, onboarding: true, shopId: shop.id },
          { expiresIn: '7d' },
        )
      : user.status === UserStatus.ACTIVE
        ? (await this.issueSession(user)).access_token
        : null;

    if (!access_token) {
      throw new UnauthorizedException('Ce compte marchand ne peut pas accéder au dossier. Contactez le support SuguBa.');
    }

    return {
      access_token,
      shopId: shop.id,
      shopName: shop.name,
      accountStatus: user.status,
      isVerified: shop.isVerified,
      isPublished: shop.isPublished,
      externalNotificationsConsent: shop.externalNotificationsConsent,
    };
  }

  private async findByIdentifier(identifier: string) {
    const users = await this.prisma.user.findMany({
      where: {
        OR: [
          { username: identifier },
          { email: { equals: identifier, mode: 'insensitive' } },
        ],
      },
      take: 2,
    });
    if (users.length !== 1) {
      throw new UnauthorizedException('Identifiants invalides.');
    }
    return users[0];
  }

  async registerClient(input: ClientRegistrationInput) {
    const passwordHash = await bcrypt.hash(input.password, 12);
    try {
      const user = await this.prisma.user.create({
        data: { name: input.name, username: input.username, passwordHash, role: Role.CLIENT, status: UserStatus.ACTIVE },
      });
      return this.issueSession(user);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Ce nom d’utilisateur est déjà utilisé.');
      }
      throw error;
    }
  }


  async registerMerchant(input: MerchantRegistrationInput) {
    const passwordHash = await bcrypt.hash(input.password, 12);
    const slugBase = input.shopName.toLowerCase().trim()
      .normalize('NFD').replace(/[\\u0300-\\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 65) || 'boutique';
    const slug = `${slugBase}-${randomUUID().slice(0, 8)}`;

    try {
      const application = await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            name: input.name,
            username: input.username,
            phone: input.phone,
            passwordHash,
            role: Role.MERCHANT,
            status: UserStatus.PENDING,
          },
          select: { id: true, name: true, username: true, phone: true, role: true, status: true },
        });
        const shop = await tx.shop.create({
          data: {
            userId: user.id,
            name: input.shopName,
            slug,
            description: input.description || null,
            sellerType: input.sellerType,
            region: input.region,
            commune: input.commune || null,
            neighborhood: input.neighborhood,
            addressLandmark: input.addressLandmark || null,
            shopPhone: input.shopPhone,
            whatsappPhone: input.whatsappPhone || null,
            externalNotificationsConsent: input.externalNotificationsConsent ?? false,
            externalNotificationsConsentAt: input.externalNotificationsConsent ? new Date() : null,
            email: input.email || null,
            merchantCode: input.merchantCode || null,
            merchantCodeProvider: input.merchantCodeProvider || null,
            isVerified: false,
            isPublished: false,
          },
          select: { id: true, name: true, slug: true, region: true, neighborhood: true, isVerified: true, isPublished: true },
        });
        return { user, shop };
      });
      const onboardingToken = this.jwtService.sign(
        { sub: application.user.id, onboarding: true, shopId: application.shop.id },
        { expiresIn: '7d' },
      );
      return {
        ...application,
        onboardingToken,
        message: 'Votre demande d’inscription marchand a été reçue. Vous pouvez maintenant transmettre vos justificatifs.',
      };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const target = Array.isArray(error.meta?.target) ? error.meta.target.join(',') : String(error.meta?.target ?? '');
        if (target.includes('phone')) throw new ConflictException('Ce numéro de téléphone est déjà utilisé.');
        if (target.includes('username')) throw new ConflictException('Ce nom d’utilisateur est déjà utilisé.');
        throw new ConflictException('Certaines informations sont déjà utilisées.');
      }
      throw error;
    }
  }

  async googleLogin(idToken: string) {
    const identity = await this.googleIdentity.verify(idToken);
    const user = await this.prisma.user.upsert({
      where: { googleSubject: identity.subject },
      create: { googleSubject: identity.subject, name: identity.name, role: Role.CLIENT, status: UserStatus.ACTIVE },
      update: {},
    });
    if (user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Ce compte n’est pas actif.');
    }
    return this.issueSession(user);
  }

  private async issueSession(user: Pick<User, 'id' | 'phone' | 'username' | 'name' | 'role' | 'status'>) {
    const access = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: {
        isSuperAdmin: true,
        accessRole: { select: { permissions: { select: { permissionCode: true } } } },
        permissionOverrides: { select: { permissionCode: true, allowed: true } },
      },
    });
    const permissions = resolvePermissions(
      access.accessRole.permissions.map((permission) => permission.permissionCode),
      access.permissionOverrides,
      access.isSuperAdmin,
    );
    const sessionId = user.role === Role.ADMIN
      ? (await this.prisma.adminSession.create({ data: { userId: user.id, expiresAt: this.adminSessionExpiry() }, select: { id: true } })).id
      : undefined;
    const payload = {
      sub: user.id,
      ...(sessionId ? { sid: sessionId, jti: randomUUID() } : {}),
      phone: user.phone,
      username: user.username ?? user.name,
      role: user.role,
      status: user.status,
      isSuperAdmin: access.isSuperAdmin,
      permissions,
    };

    return {
      access_token: this.jwtService.sign(payload),
      user: {
        id: user.id,
        phone: user.phone,
        username: user.username ?? user.name,
        name: user.name,
        role: user.role,
        status: user.status,
        permissions,
      },
    };
  }

  private adminSessionExpiry() {
    const configured = process.env.JWT_EXPIRES_IN ?? '15m';
    const match = /^(\d+)(s|m|h|d)$/.exec(configured);
    const duration = match ? Number(match[1]) * ({ s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[match[2] as 's'|'m'|'h'|'d']) : 15 * 60_000;
    return new Date(Date.now() + duration);
  }

  async getMe(requestUser: RequestUser) {
    const userId = requestUser.id;
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        phone: true,
        email: true,
        username: true,
        name: true,
        photoUrl: true,
        role: true,
        status: true,
        isSuperAdmin: true,
      },
    });
    if (!user) {
      throw new NotFoundException('Utilisateur introuvable.');
    }

    const shops = await this.prisma.shop.findMany({
      where: {
        OR: [
          { userId },
          { members: { some: { userId, isActive: true } } },
        ],
      },
      select: {
        id: true,
        userId: true,
        name: true,
        slug: true,
        neighborhood: true,
        isPublished: true,
        isVerified: true,
        createdAt: true,
        subscription: {
          select: {
            plan: true,
            status: true,
            endsAt: true,
            maxProducts: true,
            maxAgents: true,
          },
        },
        members: {
          where: { userId, isActive: true },
          select: { role: true, customPermissions: true },
          take: 1,
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    const globalPermissions = requestUser.permissions ?? [];
    const accessibleShops = shops
      .map((shop) => {
        const isOwner = shop.userId === userId;
        const member = shop.members[0];
        if (!isOwner && !member) return null;

        const permissions = isOwner
          ? globalPermissions
          : getEffectiveShopPermissions(member.role, member.customPermissions);
        const subscriptionIsActive = Boolean(
          shop.subscription &&
          (shop.subscription.status === SubscriptionStatus.TRIAL ||
            shop.subscription.status === SubscriptionStatus.ACTIVE) &&
          (!shop.subscription.endsAt || shop.subscription.endsAt > new Date()),
        );

        return {
          shopId: shop.id,
          shopName: shop.name,
          shopSlug: shop.slug,
          neighborhood: shop.neighborhood,
          isPublished: shop.isPublished,
          isVerified: shop.isVerified,
          accessRole: isOwner ? 'OWNER' as const : member.role,
          isOwner,
          subscription: shop.subscription
            ? {
                plan: shop.subscription.plan,
                status: shop.subscription.status,
                endsAt: shop.subscription.endsAt,
                isActive: subscriptionIsActive,
                maxProducts: shop.subscription.maxProducts,
                maxAgents: shop.subscription.maxAgents,
              }
            : null,
          permissions,
        };
      })
      .filter((shop): shop is NonNullable<typeof shop> => Boolean(shop))
      .sort((a, b) => Number(b.isOwner) - Number(a.isOwner));

    return {
      user: {
        ...user,
        permissions: globalPermissions,
      },
      permissions: globalPermissions,
      activeShopId: accessibleShops[0]?.shopId ?? null,
      accessibleShops,
    };
  }
}

