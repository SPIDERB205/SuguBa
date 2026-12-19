import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, Patch, Post, Query, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, IsIn, IsDateString, Min, MinLength } from 'class-validator';
import { MerchantPayoutMode, PaymentProvider } from '@prisma/client';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequestUser } from '../common/types/request-user.type';
import { PrismaService } from '../prisma/prisma.service';
import { assertShopPermission, hasPermission, PERMISSIONS } from '../lib/permissions';
import { WalletsService } from './wallets.service';

class CreatePayoutDto {
  @IsInt() @Min(1) amount!: number;
  @IsEnum(MerchantPayoutMode) mode!: MerchantPayoutMode;
  @IsString() destinationPhone!: string;
  @IsOptional() @IsEnum(PaymentProvider) provider?: PaymentProvider;
  @IsString() @MinLength(12) idempotencyKey!: string;
}

class ReviewPayoutDto {
  @IsString() @MinLength(5) reason!: string;
}

class ReconcilePayoutDto {
  @IsString() @MinLength(3) providerReference!: string;
  @IsInt() @Min(0) reportedAmount!: number;
  @IsIn(['CONFIRMED_PAID', 'PENDING', 'NOT_FOUND']) providerStatus!: 'CONFIRMED_PAID' | 'PENDING' | 'NOT_FOUND';
  @IsDateString() statementDate!: string;
  @IsOptional() @IsString() @MinLength(5) notes?: string;
}

class ResolvePayoutDto {
  @IsBoolean() succeeded!: boolean;
  @IsString() @MinLength(5) reason!: string;
}

@Controller()
@UseGuards(JwtAuthGuard)
export class WalletsController {
  constructor(private readonly wallets: WalletsService, private readonly prisma: PrismaService) {}

  @Post('merchant/:shopId/payouts')
  async createPayout(
    @CurrentUser() user: RequestUser,
    @Param('shopId') shopId: string,
    @Body() dto: CreatePayoutDto,
  ) {
    await assertShopPermission(this.prisma, user, shopId, PERMISSIONS.wallets.request_payout);
    const shop = await this.prisma.shop.findUnique({
      where: { id: shopId },
      select: { payoutPhone: true },
    });
    if (!shop) throw new ForbiddenException('Boutique introuvable.');
    if (!shop.payoutPhone || dto.destinationPhone !== shop.payoutPhone) {
      throw new ForbiddenException('Le numéro de reversement doit correspondre au numéro Mobile Money enregistré pour la boutique.');
    }
    return this.wallets.requestPayout({ ...dto, shopId, requestedById: user.id });
  }

  @Get('merchant/:shopId/payouts')
  async listPayouts(@CurrentUser() user: RequestUser, @Param('shopId') shopId: string) {
    await assertShopPermission(this.prisma, user, shopId, PERMISSIONS.wallets.view_transactions);
    return this.prisma.merchantPayout.findMany({
      where: { shopId }, orderBy: { createdAt: 'desc' }, take: 100,
    });
  }

