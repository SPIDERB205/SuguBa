CREATE TABLE "cash_collection_adjustments" (
  "id" TEXT NOT NULL,
  "cashCollectionId" TEXT NOT NULL,
  "recordedById" TEXT NOT NULL,
  "amount" DECIMAL(14,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'XOF',
  "reason" TEXT NOT NULL,
  "reference" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "cash_collection_adjustments_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "cash_collection_adjustments_cashCollectionId_createdAt_idx"
  ON "cash_collection_adjustments"("cashCollectionId", "createdAt");
CREATE INDEX "cash_collection_adjustments_recordedById_createdAt_idx"
  ON "cash_collection_adjustments"("recordedById", "createdAt");

ALTER TABLE "cash_collection_adjustments"
  ADD CONSTRAINT "cash_collection_adjustments_cashCollectionId_fkey"
  FOREIGN KEY ("cashCollectionId") REFERENCES "cash_collections"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cash_collection_adjustments"
  ADD CONSTRAINT "cash_collection_adjustments_recordedById_fkey"
  FOREIGN KEY ("recordedById") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
