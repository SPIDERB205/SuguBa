CREATE TABLE "admin_permission_audits" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "targetUserId" TEXT NOT NULL,
    "beforePermissions" JSONB NOT NULL,
    "afterPermissions" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "admin_permission_audits_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "admin_permission_audits_actorId_createdAt_idx"
    ON "admin_permission_audits"("actorId", "createdAt");

CREATE INDEX "admin_permission_audits_targetUserId_createdAt_idx"
    ON "admin_permission_audits"("targetUserId", "createdAt");

ALTER TABLE "admin_permission_audits"
    ADD CONSTRAINT "admin_permission_audits_actorId_fkey"
    FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "admin_permission_audits"
    ADD CONSTRAINT "admin_permission_audits_targetUserId_fkey"
    FOREIGN KEY ("targetUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
