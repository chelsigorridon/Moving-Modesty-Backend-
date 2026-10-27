import "server-only";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { DiscountValidationError, type DiscountSnapshot } from "./discount-input";
import { requireDatabase } from "./db";

type Database = Pick<ReturnType<typeof requireDatabase>, "execute">;
export const discountCustomerEmail = z.string().trim().toLowerCase().email().max(254);
export function normalizeDiscountEmail(value: unknown) {
  const parsed = discountCustomerEmail.safeParse(value);
  if (!parsed.success) throw new DiscountValidationError("Enter your checkout email before applying a discount.");
  return parsed.data;
}
type ClaimOrder = { id: string; email: string; snapshot: DiscountSnapshot | null };
async function readOrder(database: Database, orderId: string): Promise<ClaimOrder> {
  const result = await database.execute(sql`select o.id,coalesce(o.customer_snapshot->>'email',c.email) as email,o.discount_snapshot as snapshot
    from orders o join customers c on c.id=o.customer_id where o.id=${orderId}`);
  const order = result.rows[0] as unknown as ClaimOrder | undefined;
  if (!order) throw new DiscountValidationError("The checkout could not be verified.");
  return { ...order, email: normalizeDiscountEmail(order.email) };
}
async function lockEmail(database: Database, email: string) {
  await database.execute(sql`select pg_advisory_xact_lock(hashtextextended(${"discount-customer:" + email},0))`);
}
// The owner confirmed this closed historical set in scripts/archive-test-orders.mjs.
// Archive status alone (or a generic "test" note) must never exempt a real sale.
// Read-only classification: retain the original order/payment/audit records.
const confirmedArchivedTest = sql`(o.archived_at is not null
  and coalesce(o.archive_reason,'')=${"Owner confirmed all six existing orders were tests on 2026-10-06."}
  and o.created_at<${"2026-10-06T00:00:00Z"}::timestamptz
  and o.order_number in (${sql.join([
    "MM-20261005-D69A34", "MM-20261002-F6586B", "MM-20260929-E2EF8B",
    "MM-20260929-19E27B", "MM-20260929-133717", "MM-20260929-47BC44",
  ].map(reference => sql`${reference}`), sql`, `)}))`;
export async function assertCustomerDiscountEligible(database: Database, input: {email: string; snapshot: DiscountSnapshot; orderId?: string}) {
  const email = normalizeDiscountEmail(input.email), snapshot = input.snapshot;
  const excluded = input.orderId || "00000000-0000-0000-0000-000000000000";
  const code = snapshot.code.trim().toUpperCase();
  const used = await database.execute(sql`select o.id from orders o join customers c on c.id=o.customer_id
    where lower(btrim(coalesce(o.customer_snapshot->>'email',c.email)))=${email} and o.id<>${excluded}
    and o.payment_status in ('paid','refunded') and o.discount_amount>0
    and (o.discount_snapshot->>'id'=${snapshot.id} or upper(btrim(o.discount_snapshot->>'code'))=${code}) limit 1`);
  if (used.rows.length) throw new DiscountValidationError("You have already used this discount. Each code can be used once per customer.");
  const claims = await database.execute(sql`select state from discount_customer_claims
    where email_key=${email} and (state='consumed' or (state='reserved' and expires_at>now())) and order_id<>${excluded}
    and (discount_id=${snapshot.id} or code=${code}) limit 1`);
  if (claims.rows.length) throw new DiscountValidationError(claims.rows[0].state === "consumed"
    ? "You have already used this discount. Each code can be used once per customer."
    : "This discount is already being used in another payment. Return to that checkout or cancel its payment first.");
  if (snapshot.firstPurchaseOnly) {
    const past = await database.execute(sql`select o.id from orders o join customers c on c.id=o.customer_id
      where lower(btrim(coalesce(o.customer_snapshot->>'email',c.email)))=${email} and o.id<>${excluded}
      and o.payment_status in ('paid','refunded') and not ${confirmedArchivedTest} limit 1`);
    if (past.rows.length) throw new DiscountValidationError("This discount is for your first purchase only.");
    const first = await database.execute(sql`select id from discount_customer_claims where email_key=${email}
      and first_purchase_only and (state='consumed' or (state='reserved' and expires_at>now())) and order_id<>${excluded} limit 1`);
    if (first.rows.length) throw new DiscountValidationError("Your first-purchase discount is already used or reserved in another checkout.");
  }
}

