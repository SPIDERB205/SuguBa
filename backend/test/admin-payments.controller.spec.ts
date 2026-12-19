import { ForbiddenException } from '@nestjs/common';
import { PaymentProvider, Role, WebhookEventStatus } from '@prisma/client';
import { AdminPaymentsController } from '../src/payments/admin-payments.controller';

describe('AdminPaymentsController provider supervision', () => {
  const prisma: any = {
    paymentWebhookEvent: { findMany: jest.fn() },
  };
  const payments: any = {};
  const controller = new AdminPaymentsController(payments, prisma, []);
  const admin = { id: 'admin-1', role: Role.ADMIN, permissions: ['finance.payments.view'] } as any;

  beforeEach(() => jest.clearAllMocks());

  it('reports all supported operators as not configured when no adapters are registered', async () => {
    prisma.paymentWebhookEvent.findMany.mockResolvedValue([]);
    const result = await controller.providers(admin);

    expect(result.providers).toHaveLength(3);
    expect(result.providers.map((item: any) => item.provider)).toEqual([
      PaymentProvider.ORANGE_MONEY,
      PaymentProvider.WAVE,
      PaymentProvider.MOOV_MONEY,
    ]);
    expect(result.providers.every((item: any) =>
      item.integrationStatus === 'NOT_CONFIGURED' && item.automaticPaymentsEnabled === false,
    )).toBe(true);
    expect(result.safety.credentialsExposed).toBe(false);
    expect(prisma.paymentWebhookEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({
      take: 30,
      orderBy: { receivedAt: 'desc' },
    }));
  });

  it('shows recent webhook health without exposing payloads', async () => {
    prisma.paymentWebhookEvent.findMany.mockResolvedValue([
      {
        id: 'event-1', provider: PaymentProvider.ORANGE_MONEY,
        status: WebhookEventStatus.PROCESSED,
        receivedAt: new Date('2026-12-14T10:00:00.000Z'),
        processedAt: new Date('2026-12-14T10:00:01.000Z'),
      },
    ]);
    const result = await controller.providers(admin);
    const orange = result.providers.find((item: any) => item.provider === PaymentProvider.ORANGE_MONEY);
    expect(orange).toBeDefined();
    if (!orange) throw new Error('Orange Money provider status missing.');

    expect(orange.latestEvents).toHaveLength(1);
    expect(orange.latestEvents[0].status).toBe(WebhookEventStatus.PROCESSED);
    expect(orange.latestEvents[0]).not.toHaveProperty('payloadHash');
  });

  it('restricts provider supervision to administrators', async () => {
    await expect(controller.providers({ id: 'customer-1', role: Role.CLIENT } as any))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.paymentWebhookEvent.findMany).not.toHaveBeenCalled();
  });
});
