import { Body, Controller, Get, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequestUser } from '../common/types/request-user.type';
import { AuthService } from './auth.service';
import { EmailOtpService } from './email-otp.service';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { loginSchema, LoginInput, passwordResetRequestSchema, passwordResetSchema, mfaCodeSchema, mfaSetupSchema, mfaEnableSchema, mfaVerifySchema, mfaDisableSchema, emailOtpVerifySchema } from '../common/validation/schemas';
import { clientRegistrationSchema, ClientRegistrationInput, googleLoginSchema, merchantRegistrationSchema, MerchantRegistrationInput } from '../common/validation/schemas';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService, private readonly emailOtpService: EmailOtpService) {}

  @Post('login')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  async login(@Body(new ZodValidationPipe(loginSchema)) body: LoginInput, @Req() request: Request) {
    return this.authService.login(body, { ipAddress: request.ip, userAgent: request.get('user-agent') ?? null });
  }

  @Post('register')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  register(@Body(new ZodValidationPipe(clientRegistrationSchema)) body: ClientRegistrationInput) {
    return this.authService.registerClient(body);
  }

  @Post('merchant/dossier-login')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  loginMerchantDossier(@Body(new ZodValidationPipe(loginSchema)) body: LoginInput) {
    return this.authService.loginMerchantDossier(body);
  }

  @Post('register/merchant')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { ttl: 60_000, limit: 3 } })
  registerMerchant(@Body(new ZodValidationPipe(merchantRegistrationSchema)) body: MerchantRegistrationInput) {
    return this.authService.registerMerchant(body);
  }

  @Post('google')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  google(@Body(new ZodValidationPipe(googleLoginSchema)) body: { idToken: string }, @Req() request: Request) {
    return this.authService.googleLogin(body.idToken, { ipAddress: request.ip, userAgent: request.get('user-agent') ?? null });
  }

  @Post('password/forgot')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { ttl: 60_000, limit: 3 } })
  requestPasswordReset(@Body(new ZodValidationPipe(passwordResetRequestSchema)) body: { email: string }) {
    return this.authService.requestPasswordReset(body.email);
  }

  @Post('password/reset')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  resetPassword(@Body(new ZodValidationPipe(passwordResetSchema)) body: { token: string; password: string }) {
    return this.authService.resetPassword(body.token, body.password);
  }

  @Post('mfa/setup')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  setupMfa(@Body(new ZodValidationPipe(mfaSetupSchema)) body: { setupToken: string }) {
    return this.authService.setupMfa(body.setupToken);
  }

  @Post('mfa/enable')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { ttl: 300_000, limit: 5 } })
  async enableMfa(
    @Body(new ZodValidationPipe(mfaEnableSchema)) body: { setupToken: string; code: string },
    @Req() request: Request,
  ) {
    return this.authService.enableMfa(body.setupToken, body.code, {
      ipAddress: request.ip,
      userAgent: request.get('user-agent') ?? null,
    });
  }

  @Post('mfa/verify')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { ttl: 300_000, limit: 5 } })
  async verifyMfa(
    @Body(new ZodValidationPipe(mfaVerifySchema)) body: { challengeToken: string; code: string },
    @Req() request: Request,
  ) {
    return this.authService.verifyMfaChallenge(body.challengeToken, body.code, {
      ipAddress: request.ip,
      userAgent: request.get('user-agent') ?? null,
    });
  }

  @Post('mfa/enroll/setup')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  setupAuthenticatedMfa(@CurrentUser() user: RequestUser) {
    return this.authService.setupAuthenticatedMfa(user);
  }

  @Post('mfa/enroll/enable')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 300_000, limit: 5 } })
  enableAuthenticatedMfa(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(mfaCodeSchema)) body: { code: string },
    @Req() request: Request,
  ) {
    return this.authService.enableAuthenticatedMfa(user, body.code, {
      ipAddress: request.ip,
      userAgent: request.get('user-agent') ?? null,
    });
  }

  @Get('mfa/audits')
  @UseGuards(JwtAuthGuard)
  mfaSecurityAudits(@CurrentUser() user: RequestUser) {
    return this.authService.getMfaSecurityAudits(user);
  }

  @Get('mfa/status')
  @UseGuards(JwtAuthGuard)
  mfaStatus(@CurrentUser() user: RequestUser) {
    return this.authService.getMfaStatus(user);
  }

  @Post('mfa/disable')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 300_000, limit: 3 } })
  disableMfa(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(mfaDisableSchema)) body: { password: string; code: string },
    @Req() request: Request,
  ) {
    return this.authService.disableMfa(user, body.password, body.code, {
      ipAddress: request.ip,
      userAgent: request.get('user-agent') ?? null,
    });
  }

  @Post('email/verification/request')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60_000, limit: 3 } })
  requestEmailVerification(@CurrentUser() user: RequestUser) {
    return this.emailOtpService.request(user.id);
  }

  @Post('email/verification/verify')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 300_000, limit: 5 } })
  verifyEmail(@CurrentUser() user: RequestUser, @Body(new ZodValidationPipe(emailOtpVerifySchema)) body: { code: string }) {
    return this.emailOtpService.verify(user.id, body.code);
  }

  @Post('logout')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  logout(@CurrentUser() user: RequestUser) {
    return this.authService.logout(user);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() user: RequestUser) {
    return this.authService.getMe(user);
  }
}