// Call only within the same transaction that creates the submitted payment.
// Reserve at payment start, not merely because a customer applies a code.
export async function reserveOrderDiscount(database: Database, orderId: string) {
  const order = await readOrder(database, orderId);
  await lockEmail(database, order.email);
  // Match the existing stock reservation window. Expiry never restores a used
  // code. A late provider confirmation is checked again and held for review if
  // another checkout has since claimed/redeemed it.
  await database.execute(sql`update discount_customer_claims c set state='released',updated_at=now()
    where c.email_key=${order.email} and c.state='reserved' and c.expires_at<=now()
    and not exists(select 1 from orders o where o.id=c.order_id and o.payment_status in ('paid','refunded'))`);
  const competingFirst = await database.execute(sql`select id from discount_customer_claims where email_key=${order.email}
    and first_purchase_only and state='reserved' and order_id<>${orderId} limit 1`);
  if (competingFirst.rows.length) throw new DiscountValidationError("Finish or cancel your existing first-purchase payment before starting another.");
  if (!order.snapshot) return;
  await assertCustomerDiscountEligible(database, {email:order.email,snapshot:order.snapshot,orderId});
  if (order.snapshot.firstPurchaseOnly) {
    const pending = await database.execute(sql`select p.id from payments p join orders o on o.id=p.order_id join customers c on c.id=o.customer_id
      where lower(btrim(coalesce(o.customer_snapshot->>'email',c.email)))=${order.email}
      and o.id<>${orderId} and p.status='pending' and p.updated_at>now()-interval '30 minutes' limit 1`);
    if (pending.rows.length) throw new DiscountValidationError("Finish or cancel your existing payment before using a first-purchase discount.");
  }
  const inserted = await database.execute(sql`insert into discount_customer_claims(discount_id,email_key,code,order_id,state,first_purchase_only)
    values(${order.snapshot.id},${order.email},${order.snapshot.code.trim().toUpperCase()},${orderId},'reserved',${Boolean(order.snapshot.firstPurchaseOnly)})
    on conflict do nothing returning id`);
  if (!inserted.rows.length) {
    const own = await database.execute(sql`select state from discount_customer_claims where order_id=${orderId} and email_key=${order.email}`);
    if (!own.rows.length) throw new DiscountValidationError("This discount is already used or reserved in another checkout.");
    if (own.rows[0].state !== "consumed") await database.execute(sql`update discount_customer_claims set state='reserved',expires_at=now()+interval '30 minutes',updated_at=now() where order_id=${orderId} and state<>'consumed'`);
  }
}
export async function releaseOrderDiscount(database: Database, orderId: string) {
  const order = await readOrder(database, orderId);
  await lockEmail(database, order.email);
  await database.execute(sql`update discount_customer_claims set state='released',updated_at=now() where order_id=${orderId} and state='reserved'`);
}

// Only after a verified provider notification. Browser return URLs never consume.
// Keep verified payment truth if an old/cancelled checkout pays unexpectedly:
// flag review instead of allocating stock or triggering automatic fulfilment.
export async function settleOrderDiscount(database: Database, orderId: string, paid: boolean): Promise<string | null> {
  if (!paid) { await releaseOrderDiscount(database, orderId); return null; }
  const order = await readOrder(database, orderId);
  await lockEmail(database, order.email);
  if (!order.snapshot) return null;
  try { await reserveOrderDiscount(database, orderId); }
  catch (error) {
    if (!(error instanceof DiscountValidationError)) throw error;
    return "DISCOUNT_REVIEW: Payment received; discount eligibility needs manual review. " + error.message;
  }
  await database.execute(sql`update discount_customer_claims set state='consumed',updated_at=now() where order_id=${orderId} and state='reserved'`);
  return null;
}
