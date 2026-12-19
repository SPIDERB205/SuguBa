CREATE TYPE "PromotionDiscountType" AS ENUM ('PERCENTAGE', 'FIXED');
CREATE TYPE "PromotionScope" AS ENUM ('PLATFORM', 'SHOP');
CREATE TYPE "PromotionStatus" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED', 'ARCHIVED');

CREATE TABLE "promotions" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "code" TEXT,
  "discountType" "PromotionDiscountType" NOT NULL,
  "discountValue" DECIMAL(12,2) NOT NULL,
  "scope" "PromotionScope" NOT NULL DEFAULT 'PLATFORM',
  "status" "PromotionStatus" NOT NULL DEFAULT 'DRAFT',
  "shopId" TEXT,
  "productIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "minOrderAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "maxDiscountAmount" DECIMAL(14,2),
  "usageLimit" INTEGER,
  "usagePerCustomer" INTEGER,
  "usageCount" INTEGER NOT NULL DEFAULT 0,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "promotions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "promotions_code_key" ON "promotions"("code");
CREATE INDEX "promotions_scope_status_startsAt_endsAt_idx" ON "promotions"("scope","status","startsAt","endsAt");
CREATE INDEX "promotions_shopId_status_idx" ON "promotions"("shopId","status");
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "promotions" ADD CONSTRAINT "promotions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "promotion_usages" (
  "id" TEXT NOT NULL,
  "promotionId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "codeSnapshot" TEXT,
  "discountAmount" DECIMAL(14,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "promotion_usages_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "promotion_usages_orderId_key" ON "promotion_usages"("orderId");
CREATE INDEX "promotion_usages_promotionId_customerId_idx" ON "promotion_usages"("promotionId","customerId");
CREATE INDEX "promotion_usages_customerId_createdAt_idx" ON "promotion_usages"("customerId","createdAt");
ALTER TABLE "promotion_usages" ADD CONSTRAINT "promotion_usages_promotionId_fkey" FOREIGN KEY ("promotionId") REFERENCES "promotions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "promotion_usages" ADD CONSTRAINT "promotion_usages_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
