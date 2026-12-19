import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequestUser } from '../common/types/request-user.type';
import { PrismaService } from '../prisma/prisma.service';
import { assertShopPermission, hasPermission, PERMISSIONS } from '../lib/permissions';
import { ReportingService } from './reporting.service';

@Controller()
@UseGuards(JwtAuthGuard)
export class ReportingController {
  constructor(private readonly reports: ReportingService, private readonly prisma: PrismaService) {}

  @Get('merchant/:shopId/wallet')
  async merchantWallet(@CurrentUser() user: RequestUser, @Param('shopId') shopId: string) {
    await assertShopPermission(this.prisma, user, shopId, PERMISSIONS.shops.view_shop);
    return this.reports.merchantWallet(shopId);
  }

  @Get('merchant/:shopId/ledger')
  async merchantLedger(
    @CurrentUser() user: RequestUser,
    @Param('shopId') shopId: string,
    @Query('page') page = '1',
    @Query('limit') limit = '50',
  ) {
    await assertShopPermission(this.prisma, user, shopId, PERMISSIONS.shops.view_shop);
    return this.reports.merchantLedger(shopId, Math.max(1, Number(page)), Math.min(100, Math.max(1, Number(limit))));
  }

  @Get('merchant/:shopId/sales/summary')
  async merchantSummary(@CurrentUser() user: RequestUser, @Param('shopId') shopId: string) {
    await assertShopPermission(this.prisma, user, shopId, PERMISSIONS.shops.view_shop);
    return this.reports.merchantSalesSummary(shopId);
  }

  private assertFinance(user: RequestUser, permission: string) {
    if (!hasPermission(user, permission)) throw new ForbiddenException(`Permission requise: ${permission}`);
  }

  private pagination(page?: string, limit?: string) {
    const parsedPage = page === undefined ? 1 : Number(page);
    const parsedLimit = limit === undefined ? 20 : Number(limit);
    if (!Number.isInteger(parsedPage) || parsedPage < 1 || !Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
      throw new BadRequestException('Pagination invalide.');
    }
    return { page: parsedPage, limit: parsedLimit };
  }

  @Get('admin/finance/summary')
  async adminSummary(@CurrentUser() user: RequestUser, @Query('days') days = '365') {
    this.assertFinance(user, PERMISSIONS.finance.reporting_view);
    const parsed = Number(days);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 3650) throw new BadRequestException('Période invalide.');
    return this.reports.adminFinanceSummary(parsed);
  }

  @Get('admin/finance/commission-rate')
  async commissionRate(@CurrentUser() user: RequestUser) {
    this.assertFinance(user, PERMISSIONS.finance.reporting_view);
    return this.reports.getCommissionRate();
  }

  @Post('admin/finance/commission-rate')
  async updateCommissionRate(
    @CurrentUser() user: RequestUser,
    @Body() body: { rateBps?: number; reason?: string },
  ) {
    this.assertFinance(user, PERMISSIONS.finance.commission_manage);
    if (typeof body?.rateBps !== 'number' || !Number.isInteger(body.rateBps) || body.rateBps < 0 || body.rateBps > 10000 || (body.reason !== undefined && typeof body.reason !== 'string')) {
      throw new BadRequestException('Paramètres du taux invalides.');
    }
    return this.reports.updateCommissionRate(body.rateBps, user.id, body.reason);
  }

  @Get('admin/finance/commissions')
  async adminCommissions(@CurrentUser() user: RequestUser, @Query('page') page?: string, @Query('limit') limit?: string, @Query('status') status?: string) {
    this.assertFinance(user, PERMISSIONS.finance.reporting_view);
    if (status && !['HELD', 'EARNED', 'CANCELLED', 'ADJUSTED'].includes(status)) throw new BadRequestException('Statut de commission invalide.');
    const p = this.pagination(page, limit);
    return this.reports.adminFinanceCommissions(p.page, p.limit, status);
  }

  @Get('admin/finance/balances')
  async adminBalances(@CurrentUser() user: RequestUser, @Query('page') page?: string, @Query('limit') limit?: string, @Query('search') search?: string) {
    this.assertFinance(user, PERMISSIONS.finance.reporting_view);
    const p = this.pagination(page, limit);
    return this.reports.adminFinanceBalances(p.page, p.limit, search?.trim().slice(0, 100) ?? '');
  }

  @Get('admin/finance/ledger')
  async adminLedger(@CurrentUser() user: RequestUser, @Query('page') page?: string, @Query('limit') limit?: string, @Query('account') account?: string) {
    this.assertFinance(user, PERMISSIONS.finance.reporting_view);
    const allowed = ['MOBILE_MONEY_CLEARING', 'MERCHANT_PENDING', 'MERCHANT_AVAILABLE', 'PLATFORM_PENDING', 'PLATFORM_EARNED', 'PAYMENT_FEES', 'CUSTOMER_REFUND', 'PAYOUT_CLEARING', 'OPERATING_EXPENSE', 'CASH_BANK'];
    if (account && !allowed.includes(account)) throw new BadRequestException('Compte comptable invalide.');
    const p = this.pagination(page, limit);
    return this.reports.adminFinanceLedger(p.page, p.limit, account);
  }
}
