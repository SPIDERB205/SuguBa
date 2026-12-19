import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { hasPermission, PERMISSIONS } from '../lib/permissions';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequestUser } from '../common/types/request-user.type';
import { FinanceClosingService } from './finance-closing.service';

@Controller('admin/finance/periods')
@UseGuards(JwtAuthGuard)
export class FinanceClosingController {
  constructor(private readonly closing: FinanceClosingService) {}
  private assertFinance(user: RequestUser, permission: string) { if (!hasPermission(user, permission)) throw new ForbiddenException(`Permission requise: ${permission}`); }
  @Get() list(@CurrentUser() user: RequestUser) { this.assertFinance(user, PERMISSIONS.finance.periods_view); return this.closing.list(); }
  @Post() create(@CurrentUser() user: RequestUser, @Body() body: { month?: string }) { this.assertFinance(user, PERMISSIONS.finance.periods_create); if (!body.month) throw new BadRequestException('Le mois est obligatoire.'); return this.closing.create(body.month, user); }
  @Get(':id/checklist') checklist(@CurrentUser() user: RequestUser, @Param('id') id: string) { this.assertFinance(user, PERMISSIONS.finance.periods_view); return this.closing.checklist(id); }
  @Get(':id') detail(@CurrentUser() user: RequestUser, @Param('id') id: string) { this.assertFinance(user, PERMISSIONS.finance.periods_view); return this.closing.detail(id); }
  @Post(':id/prepare') prepare(@CurrentUser() user: RequestUser, @Param('id') id: string) { this.assertFinance(user, PERMISSIONS.finance.periods_prepare); return this.closing.prepare(id, user); }
  @Post(':id/approve') approve(@CurrentUser() user: RequestUser, @Param('id') id: string) { this.assertFinance(user, PERMISSIONS.finance.periods_approve); return this.closing.approve(id, user); }
  @Post(':id/lock') lock(@CurrentUser() user: RequestUser, @Param('id') id: string) { this.assertFinance(user, PERMISSIONS.finance.periods_lock); return this.closing.lock(id, user); }
}
