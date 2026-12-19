CREATE TABLE "payment_reconciliation_decisions" (
  "id" TEXT NOT NULL,
  "lineId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "decision" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "previousStatus" "ReconciliationLineStatus" NOT NULL,
  "paymentTransactionId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_reconciliation_decisions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "payment_reconciliation_decisions_lineId_createdAt_idx" ON "payment_reconciliation_decisions"("lineId", "createdAt");
CREATE INDEX "payment_reconciliation_decisions_actorId_createdAt_idx" ON "payment_reconciliation_decisions"("actorId", "createdAt");
ALTER TABLE "payment_reconciliation_decisions" ADD CONSTRAINT "payment_reconciliation_decisions_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "payment_reconciliation_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_reconciliation_decisions" ADD CONSTRAINT "payment_reconciliation_decisions_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
