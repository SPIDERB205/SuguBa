CREATE TYPE "PayoutReconciliationLineStatus" AS ENUM ('MATCHED', 'AMOUNT_MISMATCH', 'MISSING_INTERNAL', 'DUPLICATE', 'NOT_SETTLED');

CREATE TABLE "payout_reconciliation_batches" (
  "id" TEXT NOT NULL,
  "provider" "PaymentProvider" NOT NULL,
  "fileName" TEXT NOT NULL,
  "fileHash" TEXT NOT NULL,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "periodEnd" TIMESTAMP(3) NOT NULL,
  "totalRows" INTEGER NOT NULL,
  "matchedRows" INTEGER NOT NULL DEFAULT 0,
  "exceptionRows" INTEGER NOT NULL DEFAULT 0,
  "totalAmount" DECIMAL(16,2) NOT NULL DEFAULT 0,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payout_reconciliation_batches_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "payout_reconciliation_lines" (
  "id" TEXT NOT NULL,
  "batchId" TEXT NOT NULL,
  "rowNumber" INTEGER NOT NULL,
  "providerReference" TEXT,
  "transactionDate" TIMESTAMP(3) NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'XOF',
  "providerStatus" TEXT NOT NULL,
  "phone" TEXT,
  "status" "PayoutReconciliationLineStatus" NOT NULL,
  "difference" DECIMAL(14,2),
  "merchantPayoutId" TEXT,
  "rawData" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payout_reconciliation_lines_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "payout_reconciliation_batches_provider_fileHash_key" ON "payout_reconciliation_batches"("provider", "fileHash");
CREATE INDEX "payout_reconciliation_batches_provider_createdAt_idx" ON "payout_reconciliation_batches"("provider", "createdAt");
CREATE INDEX "payout_reconciliation_batches_periodStart_periodEnd_idx" ON "payout_reconciliation_batches"("periodStart", "periodEnd");
CREATE UNIQUE INDEX "payout_reconciliation_lines_batchId_rowNumber_key" ON "payout_reconciliation_lines"("batchId", "rowNumber");
CREATE INDEX "payout_reconciliation_lines_batchId_status_idx" ON "payout_reconciliation_lines"("batchId", "status");
CREATE INDEX "payout_reconciliation_lines_providerReference_idx" ON "payout_reconciliation_lines"("providerReference");

ALTER TABLE "payout_reconciliation_batches" ADD CONSTRAINT "payout_reconciliation_batches_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payout_reconciliation_lines" ADD CONSTRAINT "payout_reconciliation_lines_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "payout_reconciliation_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payout_reconciliation_lines" ADD CONSTRAINT "payout_reconciliation_lines_merchantPayoutId_fkey" FOREIGN KEY ("merchantPayoutId") REFERENCES "merchant_payouts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
