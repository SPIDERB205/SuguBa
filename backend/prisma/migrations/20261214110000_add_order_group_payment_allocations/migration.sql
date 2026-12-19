-- Allow a single provider transaction to pay an entire multi-shop OrderGroup.
-- Historical order-level transactions remain valid and keep their orderId.
ALTER TABLE "payment_transactions" ALTER COLUMN "orderId" DROP NOT NULL;
ALTER TABLE "payment_transactions" ADD COLUMN "orderGroupId" TEXT;

CREATE INDEX "payment_transactions_orderGroupId_status_idx"
  ON "payment_transactions"("orderGroupId", "status");

ALTER TABLE "payment_transactions"
  ADD CONSTRAINT "payment_transactions_orderGroupId_fkey"
  FOREIGN KEY ("orderGroupId") REFERENCES "order_groups"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "payment_allocations" (
  "id" TEXT NOT NULL,
  "paymentTransactionId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'XOF',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_allocations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_allocations_amount_positive_check" CHECK ("amount" > 0)
);

CREATE UNIQUE INDEX "payment_allocations_paymentTransactionId_orderId_key"
  ON "payment_allocations"("paymentTransactionId", "orderId");
CREATE INDEX "payment_allocations_orderId_idx"
  ON "payment_allocations"("orderId");

ALTER TABLE "payment_allocations"
  ADD CONSTRAINT "payment_allocations_paymentTransactionId_fkey"
  FOREIGN KEY ("paymentTransactionId") REFERENCES "payment_transactions"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_allocations"
  ADD CONSTRAINT "payment_allocations_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "orders"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- A payment targets exactly one entity: an individual order or its parent group.
ALTER TABLE "payment_transactions"
  ADD CONSTRAINT "payment_transactions_exactly_one_target_check"
  CHECK (("orderId" IS NOT NULL) <> ("orderGroupId" IS NOT NULL));

-- An order-level transaction cannot also use group allocations. Group allocations
-- are validated against the parent total and its child orders by the service.
