/* eslint-disable @typescript-eslint/no-explicit-any -- Isolated database and provider doubles. */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import ts from "typescript";
import { PGlite } from "@electric-sql/pglite";

test("personal delivery changes only the isolated order status and audit records", async t => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), ".."), require = createRequire(import.meta.url);
  const postgres = new PGlite(), database = require("drizzle-orm/pglite").drizzle(postgres), cache = new Map<string, any>();
  let remote: unknown = { order_fulfillments: [], count: 0 }, reads = 0, authenticated = true;
  function load(file: string): any {
    const absolute = resolve(root, file);
    if (/lib[\\/]db(?:[\\/]index)?\.ts$/.test(absolute)) return { db: database, requireDatabase: () => database };
    if (/lib[\\/]auth\.ts$/.test(absolute)) return { getRequestAdmin: async () => authenticated ? { email: "owner@example.invalid" } : null };
    if (/lib[\\/]admin-data\.ts$/.test(absolute)) return { getAdminSnapshot: async () => ({ orders: [] }) };
    if (/order-sync-runtime\.ts$/.test(absolute)) return { preparedSyncCredentials: () => ({ token: "TEST-only" }) };
    if (/order-sync-policy\.ts$/.test(absolute)) return { getOrderSyncConfiguration: () => ({ enabled: true, environment: "production", channelRef: "TEST" }) };
    if (/order-sync-transport\.ts$/.test(absolute)) return { createBobGoSyncTransport: () => ({ readOrderFulfillments: async () => { reads++; return remote; } }) };
    if (cache.has(absolute)) return cache.get(absolute);
    const loaded = { exports: {} }; cache.set(absolute, loaded.exports);
    const compiled = ts.transpileModule(readFileSync(absolute, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const localRequire = (name: string): any => name === "server-only" ? {} : name.startsWith("@/") ? load(name.slice(2) + ".ts")
      : name.startsWith(".") ? load(resolve(dirname(absolute), name) + (name === "./db" ? "/index.ts" : name.endsWith(".ts") ? "" : ".ts")) : require(name);
    new Function("require", "module", "exports", compiled)(localRequire, loaded, loaded.exports);
    return loaded.exports;
  }
  try {
    const journal = JSON.parse(readFileSync(resolve(root, "drizzle/meta/_journal.json"), "utf8"));
    for (const migration of journal.entries) for (const statement of readFileSync(resolve(root, `drizzle/${migration.tag}.sql`), "utf8").split("--> statement-breakpoint")) if (statement.trim()) await postgres.exec(statement);
    const schema = load("lib/db/schema.ts"), { recordPersonalDelivery } = load("lib/personal-delivery.ts");
    async function seed(number: string, linked = true) {
      const id = randomUUID();
      await database.insert(schema.orders).values({ id, orderNumber: number, status: "ready", paymentStatus: "paid", deliveryMethod: "courier", subtotal: "450", total: "549", deliveryFee: "99" });
      await database.insert(schema.payments).values({ orderId: id, merchantPaymentId: number, status: "paid", amount: "549" });
      if (linked) await database.insert(schema.bobgoOrderSync).values({ orderId: id, environment: "production", channelRef: "TEST", status: "synced", remoteOrderId: number === "DEMO-PERSONAL" ? "12345" : "12346", submittedAt: new Date() });
      return id;
    }
    const input = { expectedRevision: 0, receivedByCustomer: true };
    await t.test("linked order is checked with GET-only provider; money, payments and sync rows stay identical", async () => {
      const id = await seed("DEMO-PERSONAL");
      const before = await postgres.query("select * from bobgo_order_sync");
      const payment = await postgres.query("select * from payments");
      await recordPersonalDelivery("DEMO-PERSONAL", input, "owner@example.invalid");
      const row = (await postgres.query<any>("select * from orders where id=$1", [id])).rows[0];
      assert.equal(row.status, "delivered"); assert.equal(row.total, "549.00"); assert.equal(row.delivery_fee, "99.00"); assert.equal(row.delivery_revision, 1);
      assert.deepEqual((await postgres.query("select * from bobgo_order_sync")).rows, before.rows);
      assert.deepEqual((await postgres.query("select * from payments")).rows, payment.rows);
      assert.equal(reads, 1);
      assert.equal((await postgres.query<any>("select * from order_delivery_history where order_id=$1", [id])).rows[0].changed_by, "owner@example.invalid");
      await recordPersonalDelivery("DEMO-PERSONAL", input, "owner@example.invalid");
      assert.equal((await postgres.query("select * from order_delivery_history where order_id=$1", [id])).rows.length, 1);
    });
    await t.test("stale revision, active booking and remote uncertainty leave the order unchanged", async () => {
      const id = await seed("DEMO-BLOCKED");
      await assert.rejects(recordPersonalDelivery("DEMO-BLOCKED", { ...input, expectedRevision: 9 }, "owner@example.invalid"), /changed/);
      remote = { order_fulfillments: [{ id: 123 }], count: 1 };
      await assert.rejects(recordPersonalDelivery("DEMO-BLOCKED", input, "owner@example.invalid"), /Could not confirm/);
      remote = { order_fulfillments: [], count: 0 };
      await database.insert(schema.shipments).values({ orderId: id, status: "booking", shipmentProvider: "bobgo-production" });
      await assert.rejects(recordPersonalDelivery("DEMO-BLOCKED", input, "owner@example.invalid"), /booking/);
      assert.equal((await postgres.query<any>("select status from orders where id=$1", [id])).rows[0].status, "ready");
      assert.equal((await postgres.query("select * from order_delivery_history where order_id=$1", [id])).rows.length, 0);
    });
    await t.test("route rejects missing authentication and unchecked handover", async () => {
      const route = load("app/api/admin/orders/[orderNumber]/personal-delivery/route.ts");
      const context = { params: Promise.resolve({ orderNumber: "DEMO-BLOCKED" }) };
      const request = (body: unknown) => new Request("https://example.invalid/api/admin/orders/DEMO-BLOCKED/personal-delivery", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
      authenticated = false; assert.equal((await route.POST(request(input), context)).status, 401);
      authenticated = true; assert.equal((await route.POST(request({ ...input, receivedByCustomer: false }), context)).status, 400);
    });
    assert.equal((await postgres.query("select * from email_events")).rows.length, 0);
  } finally { await postgres.close(); }
});
