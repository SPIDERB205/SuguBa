-- Add multiple shop banners and structured weekly opening hours.
ALTER TABLE "shops"
  ADD COLUMN "bannerUrls" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "weeklyHours" JSONB;

-- Preserve existing single-banner images during the transition.
UPDATE "shops"
SET "bannerUrls" = ARRAY["bannerUrl"]
WHERE "bannerUrl" IS NOT NULL AND "bannerUrl" <> '';
