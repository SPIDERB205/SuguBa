DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "payment_reconciliation_lines"
    WHERE "paymentTransactionId" IS NOT NULL
    GROUP BY "paymentTransactionId"
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot add unique reconciliation payment link: duplicate paymentTransactionId values already exist.';
  END IF;
END $$;

CREATE UNIQUE INDEX "payment_reconciliation_lines_paymentTransactionId_key"
ON "payment_reconciliation_lines"("paymentTransactionId");
