import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { PassportModule } from '@nestjs/passport';
import { JwtStrategy } from './jwt.strategy';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { getJwtSecret } from './jwt.config';
import { GoogleIdentityService } from './google-identity.service';
import { ThrottlerModule } from '@nestjs/throttler';
import { EmailOtpService } from './email-otp.service';
import { ResendEmailOtpProvider } from './resend-email-otp.provider';

@Module({
  imports: [
    PassportModule,
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10 }]),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: getJwtSecret(config),
        signOptions: { expiresIn: config.get<string>('JWT_EXPIRES_IN', '15m') },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy, GoogleIdentityService, EmailOtpService, ResendEmailOtpProvider],
  exports: [AuthService, JwtModule],
})
export class AuthModule {}
