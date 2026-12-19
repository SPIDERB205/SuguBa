import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module';
import { PaymentsController } from './payments.controller';
import { AdminPaymentsController } from './admin-payments.controller';
import { PaymentWebhookController } from './payment-webhook.controller';
import { ManualPaymentsController } from './manual-payments.controller';
import { PaymentsService } from './payments.service';
import { ManualPaymentsService } from './manual-payments.service';
import { PAYMENT_ADAPTERS } from './payment-provider.port';

@Module({
  imports: [OrdersModule],
  controllers: [PaymentsController, AdminPaymentsController, PaymentWebhookController, ManualPaymentsController],
  providers: [
    PaymentsService,
    ManualPaymentsService,
    // Provider adapters are intentionally not enabled for manual proof verification.
    { provide: PAYMENT_ADAPTERS, useValue: [] },
  ],
  exports: [PaymentsService, ManualPaymentsService, PAYMENT_ADAPTERS],
})
export class PaymentsModule {}
