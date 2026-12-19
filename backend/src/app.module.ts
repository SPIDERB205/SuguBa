import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { ShopsModule } from './shops/shops.module';
import { ProductsModule } from './products/products.module';
import { CatalogModule } from './catalog/catalog.module';
import { OrdersModule } from './orders/orders.module';
import { MerchantOnboardingModule } from './merchant-onboarding/merchant-onboarding.module';
import { UsersModule } from './users/users.module';
import { RolesGuard } from './common/guards/roles.guard';
import { CategoriesModule } from './categories/categories.module';
import { ShopCategoriesModule } from './shop-categories/shop-categories.module';
import { UploadsModule } from './uploads/uploads.module';
import { FavoritesModule } from './favorites/favorites.module';
import { ConversationsModule } from './conversations/conversations.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { PaymentsModule } from './payments/payments.module';
import { DeliveryModule } from './delivery/delivery.module';
import { ReportingModule } from './reporting/reporting.module';
import { WalletsModule } from './wallets/wallets.module';
import { RefundsModule } from './refunds/refunds.module';
import { PaymentInstructionsModule } from './payment-instructions/payment-instructions.module';
import { DriversModule } from './drivers/drivers.module';
import { ClaimsModule } from './claims/claims.module';
import { ExpensesModule } from './expenses/expenses.module';
import { FinanceClosingModule } from './finance-closing/finance-closing.module';
import { PaymentReconciliationModule } from './payment-reconciliation/payment-reconciliation.module';
import { NotificationSettingsModule } from './notification-settings/notification-settings.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PromotionsModule } from './promotions/promotions.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    AuthModule,
    ShopsModule,
    ProductsModule,
    CatalogModule,
    OrdersModule,
    MerchantOnboardingModule,
    UsersModule,
    CategoriesModule,
    ShopCategoriesModule,
    UploadsModule,
    FavoritesModule,
    ConversationsModule,
    AnalyticsModule,
    PaymentsModule,
    DeliveryModule,
    ReportingModule,
    WalletsModule,
    RefundsModule,
    PaymentInstructionsModule,
    DriversModule,
    ClaimsModule,
    ExpensesModule,
    FinanceClosingModule,
    PaymentReconciliationModule,
    NotificationSettingsModule,
    NotificationsModule,
    PromotionsModule,
  ],
  controllers: [],
  providers: [RolesGuard],
})
export class AppModule {}
