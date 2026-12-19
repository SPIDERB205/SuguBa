CREATE TABLE "admin_security_audits" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "ipAddress" VARCHAR(45),
    "userAgent" VARCHAR(512),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "admin_security_audits_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "admin_security_audits_userId_createdAt_idx" ON "admin_security_audits"("userId", "createdAt");
CREATE INDEX "admin_security_audits_action_createdAt_idx" ON "admin_security_audits"("action", "createdAt");

ALTER TABLE "admin_security_audits" ADD CONSTRAINT "admin_security_audits_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
