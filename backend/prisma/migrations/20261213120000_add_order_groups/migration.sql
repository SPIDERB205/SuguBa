CREATE TYPE "OrderGroupStatus" AS ENUM ('PENDING', 'COMPLETED', 'CANCELLED');

CREATE TABLE "order_groups" (
  "id" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "status" "OrderGroupStatus" NOT NULL DEFAULT 'PENDING',
  "paymentMethod" "PaymentMethod" NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'XOF',
  "subtotalProducts" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "discountAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "deliveryFee" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "totalAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "order_groups_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "order_groups_idempotencyKey_key" ON "order_groups"("idempotencyKey");
CREATE INDEX "order_groups_customerId_createdAt_idx" ON "order_groups"("customerId", "createdAt");
CREATE INDEX "order_groups_status_createdAt_idx" ON "order_groups"("status", "createdAt");

ALTER TABLE "order_groups"
  ADD CONSTRAINT "order_groups_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "orders" ADD COLUMN "orderGroupId" TEXT;
CREATE INDEX "orders_orderGroupId_idx" ON "orders"("orderGroupId");
ALTER TABLE "orders"
  ADD CONSTRAINT "orders_orderGroupId_fkey"
  FOREIGN KEY ("orderGroupId") REFERENCES "order_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
