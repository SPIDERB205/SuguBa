CREATE TABLE "admin_mfa" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "secretEncrypted" TEXT,
    "pendingSecretEncrypted" TEXT,
    "pendingExpiresAt" TIMESTAMP(3),
    "enabledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "admin_mfa_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "admin_mfa_recovery_codes" (
    "id" TEXT NOT NULL,
    "mfaId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "admin_mfa_recovery_codes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "admin_mfa_userId_key" ON "admin_mfa"("userId");
CREATE UNIQUE INDEX "admin_mfa_recovery_codes_codeHash_key" ON "admin_mfa_recovery_codes"("codeHash");
CREATE INDEX "admin_mfa_recovery_codes_mfaId_usedAt_idx" ON "admin_mfa_recovery_codes"("mfaId", "usedAt");

ALTER TABLE "admin_mfa" ADD CONSTRAINT "admin_mfa_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "admin_mfa_recovery_codes" ADD CONSTRAINT "admin_mfa_recovery_codes_mfaId_fkey"
FOREIGN KEY ("mfaId") REFERENCES "admin_mfa"("id") ON DELETE CASCADE ON UPDATE CASCADE;
