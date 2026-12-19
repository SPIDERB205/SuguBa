CREATE TYPE "CashCollectionStatus" AS ENUM (
  'PENDING',
  'DECLARED',
  'VERIFIED',
  'PARTIAL',
  'DISPUTED',
  'REMITTED',
  'CANCELLED'
);

ALTER TYPE "LedgerEntryType" ADD VALUE 'CASH_COLLECTION';
ALTER TYPE "LedgerEntryType" ADD VALUE 'CASH_REMITTANCE';
ALTER TYPE "LedgerAccount" ADD VALUE 'DRIVER_CASH_HELD';

CREATE TABLE "cash_collections" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "driverId" TEXT NOT NULL,
  "expectedAmount" DECIMAL(14,2) NOT NULL,
  "collectedAmount" DECIMAL(14,2),
  "remittedAmount" DECIMAL(14,2),
  "currency" TEXT NOT NULL DEFAULT 'XOF',
  "status" "CashCollectionStatus" NOT NULL DEFAULT 'PENDING',
  "idempotencyKey" TEXT NOT NULL,
  "driverNote" TEXT,
  "discrepancyReason" TEXT,
  "declaredAt" TIMESTAMP(3),
  "verifiedAt" TIMESTAMP(3),
  "verifiedById" TEXT,
  "remittedAt" TIMESTAMP(3),
  "receivedById" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "cash_collections_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "ledger_entries" ADD COLUMN "cashCollectionId" TEXT;

CREATE UNIQUE INDEX "cash_collections_orderId_key" ON "cash_collections"("orderId");
CREATE UNIQUE INDEX "cash_collections_idempotencyKey_key" ON "cash_collections"("idempotencyKey");
CREATE INDEX "cash_collections_driverId_status_createdAt_idx" ON "cash_collections"("driverId", "status", "createdAt");
CREATE INDEX "cash_collections_status_declaredAt_idx" ON "cash_collections"("status", "declaredAt");
CREATE INDEX "cash_collections_status_remittedAt_idx" ON "cash_collections"("status", "remittedAt");
CREATE INDEX "ledger_entries_cashCollectionId_idx" ON "ledger_entries"("cashCollectionId");

ALTER TABLE "cash_collections"
  ADD CONSTRAINT "cash_collections_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_collections"
  ADD CONSTRAINT "cash_collections_driverId_fkey"
  FOREIGN KEY ("driverId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_collections"
  ADD CONSTRAINT "cash_collections_verifiedById_fkey"
  FOREIGN KEY ("verifiedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_collections"
  ADD CONSTRAINT "cash_collections_receivedById_fkey"
  FOREIGN KEY ("receivedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ledger_entries"
  ADD CONSTRAINT "ledger_entries_cashCollectionId_fkey"
  FOREIGN KEY ("cashCollectionId") REFERENCES "cash_collections"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
