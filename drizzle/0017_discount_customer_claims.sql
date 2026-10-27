ALTER TABLE discounts ADD COLUMN first_purchase_only boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE discounts ADD COLUMN newsletter_only boolean NOT NULL DEFAULT false;
--> statement-breakpoint
CREATE TABLE discount_customer_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  discount_id uuid NOT NULL REFERENCES discounts(id),
  email_key text NOT NULL,
  code text NOT NULL,
  order_id uuid NOT NULL REFERENCES orders(id),
  state text NOT NULL CONSTRAINT discount_customer_state CHECK (state IN ('reserved', 'consumed', 'released')),
  first_purchase_only boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '30 minutes'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX discount_customer_order_idx ON discount_customer_claims(order_id);
--> statement-breakpoint
CREATE UNIQUE INDEX discount_customer_active_id ON discount_customer_claims(discount_id,email_key) WHERE state <> 'released';
--> statement-breakpoint
CREATE UNIQUE INDEX discount_customer_active_code ON discount_customer_claims(code,email_key) WHERE state <> 'released';
--> statement-breakpoint
CREATE UNIQUE INDEX discount_customer_first_purchase ON discount_customer_claims(email_key) WHERE first_purchase_only AND state <> 'released';
--> statement-breakpoint
-- Keep all historic orders intact; seed one durable redemption per identity.
-- Duplicate legacy uses are retained in order/payment history, not reissued.
INSERT INTO discount_customer_claims(discount_id,email_key,code,order_id,state)
SELECT d.id,lower(btrim(coalesce(o.customer_snapshot->>'email',c.email))),upper(btrim(o.discount_snapshot->>'code')),o.id,'consumed'
FROM orders o JOIN customers c ON c.id=o.customer_id JOIN discounts d ON d.id::text=o.discount_snapshot->>'id'
WHERE o.payment_status IN ('paid','refunded') AND o.discount_amount > 0
  AND coalesce(o.customer_snapshot->>'email',c.email) IS NOT NULL
  AND coalesce(o.discount_snapshot->>'code','') <> ''
ORDER BY o.created_at,o.id
ON CONFLICT DO NOTHING;