  @Get('admin/payouts')
  async listAdminPayouts(
    @CurrentUser() user: RequestUser,
    @Query('status') status?: string,
    @Query('page') page = '1',
    @Query('limit') limit = '50',
  ) {
    if (!hasPermission(user, PERMISSIONS.finance.payouts_view)) throw new ForbiddenException('Permission finance.payouts.view requise.');
    const allowedStatuses = ['REQUESTED', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'CANCELLED'];
    if (status && !allowedStatuses.includes(status)) throw new ForbiddenException('Filtre de statut de reversement invalide.');
    const currentPage = Math.max(1, Number.isInteger(Number(page)) ? Number(page) : 1);
    const pageSize = Math.min(100, Math.max(1, Number.isInteger(Number(limit)) ? Number(limit) : 50));
    const where = status ? { status: status as any } : {};
    const [items, total, grouped, walletTotals] = await this.prisma.$transaction([
      this.prisma.merchantPayout.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (currentPage - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        shopId: true,
        mode: true,
        provider: true,
        amount: true,
        currency: true,
        destinationPhone: true,
        status: true,
        providerReference: true,
        requestedById: true,
        processedAt: true,
        failureReason: true,
        createdAt: true,
        updatedAt: true,
        shop: { select: { name: true } },
        wallet: { select: { currency: true } },
        audits: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            actorId: true,
            action: true,
            reason: true,
            details: true,
            createdAt: true,
            actor: { select: { name: true } },
          },
        },
      },
      }),
      this.prisma.merchantPayout.count({ where }),
      this.prisma.merchantPayout.groupBy({ by: ['status'], orderBy: { status: 'asc' }, _sum: { amount: true }, _count: { _all: true } }),
      this.prisma.merchantWallet.aggregate({ _sum: { pendingBalance: true, availableBalance: true } }),
    ]);
    const summary = Object.fromEntries(allowedStatuses.map((key) => [key, { count: 0, amount: 0 }]));
    for (const row of grouped) summary[row.status] = { count: typeof row._count === 'object' ? (row._count._all ?? 0) : 0, amount: Number(row._sum?.amount ?? 0) };
    return { items, pagination: { page: currentPage, limit: pageSize, total, totalPages: Math.ceil(total / pageSize) }, summary: { ...summary, walletPending: Number(walletTotals._sum.pendingBalance ?? 0), walletAvailable: Number(walletTotals._sum.availableBalance ?? 0) } };
  }

  @Post('admin/payouts/:payoutId/reconcile')
  async reconcilePayout(
    @CurrentUser() user: RequestUser,
    @Param('payoutId') payoutId: string,
    @Body() dto: ReconcilePayoutDto,
  ) {
    if (!hasPermission(user, PERMISSIONS.finance.payouts_reconcile)) throw new ForbiddenException('Permission finance.payouts.reconcile requise.');
    return this.wallets.recordPayoutReconciliation(payoutId, dto, user.id);
  }

  @Post('admin/payouts/:payoutId/review')
  async reviewPayout(
    @CurrentUser() user: RequestUser,
    @Param('payoutId') payoutId: string,
    @Body() dto: ReviewPayoutDto,
  ) {
    if (!hasPermission(user, PERMISSIONS.finance.payouts_review)) throw new ForbiddenException('Permission finance.payouts.review requise.');
    return this.wallets.reviewManualPayout(payoutId, dto.reason, user.id);
  }

  @Patch('admin/payouts/:payoutId/resolve')
  async resolvePayout(
    @CurrentUser() user: RequestUser,
    @Param('payoutId') payoutId: string,
    @Body() dto: ResolvePayoutDto,
  ) {
    if (!hasPermission(user, PERMISSIONS.finance.payouts_resolve)) throw new ForbiddenException('Permission finance.payouts.resolve requise.');
    return this.wallets.resolveManualPayout(payoutId, dto.succeeded, dto.reason, user.id);
  }

  @Get('admin/payout-reconciliation')
  async listPayoutReconciliation(@CurrentUser() user: RequestUser) {
    if (!hasPermission(user, PERMISSIONS.finance.payouts_view)) throw new ForbiddenException('Permission finance.payouts.view requise.');
    return this.wallets.listPayoutReconciliationBatches();
  }

  @Get('admin/payout-reconciliation/:id')
  async payoutReconciliationDetail(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    if (!hasPermission(user, PERMISSIONS.finance.payouts_view)) throw new ForbiddenException('Permission finance.payouts.view requise.');
    return this.wallets.payoutReconciliationBatchDetail(id);
  }

  @Post('admin/payout-reconciliation/import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  async importPayoutReconciliation(@CurrentUser() user: RequestUser, @Query('provider') provider: string, @UploadedFile() file?: {buffer:Buffer;originalname:string;size:number}) {
    if (!hasPermission(user, PERMISSIONS.finance.payouts_view)) throw new ForbiddenException('Permission finance.payouts.view requise.');
    if (!Object.values(PaymentProvider).includes(provider as PaymentProvider)) throw new BadRequestException('Opérateur invalide.');
    return this.wallets.importPayoutStatement(provider as PaymentProvider, file as any, user.id);
  }

}
