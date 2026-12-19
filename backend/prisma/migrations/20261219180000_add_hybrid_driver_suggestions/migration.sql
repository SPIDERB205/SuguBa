ALTER TABLE "orders"
  ADD COLUMN "suggestedDriverId" TEXT,
  ADD COLUMN "driverSuggestionReason" TEXT,
  ADD COLUMN "driverSuggestedAt" TIMESTAMP(3);

CREATE INDEX "orders_suggestedDriverId_idx" ON "orders"("suggestedDriverId");

ALTER TABLE "orders"
  ADD CONSTRAINT "orders_suggestedDriverId_fkey"
  FOREIGN KEY ("suggestedDriverId") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
