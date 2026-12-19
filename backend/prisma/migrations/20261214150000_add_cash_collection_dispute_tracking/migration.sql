ALTER TABLE "cash_collections"
  ADD COLUMN "disputedAt" TIMESTAMP(3),
  ADD COLUMN "disputedById" TEXT;

ALTER TABLE "cash_collections"
  ADD CONSTRAINT "cash_collections_disputedById_fkey"
  FOREIGN KEY ("disputedById") REFERENCES "users"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
