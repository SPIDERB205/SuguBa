import { BadRequestException, ConflictException, ForbiddenException, Injectable, InternalServerErrorException, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma, Role, SubscriptionStatus, User, UserStatus } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { getEffectiveShopPermissions, isAdminMfaMandatory, resolvePermissions } from '../lib/permissions';
import { LoginInput } from '../common/validation/schemas';
import { ClientRegistrationInput, MerchantRegistrationInput } from '../common/validation/schemas';
import { GoogleIdentityService } from './google-identity.service';
import { RequestUser } from '../common/types/request-user.type';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
    private readonly googleIdentity: GoogleIdentityService,
  ) {}

  async login(loginInput: LoginInput, sessionMetadata?: { ipAddress?: string; userAgent?: string | null }) {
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

    return this.startAdminAuthentication(user, sessionMetadata);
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
        externalNotificationsConsentAt: true,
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
      externalNotificationsConsentAt: shop.externalNotificationsConsentAt?.toISOString() ?? null,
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
        data: { name: input.name, username: input.username, email: input.email?.trim().toLowerCase() || null, passwordHash, role: Role.CLIENT, status: UserStatus.ACTIVE },
      });
      return this.issueSession(user);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const target = Array.isArray(error.meta?.target) ? error.meta.target.join(',') : String(error.meta?.target ?? '');
        if (target.includes('email')) throw new ConflictException('Cette adresse e-mail est déjà utilisée.');
        throw new ConflictException('Ce nom d’utilisateur est déjà utilisé.');
      }
      throw error;
    }
  }


  async registerMerchant(input: MerchantRegistrationInput) {
    const passwordHash = await bcrypt.hash(input.password, 12);
    const slugBase = input.shopName.toLowerCase().trim()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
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

  async googleLogin(idToken: string, sessionMetadata?: { ipAddress?: string; userAgent?: string | null }) {
    const identity = await this.googleIdentity.verify(idToken);
    const user = await this.prisma.user.upsert({
      where: { googleSubject: identity.subject },
      create: { googleSubject: identity.subject, name: identity.name, role: Role.CLIENT, status: UserStatus.ACTIVE },
      update: {},
    });
    if (user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Ce compte n’est pas actif.');
    }
    return this.startAdminAuthentication(user, sessionMetadata);
  }

  private async startAdminAuthentication(
    user: Pick<User, 'id' | 'phone' | 'username' | 'name' | 'role' | 'status'>,
    sessionMetadata?: { ipAddress?: string; userAgent?: string | null },
  ) {
    if (user.role !== Role.ADMIN) return this.issueSession(user, sessionMetadata);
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
    const mfa = await this.prisma.adminMfa.findUnique({ where: { userId: user.id }, select: { enabledAt: true } });
    const requiresMfa = Boolean(mfa?.enabledAt) || isAdminMfaMandatory(access.isSuperAdmin, permissions);
    if (!requiresMfa) return this.issueSession(user, sessionMetadata);
    if (!mfa?.enabledAt) {
      return {
        mfaSetupRequired: true,
        setupToken: this.jwtService.sign({ sub: user.id, purpose: 'admin_mfa_setup' }, { expiresIn: '10m' }),
      };
    }
    return {
      mfaRequired: true,
      challengeToken: this.jwtService.sign({ sub: user.id, purpose: 'admin_mfa_challenge' }, { expiresIn: '5m' }),
    };
  }

  async setupMfa(setupToken: string) {
    const user = await this.verifyMfaToken(setupToken, 'admin_mfa_setup');
    return this.beginMfaEnrollmentForUser(user);
  }

  async setupAuthenticatedMfa(requestUser: RequestUser) {
    const user = await this.loadActiveAdmin(requestUser.id);
    return this.beginMfaEnrollmentForUser(user);
  }

  async enableMfa(setupToken: string, code: string, sessionMetadata?: { ipAddress?: string; userAgent?: string | null }) {
    const user = await this.verifyMfaToken(setupToken, 'admin_mfa_setup');
    const recoveryCodes = await this.completeMfaEnrollmentForUser(user, code, sessionMetadata);
    const signedIn = await this.issueSession(user, sessionMetadata, true);
    return { ...signedIn, recoveryCodes };
  }

  async enableAuthenticatedMfa(requestUser: RequestUser, code: string, sessionMetadata?: { ipAddress?: string; userAgent?: string | null }) {
    const user = await this.loadActiveAdmin(requestUser.id);
    const recoveryCodes = await this.completeMfaEnrollmentForUser(user, code, sessionMetadata, requestUser.sessionId);
    return { enabled: true, recoveryCodes };
  }

  private async loadActiveAdmin(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.role !== Role.ADMIN || user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException('Réservé à un compte administrateur actif.');
    }
    return user;
  }

  private async beginMfaEnrollmentForUser(user: Pick<User, 'id' | 'email' | 'username'>) {
    const existingMfa = await this.prisma.adminMfa.findUnique({ where: { userId: user.id }, select: { enabledAt: true } });
    if (existingMfa?.enabledAt) throw new UnauthorizedException('La MFA est déjà activée pour ce compte.');
    const secret = this.generateBase32Secret();
    const encrypted = this.encryptMfaSecret(secret);
    await this.prisma.adminMfa.upsert({
      where: { userId: user.id },
      create: { userId: user.id, pendingSecretEncrypted: encrypted, pendingExpiresAt: new Date(Date.now() + 10 * 60_000) },
      update: { pendingSecretEncrypted: encrypted, pendingExpiresAt: new Date(Date.now() + 10 * 60_000) },
    });
    const account = encodeURIComponent(user.email ?? user.username ?? user.id);
    const issuer = encodeURIComponent('SuguBa');
    const otpauthUrl = `otpauth://totp/${issuer}:${account}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
    return { secret, otpauthUrl, expiresInSeconds: 600 };
  }

  private async completeMfaEnrollmentForUser(
    user: Pick<User, 'id'>,
    code: string,
    sessionMetadata?: { ipAddress?: string; userAgent?: string | null },
    activeSessionId?: string,
  ): Promise<string[]> {
    const mfa = await this.prisma.adminMfa.findUnique({ where: { userId: user.id } });
    if (mfa?.enabledAt) throw new UnauthorizedException('La MFA est déjà activée pour ce compte.');
    if (!mfa?.pendingSecretEncrypted || !mfa.pendingExpiresAt || mfa.pendingExpiresAt <= new Date()) {
      throw new UnauthorizedException('La configuration MFA a expiré. Recommencez.');
    }
    const secret = this.decryptMfaSecret(mfa.pendingSecretEncrypted);
    const setupStep = this.findTotpCounter(secret, code);
    if (setupStep === null) throw new UnauthorizedException('Code de vérification incorrect.');

    const recoveryCodes = Array.from({ length: 10 }, () => randomBytes(5).toString('hex').toUpperCase());
    await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const claimed = await tx.adminMfa.updateMany({
        where: {
          id: mfa.id,
          enabledAt: null,
          pendingSecretEncrypted: mfa.pendingSecretEncrypted,
          pendingExpiresAt: { gt: now },
        },
        data: { secretEncrypted: mfa.pendingSecretEncrypted, pendingSecretEncrypted: null, pendingExpiresAt: null, enabledAt: now, lastUsedStep: BigInt(setupStep) },
      });
      if (claimed.count !== 1) throw new UnauthorizedException('La configuration MFA a déjà été utilisée ou a expiré.');
      await tx.adminMfaRecoveryCode.deleteMany({ where: { mfaId: mfa.id } });
      await tx.adminMfaRecoveryCode.createMany({
        data: recoveryCodes.map((recoveryCode) => ({ mfaId: mfa.id, codeHash: this.hashMfaCode(recoveryCode) })),
      });
      if (activeSessionId) {
        await tx.adminSession.updateMany({
          where: { id: activeSessionId, userId: user.id, revokedAt: null },
          data: { mfaVerifiedAt: now },
        });
      }
      await tx.adminSecurityAudit.create({
        data: { userId: user.id, action: 'MFA_ENABLED', ipAddress: sessionMetadata?.ipAddress?.slice(0, 45) ?? null, userAgent: sessionMetadata?.userAgent?.slice(0, 512) ?? null },
      });
    });
    return recoveryCodes;
  }

  async verifyMfaChallenge(challengeToken: string, code: string, sessionMetadata?: { ipAddress?: string; userAgent?: string | null }) {
    const user = await this.verifyMfaToken(challengeToken, 'admin_mfa_challenge');
    const mfa = await this.prisma.adminMfa.findUnique({ where: { userId: user.id } });
    if (!mfa?.enabledAt || !mfa.secretEncrypted) throw new UnauthorizedException('MFA non configurée pour ce compte.');
    const secret = this.decryptMfaSecret(mfa.secretEncrypted);
    const totpStep = this.findTotpCounter(secret, code);
    let valid = false;
    let usedRecoveryCode = false;
    if (totpStep !== null) {
      const claimedStep = await this.prisma.adminMfa.updateMany({
        where: { id: mfa.id, OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: BigInt(totpStep) } }] },
        data: { lastUsedStep: BigInt(totpStep) },
      });
      valid = claimedStep.count === 1;
    }
    if (!valid) {
      const codeHash = this.hashMfaCode(code.replace(/[^a-zA-Z0-9]/g, '').toUpperCase());
      const recovery = await this.prisma.adminMfaRecoveryCode.findFirst({ where: { mfaId: mfa.id, codeHash, usedAt: null }, select: { id: true } });
      if (recovery) {
        const claimed = await this.prisma.adminMfaRecoveryCode.updateMany({ where: { id: recovery.id, usedAt: null }, data: { usedAt: new Date() } });
        valid = claimed.count === 1;
        usedRecoveryCode = valid;
      }
    }
    if (!valid) throw new UnauthorizedException('Code MFA invalide.');
    await this.prisma.adminSecurityAudit.create({
      data: { userId: user.id, action: usedRecoveryCode ? 'MFA_RECOVERY_CODE_USED' : 'MFA_LOGIN_VERIFIED', ipAddress: sessionMetadata?.ipAddress?.slice(0, 45) ?? null, userAgent: sessionMetadata?.userAgent?.slice(0, 512) ?? null },
    });
    return this.issueSession(user, sessionMetadata, true);
  }

  async getMfaStatus(requestUser: RequestUser) {
    const mfa = await this.prisma.adminMfa.findUnique({ where: { userId: requestUser.id }, select: { enabledAt: true, recoveryCodes: { where: { usedAt: null }, select: { id: true } } } });
    const mandatory = requestUser.role === Role.ADMIN && isAdminMfaMandatory(
      Boolean(requestUser.isSuperAdmin),
      requestUser.permissions ?? [],
    );
    return { enabled: Boolean(mfa?.enabledAt), mandatory, remainingRecoveryCodes: mfa?.recoveryCodes.length ?? 0 };
  }

  async disableMfa(requestUser: RequestUser, password: string, code: string, sessionMetadata?: { ipAddress?: string; userAgent?: string | null }) {
    const user = await this.prisma.user.findUnique({ where: { id: requestUser.id }, select: { id: true, passwordHash: true } });
    if (!user?.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) throw new UnauthorizedException('Mot de passe incorrect.');
    const mfa = await this.prisma.adminMfa.findUnique({ where: { userId: user.id } });
    if (!mfa?.enabledAt || !mfa.secretEncrypted) throw new UnauthorizedException('Code MFA invalide ou MFA non activée.');
    const disableStep = this.findTotpCounter(this.decryptMfaSecret(mfa.secretEncrypted), code);
    if (disableStep === null) throw new UnauthorizedException('Code MFA invalide ou MFA non activée.');
    const claimedStep = await this.prisma.adminMfa.updateMany({
      where: { id: mfa.id, OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: BigInt(disableStep) } }] },
      data: { lastUsedStep: BigInt(disableStep) },
    });
    if (claimedStep.count !== 1) throw new UnauthorizedException('Ce code MFA a déjà été utilisé.');
    await this.prisma.$transaction(async (tx) => {
      await tx.adminMfa.delete({ where: { userId: user.id } });
      await tx.adminSession.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.adminSecurityAudit.create({
        data: { userId: user.id, action: 'MFA_DISABLED', ipAddress: sessionMetadata?.ipAddress?.slice(0, 45) ?? null, userAgent: sessionMetadata?.userAgent?.slice(0, 512) ?? null },
      });
    });
    return { message: 'MFA désactivée. Toutes les sessions ont été révoquées ; reconnectez-vous.' };
  }

  private async verifyMfaToken(token: string, purpose: 'admin_mfa_setup' | 'admin_mfa_challenge') {
    let payload: { sub: string; purpose: string };
    try {
      payload = await this.jwtService.verifyAsync(token);
    } catch {
      throw new UnauthorizedException('La vérification MFA a expiré. Recommencez la connexion.');
    }
    if (payload.purpose !== purpose || !payload.sub) throw new UnauthorizedException('Jeton MFA invalide.');
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || user.role !== Role.ADMIN || user.status !== UserStatus.ACTIVE) throw new UnauthorizedException('Compte administrateur invalide.');
    return user;
  }

  private mfaEncryptionKey(): Buffer {
    const configured = process.env.MFA_ENCRYPTION_KEY;
    if (!configured) throw new InternalServerErrorException('MFA_ENCRYPTION_KEY doit être configurée pour activer le MFA.');
    const key = Buffer.from(configured, 'base64');
    if (key.length !== 32) throw new InternalServerErrorException('MFA_ENCRYPTION_KEY doit être une clé Base64 de 32 octets.');
    return key;
  }

  private encryptMfaSecret(secret: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.mfaEncryptionKey(), iv);
    const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    return [iv.toString('base64'), cipher.getAuthTag().toString('base64'), encrypted.toString('base64')].join(':');
  }

  private decryptMfaSecret(value: string): string {
    const [iv, tag, encrypted] = value.split(':');
    try {
      const decipher = createDecipheriv('aes-256-gcm', this.mfaEncryptionKey(), Buffer.from(iv, 'base64'));
      decipher.setAuthTag(Buffer.from(tag, 'base64'));
      return Buffer.concat([decipher.update(Buffer.from(encrypted, 'base64')), decipher.final()]).toString('utf8');
    } catch {
      throw new InternalServerErrorException('Impossible de déchiffrer le secret MFA. Vérifiez MFA_ENCRYPTION_KEY.');
    }
  }

  private generateBase32Secret(): string {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const bytes = randomBytes(20);
    let bits = '';
    for (const byte of bytes) bits += byte.toString(2).padStart(8, '0');
    let output = '';
    for (let i = 0; i < bits.length; i += 5) output += alphabet[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
    return output;
  }

  private decodeBase32(value: string): Buffer {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let bits = '';
    for (const character of value.replace(/=+$/g, '').toUpperCase()) {
      const index = alphabet.indexOf(character);
      if (index < 0) throw new BadRequestException('Secret MFA invalide.');
      bits += index.toString(2).padStart(5, '0');
    }
    const bytes: number[] = [];
    for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
    return Buffer.from(bytes);
  }

  private findTotpCounter(secret: string, code: string): number | null {
    if (!/^\d{6}$/.test(code)) return null;
    const key = this.decodeBase32(secret);
    const counter = Math.floor(Date.now() / 30_000);
    for (let offset = -1; offset <= 1; offset += 1) {
      const step = counter + offset;
      const message = Buffer.alloc(8);
      message.writeBigUInt64BE(BigInt(step));
      const digest = createHmac('sha1', key).update(message).digest();
      const index = digest[digest.length - 1] & 0x0f;
      const binary = ((digest[index] & 0x7f) << 24) | ((digest[index + 1] & 0xff) << 16) | ((digest[index + 2] & 0xff) << 8) | (digest[index + 3] & 0xff);
      const expected = String(binary % 1_000_000).padStart(6, '0');
      if (timingSafeEqual(Buffer.from(expected), Buffer.from(code))) return step;
    }
    return null;
  }

  private hashMfaCode(code: string): string {
    return createHash('sha256').update(code).digest('hex');
  }

  private async issueSession(
    user: Pick<User, 'id' | 'phone' | 'username' | 'name' | 'role' | 'status'>,
    sessionMetadata?: { ipAddress?: string; userAgent?: string | null },
    mfaVerified = false,
  ) {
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
      ? (await this.prisma.adminSession.create({
          data: {
            userId: user.id,
            expiresAt: this.adminSessionExpiry(),
            mfaVerifiedAt: mfaVerified ? new Date() : null,
            ipAddress: sessionMetadata?.ipAddress?.slice(0, 45) ?? null,
            userAgent: sessionMetadata?.userAgent?.slice(0, 512) ?? null,
          },
          select: { id: true },
        })).id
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
      access_token: this.jwtService.sign(
        payload,
        user.role === Role.ADMIN
          ? undefined
          : { expiresIn: process.env.NON_ADMIN_JWT_EXPIRES_IN ?? '30d' },
      ),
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

  async requestPasswordReset(rawEmail: string): Promise<{ message: string }> {
    const message = 'Si un compte correspond à cette adresse, un lien de réinitialisation sera envoyé.';
    const email = rawEmail.trim().toLowerCase();
    const user = await this.prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
      select: { id: true, email: true, status: true },
    });
    if (!user || !user.email || user.status !== UserStatus.ACTIVE) return { message };
    const recentToken = await this.prisma.passwordResetToken.findFirst({
      where: { userId: user.id, createdAt: { gt: new Date(Date.now() - 60_000) } },
      select: { id: true },
    });
    if (recentToken) return { message };

    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.RESEND_FROM_EMAIL;
    const resetBaseUrl = process.env.PASSWORD_RESET_URL;
    if (!apiKey || !from || !resetBaseUrl) {
      this.logger.warn('Réinitialisation ignorée : Resend ou PASSWORD_RESET_URL n’est pas configuré.');
      return { message };
    }

    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

    await this.prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      await tx.passwordResetToken.create({
        data: { userId: user.id, tokenHash, expiresAt },
      });
    });

    try {
      const resetUrl = new URL(resetBaseUrl);
      if (resetUrl.protocol !== 'https:' && resetUrl.hostname !== 'localhost') {
        throw new Error('PASSWORD_RESET_URL doit utiliser HTTPS (sauf en local).');
      }
      resetUrl.searchParams.set('resetToken', rawToken);
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [user.email],
          subject: 'SuguBa — Réinitialisation de votre mot de passe',
          html: '<div style="font-family:Arial,sans-serif;line-height:1.6"><h2>Réinitialiser votre mot de passe</h2><p>Une demande de réinitialisation a été effectuée pour votre compte SuguBa.</p><p><a href="' + this.escapeResetHtml(resetUrl.toString()) + '">Choisir un nouveau mot de passe</a></p><p>Ce lien expire dans 30 minutes et ne peut être utilisé qu’une seule fois. Si vous n’êtes pas à l’origine de cette demande, ignorez cet e-mail.</p></div>',
        }),
      });
      if (!response.ok) {
        const details = (await response.text()).slice(0, 300);
        throw new Error('Resend HTTP ' + response.status + ': ' + details);
      }
    } catch (error) {
      try {
        await this.prisma.passwordResetToken.deleteMany({ where: { tokenHash } });
      } catch (cleanupError) {
        this.logger.error('Impossible de nettoyer le jeton non livré.', cleanupError instanceof Error ? cleanupError.message : String(cleanupError));
      }
      this.logger.warn('Échec de livraison du lien de réinitialisation pour le compte ' + user.id + '.', error instanceof Error ? error.message : String(error));
    }

    return { message };
  }

  async resetPassword(rawToken: string, newPassword: string): Promise<{ message: string }> {
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const now = new Date();
    const token = await this.prisma.passwordResetToken.findFirst({
      where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
      select: { id: true, userId: true },
    });
    if (!token) throw new UnauthorizedException('Ce lien de réinitialisation est invalide ou a expiré.');

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.passwordResetToken.updateMany({
        where: { id: token.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) {
        throw new UnauthorizedException('Ce lien de réinitialisation est invalide ou a expiré.');
      }
      await tx.user.update({
        where: { id: token.userId },
        data: { passwordHash },
      });
      await tx.adminSession.updateMany({
        where: { userId: token.userId, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.passwordResetToken.updateMany({
        where: { userId: token.userId, id: { not: token.id }, usedAt: null },
        data: { usedAt: now },
      });
    });

    return { message: 'Votre mot de passe a été modifié. Vous pouvez vous connecter avec votre nouveau mot de passe.' };
  }

  private escapeResetHtml(value: string): string {
    return value.replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character] || character);
  }

  async logout(requestUser: RequestUser): Promise<{ message: string }> {
    if (requestUser.role === Role.ADMIN) {
      if (!requestUser.sessionId) {
        throw new UnauthorizedException('Session administrateur invalide. Veuillez vous reconnecter.');
      }
      const revoked = await this.prisma.adminSession.updateMany({
        where: { id: requestUser.sessionId, userId: requestUser.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (revoked.count !== 1) {
        throw new UnauthorizedException('Cette session est déjà révoquée ou invalide.');
      }
    }
    return { message: 'Déconnexion effectuée.' };
  }

  async getMfaSecurityAudits(requestUser: RequestUser) {
    if (requestUser.role !== Role.ADMIN || !requestUser.isSuperAdmin) {
      throw new ForbiddenException('Accès réservé au superadministrateur.');
    }

    const items = await this.prisma.adminSecurityAudit.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        action: true,
        ipAddress: true,
        userAgent: true,
        createdAt: true,
        user: { select: { id: true, name: true, username: true, email: true } },
      },
    });

    return {
      items,
      limit: 50,
    };
  }

  async getMe(requestUser: RequestUser) {
    const userId = requestUser.id;
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        phone: true,
        email: true,
        emailVerifiedAt: true,
        username: true,
        name: true,
        photoUrl: true,
        role: true,
        status: true,
        driverAvailable: true,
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

