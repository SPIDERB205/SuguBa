CREATE TABLE "platform_commission_settings" (
    "id" TEXT NOT NULL DEFAULT 'global',
    "rateBps" INTEGER NOT NULL DEFAULT 1500,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "platform_commission_settings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "platform_commission_settings_rate_check" CHECK ("rateBps" BETWEEN 0 AND 10000)
);

CREATE TABLE "platform_commission_rate_audits" (
    "id" TEXT NOT NULL,
    "previousRateBps" INTEGER NOT NULL,
    "newRateBps" INTEGER NOT NULL,
    "changedById" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "platform_commission_rate_audits_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "platform_commission_rate_audits_previous_check" CHECK ("previousRateBps" BETWEEN 0 AND 10000),
    CONSTRAINT "platform_commission_rate_audits_new_check" CHECK ("newRateBps" BETWEEN 0 AND 10000)
);

CREATE INDEX "platform_commission_rate_audits_createdAt_idx"
ON "platform_commission_rate_audits"("createdAt");
