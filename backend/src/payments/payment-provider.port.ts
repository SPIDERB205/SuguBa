import { PaymentProvider } from '@prisma/client';

export type InitiateProviderPayment = {
  transactionId: string;
  orderId?: string;
  orderGroupId?: string;
  amount: number;
  currency: 'XOF';
  phone: string;
  callbackUrl: string;
};

export type ProviderCheckout = {
  providerReference: string;
  checkoutUrl?: string;
};

export type VerifiedPaymentEvent = {
  deduplicationKey: string;
  externalTransactionId: string;
  providerReference?: string;
  transactionId: string;
  amount: number;
  mobileMoneyFee: number;
  currency: 'XOF';
  paid: boolean;
};

export interface PaymentProviderAdapter {
  readonly provider: PaymentProvider;
  initiate(input: InitiateProviderPayment): Promise<ProviderCheckout>;
  verifyWebhook(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): Promise<VerifiedPaymentEvent>;
  refund(input: { externalTransactionId: string; amount: number; idempotencyKey: string }): Promise<{ externalRefundId: string }>;
  payout(input: { phone: string; amount: number; idempotencyKey: string }): Promise<{ externalPayoutId: string }>;
}

export const PAYMENT_ADAPTERS = Symbol('PAYMENT_ADAPTERS');
