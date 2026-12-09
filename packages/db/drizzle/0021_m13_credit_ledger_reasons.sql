ALTER TABLE ai_credit_ledger DROP CONSTRAINT IF EXISTS ai_credit_ledger_reason_ck;
--> statement-breakpoint
ALTER TABLE ai_credit_ledger
  ADD CONSTRAINT ai_credit_ledger_reason_ck
  CHECK (reason IN ('monthly_grant', 'topup', 'usage', 'manual_grant', 'expiration', 'adjustment'));
