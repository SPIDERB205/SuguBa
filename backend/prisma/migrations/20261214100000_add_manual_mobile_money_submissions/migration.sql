-- Manual Mobile Money proof submissions (Orange Money and Moov Money).
CREATE TYPE "ManualPaymentStatus" AS ENUM ('PENDING_REVIEW', 'APPROVED', 'REJECTED', 'CANCELLED');

CREATE TABLE "manual_payment_submissions" (
  "id" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "orderGroupId" TEXT,
  "orderId" TEXT,
  "provider" "PaymentProvider" NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'XOF',
  "payerPhone" TEXT NOT NULL,
  "transactionReference" TEXT NOT NULL,
  "proofStorageKey" TEXT NOT NULL,
  "status" "ManualPaymentStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
  "idempotencyKey" TEXT NOT NULL,
  "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reviewedAt" TIMESTAMP(3),
  "reviewedById" TEXT,
  "rejectionReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "manual_payment_submissions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "manual_payment_submissions_target_check"
    CHECK ((("orderGroupId" IS NOT NULL)::int + ("orderId" IS NOT NULL)::int) = 1),
  CONSTRAINT "manual_payment_submissions_amount_check" CHECK ("amount" > 0),
  CONSTRAINT "manual_payment_submissions_reference_check" CHECK (length(trim("transactionReference")) > 0),
  CONSTRAINT "manual_payment_submissions_phone_check" CHECK (length(trim("payerPhone")) > 0),
  CONSTRAINT "manual_payment_submissions_proof_check" CHECK (length(trim("proofStorageKey")) > 0)
);

CREATE UNIQUE INDEX "manual_payment_submissions_idempotencyKey_key"
  ON "manual_payment_submissions"("idempotencyKey");
CREATE UNIQUE INDEX "manual_payment_submissions_provider_transactionReference_key"
  ON "manual_payment_submissions"("provider", "transactionReference");
CREATE INDEX "manual_payment_submissions_customerId_createdAt_idx"
  ON "manual_payment_submissions"("customerId", "createdAt");
CREATE INDEX "manual_payment_submissions_status_submittedAt_idx"
  ON "manual_payment_submissions"("status", "submittedAt");
CREATE INDEX "manual_payment_submissions_orderGroupId_status_idx"
  ON "manual_payment_submissions"("orderGroupId", "status");
CREATE INDEX "manual_payment_submissions_orderId_status_idx"
  ON "manual_payment_submissions"("orderId", "status");

ALTER TABLE "manual_payment_submissions"
  ADD CONSTRAINT "manual_payment_submissions_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "manual_payment_submissions"
  ADD CONSTRAINT "manual_payment_submissions_reviewerId_fkey"
  FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "manual_payment_submissions"
  ADD CONSTRAINT "manual_payment_submissions_orderGroupId_fkey"
  FOREIGN KEY ("orderGroupId") REFERENCES "order_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "manual_payment_submissions"
  ADD CONSTRAINT "manual_payment_submissions_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
