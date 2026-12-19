import {
  BadRequestException, Controller, ForbiddenException, Get, Inject, Param,
  ParseUUIDPipe, Query, UseGuards,
} from '@nestjs/common';
import { PaymentProvider, PaymentTransactionStatus } from '@prisma/client';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { RequestUser } from '../common/types/request-user.type';
import { PrismaService } from '../prisma/prisma.service';
import { PAYMENT_ADAPTERS, PaymentProviderAdapter } from './payment-provider.port';
import { PaymentsService } from './payments.service';
import { hasPermission, PERMISSIONS } from '../lib/permissions';

const PROVIDERS: Array<{ provider: PaymentProvider; label: string; manualFallback: boolean }> = [
  { provider: PaymentProvider.ORANGE_MONEY, label: 'Orange Money', manualFallback: true },
  { provider: PaymentProvider.WAVE, label: 'Wave', manualFallback: false },
  { provider: PaymentProvider.MOOV_MONEY, label: 'Moov Money', manualFallback: true },
];

@Controller('admin/payments')
@UseGuards(JwtAuthGuard)
export class AdminPaymentsController {
  private readonly adapters: Map<PaymentProvider, PaymentProviderAdapter>;

  constructor(
    private readonly payments: PaymentsService,
    private readonly prisma: PrismaService,
    @Inject(PAYMENT_ADAPTERS) adapters: PaymentProviderAdapter[],
  ) {
    this.adapters = new Map(adapters.map((adapter) => [adapter.provider, adapter]));
  }

  private assertFinance(user: RequestUser, permission: string) {
    if (!hasPermission(user, permission)) throw new ForbiddenException(`Permission requise: ${permission}`);
  }

  @Get('providers')
  async providers(@CurrentUser() user: RequestUser) {
    this.assertFinance(user, PERMISSIONS.finance.payments_view);
    const events = await this.prisma.paymentWebhookEvent.findMany({
      orderBy: { receivedAt: 'desc' },
      take: 30,
      select: { id: true, provider: true, status: true, receivedAt: true, processedAt: true },
    });
    return {
      generatedAt: new Date().toISOString(),
      providers: PROVIDERS.map(({ provider, label, manualFallback }) => {
        const adapterAvailable = this.adapters.has(provider);
        const latestEvents = events.filter((event) => event.provider === provider).slice(0, 5);
        return {
          provider,
          label,
          integrationStatus: adapterAvailable ? 'ADAPTER_REGISTERED' : 'NOT_CONFIGURED',
          adapterAvailable,
          automaticPaymentsEnabled: adapterAvailable,
          environment: 'UNKNOWN',
          environmentLabel: 'Non renseigné',
          manualFallback,
          latestEvents,
        };
      }),
      safety: {
        credentialsExposed: false,
        environmentCanBeChangedHere: false,
        note: 'Le mode sandbox/production et les identifiants ne sont pas exposés dans cette vue. Aucun connecteur ne doit être activé sans documentation officielle, secrets sécurisés et tests de validation.',
      },
    };
  }

  @Get('dashboard')
  async dashboard(@CurrentUser() user: RequestUser, @Query('days') days?: string) {
    this.assertFinance(user, PERMISSIONS.finance.payments_view);
    const parsed = days === undefined ? 30 : Number(days);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 365) {
      throw new BadRequestException('La période doit être comprise entre 1 et 365 jours.');
    }
    return this.payments.getAdminDashboard(parsed);
  }

  @Get()
  async list(@CurrentUser() user: RequestUser, @Query() query: Record<string, string | undefined>) {
    this.assertFinance(user, PERMISSIONS.finance.payments_view);
    const page = query.page === undefined ? 1 : Number(query.page);
    const limit = query.limit === undefined ? 20 : Number(query.limit);
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new BadRequestException('Pagination invalide.');
    }
    if (query.status && !Object.values(PaymentTransactionStatus).includes(query.status as PaymentTransactionStatus)) {
      throw new BadRequestException('Statut de paiement invalide.');
    }
    if (query.provider && !Object.values(PaymentProvider).includes(query.provider as PaymentProvider)) {
      throw new BadRequestException('Opérateur de paiement invalide.');
    }
    const from = query.from ? new Date(query.from) : undefined;
    const to = query.to ? new Date(query.to) : undefined;
    if ((from && Number.isNaN(from.getTime())) || (to && Number.isNaN(to.getTime()))) {
      throw new BadRequestException('Période de dates invalide.');
    }
    if (from && to && from > to) throw new BadRequestException('La date de début doit précéder la date de fin.');
    return this.payments.listAdminTransactions({
      page, limit,
      status: query.status as PaymentTransactionStatus | undefined,
      provider: query.provider as PaymentProvider | undefined,
      from, to, search: query.search?.trim().slice(0, 100) || undefined,
    });
  }

  @Get(':id')
  async detail(@CurrentUser() user: RequestUser, @Param('id', ParseUUIDPipe) id: string) {
    this.assertFinance(user, PERMISSIONS.finance.payments_view);
    return this.payments.getAdminTransaction(id);
  }
}
