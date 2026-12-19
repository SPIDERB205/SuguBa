import {
  Body,
  Controller,
  Get,
  Query,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { z } from 'zod';
import { CashCollectionStatus } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RequestUser } from '../common/types/request-user.type';
import { DeliveryService } from './delivery.service';

@Controller('delivery/orders')
@UseGuards(JwtAuthGuard)
export class DeliveryController {
  constructor(private readonly deliveryService: DeliveryService) {}

  @Get('cash-collections')
  listCashCollections(
    @CurrentUser() user: RequestUser,
    @Query(new ZodValidationPipe(z.object({
      status: z.nativeEnum(CashCollectionStatus).optional(),
      driverId: z.string().uuid().optional(),
      from: z.coerce.date().optional(),
      to: z.coerce.date().optional(),
      page: z.coerce.number().int().positive().max(100000).default(1),
      limit: z.coerce.number().int().positive().max(100).default(20),
      search: z.string().trim().min(1).max(120).optional(),
    }).refine((value) => !value.from || !value.to || value.from <= value.to, {
      message: 'La date de début doit précéder la date de fin.',
      path: ['to'],
    }))) filters: {
      status?: CashCollectionStatus;
      driverId?: string;
      from?: Date;
      to?: Date;
      page: number;
      limit: number;
      search?: string;
    },
  ) {
    return this.deliveryService.listCashCollections(user, filters);
  }

  @Get('cash-collections/reconciliation')
  reconcileCashCollections(
    @CurrentUser() user: RequestUser,
    @Query(new ZodValidationPipe(z.object({
      status: z.nativeEnum(CashCollectionStatus).optional(),
      from: z.coerce.date().optional(),
      to: z.coerce.date().optional(),
      page: z.coerce.number().int().positive().max(100000).default(1),
      limit: z.coerce.number().int().positive().max(100).default(50),
    }).refine((value) => !value.from || !value.to || value.from <= value.to, {
      message: 'La date de début doit précéder la date de fin.',
      path: ['to'],
    }))) filters: { status?: CashCollectionStatus; from?: Date; to?: Date; page: number; limit: number },
  ) {
    return this.deliveryService.reconcileCashCollections(user, filters);
  }

  @Get('cash-collections/mine')
  listMyCashCollections(
    @CurrentUser() user: RequestUser,
    @Query(new ZodValidationPipe(z.object({
      page: z.coerce.number().int().positive().max(100000).default(1),
      limit: z.coerce.number().int().positive().max(100).default(20),
    }))) filters: { page: number; limit: number },
  ) {
    return this.deliveryService.listMyCashCollections(user, filters.page, filters.limit);
  }

  @Post('cash-collections/:id/review-notes')
  addCashCollectionReviewNote(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(z.object({
      action: z.enum(['ACKNOWLEDGED', 'INVESTIGATION_OPENED', 'RESOLVED']),
      note: z.string().trim().min(5).max(500),
    }))) body: { action: 'ACKNOWLEDGED' | 'INVESTIGATION_OPENED' | 'RESOLVED'; note: string },
  ) {
    return this.deliveryService.addCashCollectionReviewNote(user, id, body.action, body.note);
  }

  @Get('cash-collections/:id')
  getCashCollection(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.deliveryService.getCashCollection(user, id);
  }

  @Post(':id/cash-collection/declaration')
  declareCashCollection(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(z.object({
      amount: z.number().int().positive().safe(),
      note: z.string().trim().max(500).optional(),
    }))) body: { amount: number; note?: string },
  ) {
    return this.deliveryService.declareCashCollection(user, id, body.amount, body.note);
  }

  @Post('cash-collections/:id/dispute')
  disputeCashCollection(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(z.object({
      reason: z.string().trim().min(5).max(500),
    }))) body: { reason: string },
  ) {
    return this.deliveryService.disputeCashCollection(user, id, body.reason);
  }

  @Post('cash-collections/:id/adjustments')
  recordCashCollectionAdjustment(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(z.object({
      amount: z.number().int().positive().safe(),
      reason: z.string().trim().min(5).max(500),
      reference: z.string().trim().max(120).optional(),
    }))) body: { amount: number; reason: string; reference?: string },
  ) {
    return this.deliveryService.recordCashCollectionAdjustment(
      user,
      id,
      body.amount,
      body.reason,
      body.reference,
    );
  }

  @Post('cash-collections/:id/verify')
  verifyCashCollection(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.deliveryService.verifyCashCollection(user, id);
  }

  @Post('cash-collections/:id/remittance')
  remitCashCollection(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(z.object({
      amount: z.number().int().positive().safe(),
      reference: z.string().trim().max(120).optional(),
    }))) body: { amount: number; reference?: string },
  ) {
    return this.deliveryService.remitCashCollection(user, id, body.amount, body.reference);
  }

  @Post(':id/otp')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { ttl: 60_000, limit: 3 } })
  requestOtp(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.deliveryService.requestDeliveryOtp(user, id);
  }

  @Post(':id/confirm')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  confirm(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(z.object({ otp: z.string().regex(/^\d{6}$/) })))
    body: { otp: string },
  ) {
    return this.deliveryService.confirmDeliveryWithOtp(user, id, body.otp);
  }
}
