-- Provider-agnostic cloud billing, payment verification, credit lots, and usage quotas.

ALTER TABLE workspace_subscriptions DROP COLUMN IF EXISTS stripe_customer_id;
--> statement-breakpoint
ALTER TABLE workspace_subscriptions DROP COLUMN IF EXISTS stripe_subscription_id;
--> statement-breakpoint
ALTER TABLE workspace_subscriptions ADD COLUMN IF NOT EXISTS billing_provider text NOT NULL DEFAULT 'none';
--> statement-breakpoint
ALTER TABLE workspace_subscriptions ADD COLUMN IF NOT EXISTS billing_interval text;
--> statement-breakpoint
ALTER TABLE workspace_subscriptions ADD COLUMN IF NOT EXISTS polar_customer_id text;
--> statement-breakpoint
ALTER TABLE workspace_subscriptions ADD COLUMN IF NOT EXISTS polar_subscription_id text;
--> statement-breakpoint
ALTER TABLE workspace_subscriptions ADD COLUMN IF NOT EXISTS pending_plan_tier text;
--> statement-breakpoint
ALTER TABLE workspace_subscriptions ADD COLUMN IF NOT EXISTS grace_period_ends_at timestamptz;
--> statement-breakpoint
ALTER TABLE workspace_subscriptions ADD COLUMN IF NOT EXISTS metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb;
--> statement-breakpoint
ALTER TABLE workspace_subscriptions ALTER COLUMN seat_limit DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE workspace_subscriptions ALTER COLUMN seat_limit DROP DEFAULT;
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS payment_intents (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  provider text NOT NULL,
  kind text NOT NULL,
  plan_tier text,
  billing_interval text,
  credit_pack integer,
  amount double precision NOT NULL,
  currency text NOT NULL,
  tx_ref text NOT NULL,
  idempotency_key text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  customer_email text,
  phone_number_encrypted text,
  phone_number_masked text,
  network text,
  country_code text,
  flutterwave_charge_type text,
  flutterwave_transaction_id text,
  polar_checkout_id text,
  authorization_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  verification_attempts integer NOT NULL DEFAULT 0,
  next_verify_at timestamptz,
  last_verified_at timestamptz,
  expires_at timestamptz,
  paid_at timestamptz,
  failure_code text,
  failure_message text,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS payment_intents_tx_ref_uidx ON payment_intents(tx_ref);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS payment_intents_idempotency_uidx ON payment_intents(idempotency_key);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS payment_intents_flw_tx_uidx ON payment_intents(flutterwave_transaction_id) WHERE flutterwave_transaction_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS payment_intents_workspace_status_idx ON payment_intents(workspace_id, status);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS payment_intents_reconcile_idx ON payment_intents(status, next_verify_at);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS payment_events (
  id uuid PRIMARY KEY,
  workspace_id uuid REFERENCES workspaces(id) ON DELETE CASCADE,
  payment_intent_id uuid REFERENCES payment_intents(id) ON DELETE SET NULL,
  provider text NOT NULL,
  external_event_id text,
  event_type text NOT NULL,
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS payment_events_provider_external_uidx ON payment_events(provider, external_event_id) WHERE external_event_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS payment_events_workspace_idx ON payment_events(workspace_id, created_at);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS ai_credit_lots (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  source_type text NOT NULL,
  credits_total integer NOT NULL,
  credits_remaining integer NOT NULL,
  grant_month text,
  expires_at timestamptz,
  payment_intent_id uuid REFERENCES payment_intents(id) ON DELETE SET NULL,
  exhausted_at timestamptz,
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ai_credit_lots_workspace_expiry_idx ON ai_credit_lots(workspace_id, expires_at);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS ai_credit_lots_payment_uidx ON ai_credit_lots(payment_intent_id) WHERE payment_intent_id IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS ai_credit_lots_workspace_month_uidx ON ai_credit_lots(workspace_id, source_type, grant_month);
--> statement-breakpoint

ALTER TABLE ai_credit_ledger DROP COLUMN IF EXISTS stripe_invoice_id;
--> statement-breakpoint
ALTER TABLE ai_credit_ledger ADD COLUMN IF NOT EXISTS credit_lot_id uuid REFERENCES ai_credit_lots(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE ai_credit_ledger ADD COLUMN IF NOT EXISTS payment_intent_id uuid REFERENCES payment_intents(id) ON DELETE SET NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS ai_credit_ledger_lot_idx ON ai_credit_ledger(credit_lot_id);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS workspace_usage_monthly (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  month text NOT NULL,
  conversations_started integer NOT NULL DEFAULT 0,
  over_quota_conversations integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS workspace_usage_monthly_workspace_month_uidx ON workspace_usage_monthly(workspace_id, month);
--> statement-breakpoint

-- Workspace-scoped RLS. Service reconciliation writes use the admin connection and bypass RLS.
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['payment_intents','payment_events','ai_credit_lots','workspace_usage_monthly'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', tbl || '_isolation', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (workspace_id = NULLIF(current_setting(''app.workspace_id'', true), '''')::uuid) WITH CHECK (workspace_id = NULLIF(current_setting(''app.workspace_id'', true), '''')::uuid)',
      tbl || '_isolation', tbl
    );
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO subiza_app', tbl);
  END LOOP;
END $$;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON workspace_subscriptions TO subiza_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ai_credit_ledger TO subiza_app;
