ALTER TABLE "order_groups" ADD COLUMN "requestHash" TEXT NOT NULL DEFAULT '';
ALTER TABLE "promotion_usages" ALTER COLUMN "orderId" DROP NOT NULL;
ALTER TABLE "promotion_usages" ADD COLUMN "orderGroupId" TEXT;
CREATE UNIQUE INDEX "promotion_usages_orderGroupId_key" ON "promotion_usages"("orderGroupId");
ALTER TABLE "promotion_usages"
  ADD CONSTRAINT "promotion_usages_orderGroupId_fkey"
  FOREIGN KEY ("orderGroupId") REFERENCES "order_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
