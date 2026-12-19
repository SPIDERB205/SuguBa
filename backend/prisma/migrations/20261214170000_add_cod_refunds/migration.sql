-- Dedicated COD cash refunds; Mobile Money PaymentRefund remains unchanged.
CREATE TABLE "cod_refunds" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "productAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "deliveryAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "platformProductAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "merchantProductAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "merchantDeliveryAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL DEFAULT 'XOF',
  "reference" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "recordedById" TEXT NOT NULL,
  "confirmedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "cod_refunds_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "ledger_entries" ADD COLUMN "codRefundId" TEXT;
CREATE UNIQUE INDEX "cod_refunds_idempotencyKey_key" ON "cod_refunds"("idempotencyKey");
CREATE INDEX "cod_refunds_orderId_confirmedAt_idx" ON "cod_refunds"("orderId", "confirmedAt");
CREATE INDEX "ledger_entries_codRefundId_idx" ON "ledger_entries"("codRefundId");
ALTER TABLE "cod_refunds" ADD CONSTRAINT "cod_refunds_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cod_refunds" ADD CONSTRAINT "cod_refunds_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_codRefundId_fkey" FOREIGN KEY ("codRefundId") REFERENCES "cod_refunds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
