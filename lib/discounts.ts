import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { requireDatabase } from "./db";
import { discounts, discountHistory, products, productVariants } from "./db/schema";
import { discountCodeSchema, discountSaveSchema, discountSaving, DiscountConflictError, DiscountValidationError,
  type DiscountSaveInput, type DiscountSnapshot } from "./discount-input";
import { calculateShippingQuote, type ShippingMethod } from "./shipping/policy";
import { assertCustomerDiscountEligible, normalizeDiscountEmail } from "./discount-customer";
import { isConfirmedNewsletterSubscriber } from "./newsletter-verification";

type Database = Pick<ReturnType<typeof requireDatabase>, "select" | "insert" | "update" | "execute">;
export function discountsEnabled() { return process.env.DISCOUNTS_ENABLED === "true"; }
export async function listDiscounts() {
  const database = requireDatabase();
  const [rows, productOptions] = await Promise.all([
    database.select().from(discounts).orderBy(asc(discounts.code)),
    database.select({ id: products.id, name: products.name }).from(products).where(eq(products.status, "active")).orderBy(asc(products.name)),
  ]);
  return { discounts: rows.map(row => ({ ...row, oncePerCustomer: true as const, value: Number(row.value), minimumSpend: Number(row.minimumSpend) })), products: productOptions };
}

export async function saveDiscount(input: DiscountSaveInput, actor: string, database = requireDatabase()) {
  const checked = discountSaveSchema.parse(input);
  return database.transaction(async transaction => {
    // Serializes code reuse/renames as well as concurrent creates.
    await transaction.execute(sql`select pg_advisory_xact_lock(hashtextextended(${"discount:" + checked.code}, 0))`);
    const [existing] = checked.id ? await transaction.select().from(discounts).where(eq(discounts.id, checked.id)).for("update").limit(1) : [];
    if (checked.id && (!existing || existing.revision !== checked.expectedRevision)) throw new DiscountConflictError("This discount changed in another tab. Reload Discounts before saving.");
    const [duplicate] = await transaction.select({ id: discounts.id }).from(discounts).where(eq(discounts.code, checked.code)).limit(1);
    if (duplicate && duplicate.id !== checked.id) throw new DiscountValidationError("That code already exists. Edit its existing discount or choose a different code.");
    const productIds = [...new Set(checked.productIds)];
    if (productIds.length) {
      const found = await transaction.select({ id: products.id }).from(products).where(and(inArray(products.id, productIds), eq(products.status, "active")));
      if (found.length !== productIds.length) throw new DiscountValidationError("One of the selected products is no longer active. Reload the product list.");
    }
    const values = { code: checked.code, type: checked.type, value: checked.value.toFixed(2), active: checked.active,
      firstPurchaseOnly: checked.firstPurchaseOnly, newsletterOnly: checked.newsletterOnly, productIds,
      minimumSpend: checked.minimumSpend.toFixed(2), startsAt: checked.startsAt ? new Date(checked.startsAt) : null,
      endsAt: checked.endsAt ? new Date(checked.endsAt) : null, updatedBy: actor, revision: (existing?.revision ?? 0) + 1, updatedAt: new Date() };
    const [saved] = existing ? await transaction.update(discounts).set(values).where(eq(discounts.id, existing.id)).returning()
      : await transaction.insert(discounts).values(values).returning();
    await transaction.insert(discountHistory).values({ discountId: saved.id, revision: saved.revision, snapshot: saved, changedBy: actor });
    return { ...saved, oncePerCustomer: true as const, value: Number(saved.value), minimumSpend: Number(saved.minimumSpend) };
  });
}

export type DiscountCustomerContext = { email: string; orderId?: string; newsletterDiscountId?: string; newsletterCheckedAt?: number };
// Verify the existing newsletter membership outside a database transaction.
// This evidence is server-created, short-lived and never accepted from JSON.
export async function prepareDiscountCustomer(code: string | undefined, email: string, database: Database = requireDatabase()): Promise<DiscountCustomerContext> {
  const customer = {email:normalizeDiscountEmail(email)};
  if (!code?.trim()) return customer;
  const [rule] = await database.select({id:discounts.id,newsletterOnly:discounts.newsletterOnly}).from(discounts).where(eq(discounts.code,code.trim().toUpperCase())).limit(1);
  if (!rule?.newsletterOnly) return customer;
  if (!await isConfirmedNewsletterSubscriber(customer.email)) throw new DiscountValidationError("Confirm your newsletter signup using this checkout email before using the welcome offer.");
  return {...customer,newsletterDiscountId:rule.id,newsletterCheckedAt:Date.now()};
}
export async function checkoutPricing(code: string | undefined, lines: Array<{ productId?: string; sku?: string; lineTotal: number }>, method: ShippingMethod,
  database: Database = requireDatabase(), frozen?: DiscountSnapshot | null, paymentStarted = false, lock = false, customer?: DiscountCustomerContext) {
  const subtotal = lines.reduce((sum, line) => sum + Math.round(line.lineTotal * 100), 0) / 100;
  const normalized = code?.trim().toUpperCase() || "";
  let snapshot: DiscountSnapshot | null = null;
  if (normalized) {
    if (!customer) throw new DiscountValidationError("Enter your checkout email before applying a discount.");
    const email = normalizeDiscountEmail(customer.email);
    if (paymentStarted && frozen?.code === normalized) snapshot = frozen;
    else {
      if (!discountsEnabled()) throw new DiscountValidationError("Discount codes are not currently available.");
      const validated = discountCodeSchema.safeParse(normalized);
      if (!validated.success) throw new DiscountValidationError("Please check your discount code.");
      const query = database.select().from(discounts).where(eq(discounts.code, normalized));
      const [rule] = await (lock ? query.for("update") : query).limit(1);
      if (!rule) throw new DiscountValidationError("This discount code is not currently available.");
      const unmapped = lines.filter(line => !line.productId && line.sku).map(line => line.sku!.toUpperCase());
      const variants = rule.productIds.length && unmapped.length ? await database.select({ sku: productVariants.sku, productId: productVariants.productId })
        .from(productVariants).where(inArray(productVariants.sku, unmapped)) : [];
      const eligibleLines = lines.map(line => ({ ...line, productId: line.productId || variants.find(variant => variant.sku === line.sku?.toUpperCase())?.productId }));
      snapshot = { id: rule.id, revision: rule.revision, code: rule.code, type: rule.type as "percentage" | "amount",
        value: Number(rule.value), amount: discountSaving(rule, eligibleLines), oncePerCustomer:true,
        firstPurchaseOnly:rule.firstPurchaseOnly,newsletterOnly:rule.newsletterOnly };
      if (rule.newsletterOnly && (customer.newsletterDiscountId !== rule.id || !customer.newsletterCheckedAt
        || Date.now()-customer.newsletterCheckedAt>60000 || customer.newsletterCheckedAt>Date.now()))
        throw new DiscountValidationError("Your newsletter signup needs to be checked again. Please apply the code again.");
    }
    await assertCustomerDiscountEligible(database,{email,snapshot:snapshot!,orderId:customer.orderId});
  }
  // Free delivery qualifies on the product subtotal before discounts.
  // Product discounts never reduce the separate courier fee.
  const quote = calculateShippingQuote(subtotal, method);
  const discountAmount = snapshot?.amount ?? 0;
  if (discountAmount < 0 || discountAmount >= subtotal && subtotal > 0) throw new DiscountValidationError("The saved discount is invalid. Please start a new checkout.");
  return { ...quote, discountAmount, discountSnapshot: snapshot, total: Math.round((subtotal - discountAmount + quote.deliveryFee) * 100) / 100 };
}
