import { Body, Controller, ForbiddenException, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { IsInt, IsOptional, IsString, Min, MinLength, MaxLength } from 'class-validator';
import { hasPermission, PERMISSIONS } from '../lib/permissions';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequestUser } from '../common/types/request-user.type';
import { RefundsService } from './refunds.service';


class CreateCodRefundDto {
  @IsInt() @Min(0) productAmount!: number;
  @IsInt() @Min(0) deliveryAmount!: number;
  @IsString() @MinLength(5) @MaxLength(500) reason!: string;
  @IsString() @MinLength(4) @MaxLength(120) reference!: string;
  @IsString() @MinLength(12) @MaxLength(120) idempotencyKey!: string;
}

class CreateRefundDto {
  @IsInt() @Min(0) productAmount!: number;
  @IsInt() @Min(0) deliveryAmount!: number;
  @IsOptional() @IsString() reason?: string;
  @IsString() @MinLength(12) idempotencyKey!: string;
}

@Controller('admin/orders')
@UseGuards(JwtAuthGuard)
export class RefundsController {
  constructor(private readonly refunds: RefundsService) {}

  @Post(':orderId/refunds')
  async create(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: CreateRefundDto,
    @CurrentUser() user: RequestUser,
  ) {
    if (!hasPermission(user, PERMISSIONS.finance.refunds_create)) throw new ForbiddenException('Permission finance.refunds.create requise.');
    return this.refunds.refund({ ...dto, orderId, requestedById: user.id });
  }

  @Post(':orderId/cod-refunds')
  async createCodRefund(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: CreateCodRefundDto,
    @CurrentUser() user: RequestUser,
  ) {
    if (!hasPermission(user, PERMISSIONS.finance.refunds_create)) throw new ForbiddenException('Permission finance.refunds.create requise.');
    return this.refunds.refundCod({ ...dto, orderId, requestedById: user.id });
  }

}
