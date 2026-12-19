ALTER TABLE "order_groups"
  ADD COLUMN "deliveryAddress" TEXT,
  ADD COLUMN "deliveryNeighborhood" TEXT,
  ADD COLUMN "deliveryLatitude" DOUBLE PRECISION,
  ADD COLUMN "deliveryLongitude" DOUBLE PRECISION;

ALTER TABLE "orders"
  ADD COLUMN "deliveryAddress" TEXT,
  ADD COLUMN "deliveryNeighborhood" TEXT,
  ADD COLUMN "deliveryLatitude" DOUBLE PRECISION,
  ADD COLUMN "deliveryLongitude" DOUBLE PRECISION;

ALTER TABLE "orders"
  ADD CONSTRAINT "orders_deliveryLatitude_range"
    CHECK ("deliveryLatitude" IS NULL OR ("deliveryLatitude" >= -90 AND "deliveryLatitude" <= 90)),
  ADD CONSTRAINT "orders_deliveryLongitude_range"
    CHECK ("deliveryLongitude" IS NULL OR ("deliveryLongitude" >= -180 AND "deliveryLongitude" <= 180));

ALTER TABLE "order_groups"
  ADD CONSTRAINT "order_groups_deliveryLatitude_range"
    CHECK ("deliveryLatitude" IS NULL OR ("deliveryLatitude" >= -90 AND "deliveryLatitude" <= 90)),
  ADD CONSTRAINT "order_groups_deliveryLongitude_range"
    CHECK ("deliveryLongitude" IS NULL OR ("deliveryLongitude" >= -180 AND "deliveryLongitude" <= 180));
