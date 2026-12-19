import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards, BadRequestException } from '@nestjs/common';
import { PromotionDiscountType, PromotionScope, PromotionStatus } from '@prisma/client';
import { z } from 'zod';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequestUser } from '../common/types/request-user.type';
import { PromotionsService } from './promotions.service';

const inputSchema = z.object({
  name: z.string().trim().min(2).max(120), description: z.string().max(1000).optional(),
  code: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9_-]+$/),
  discountType: z.nativeEnum(PromotionDiscountType), discountValue: z.number().positive(),
  scope: z.nativeEnum(PromotionScope), shopId: z.string().uuid().optional(),
  productIds: z.array(z.string().uuid()).max(100).optional(),
  startsAt: z.string().datetime(), endsAt: z.string().datetime(),
  minOrderAmount: z.number().nonnegative().optional(), maxDiscountAmount: z.number().positive().nullable().optional(),
  usageLimit: z.number().int().positive().nullable().optional(), usagePerCustomer: z.number().int().positive().nullable().optional(),
  status: z.nativeEnum(PromotionStatus).optional(),
});
@Controller('promotions')
@UseGuards(JwtAuthGuard)
export class PromotionsController {
  constructor(private readonly service: PromotionsService) {}
  @Get() list(@CurrentUser() user: RequestUser, @Query('shopId') shopId?: string) { return this.service.list(user, shopId); }
  @Post() create(@CurrentUser() user: RequestUser, @Body() body: unknown) {
    const parsed = inputSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.flatten());
    return this.service.create(user, parsed.data);
  }
  @Patch(':id/status') updateStatus(@CurrentUser() user: RequestUser, @Param('id') id: string, @Body() body: { status: PromotionStatus }) {
    if (!Object.values(PromotionStatus).includes(body?.status)) throw new BadRequestException('Statut invalide.');
    return this.service.updateStatus(user, id, body.status);
  }
  @Get('preview/:code') preview(@CurrentUser() user: RequestUser, @Param('code') code: string, @Query('shopId') shopId: string, @Query('subtotal') subtotal: string) {
    const amount = Number(subtotal);
    if (!shopId || !Number.isSafeInteger(amount) || amount < 0) throw new BadRequestException('Boutique ou montant invalide.');
    return this.service.preview(code, shopId, amount, user.id);
  }
}
