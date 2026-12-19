-- Granular permissions for finance operations. Existing administrator grants remain unchanged;
-- only explicitly assigned users receive these additional capabilities.
INSERT INTO "permissions" ("code") VALUES
  ('finance.payments.view'),
  ('finance.payments.manage'),
  ('finance.reconciliation.view'),
  ('finance.reconciliation.import'),
  ('finance.reconciliation.resolve'),
  ('finance.expenses.view'),
  ('finance.expenses.create'),
  ('finance.expenses.submit'),
  ('finance.expenses.approve'),
  ('finance.expenses.reject'),
  ('finance.expenses.pay'),
  ('finance.periods.view'),
  ('finance.periods.create'),
  ('finance.periods.prepare'),
  ('finance.periods.approve'),
  ('finance.periods.lock'),
  ('finance.reporting.view'),
  ('finance.commission.manage'),
  ('finance.refunds.create'),
  ('finance.payouts.view'),
  ('finance.payouts.reconcile'),
  ('finance.payouts.review'),
  ('finance.payouts.resolve')
ON CONFLICT ("code") DO NOTHING;
