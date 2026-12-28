import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { personalDeliveryInput, personalDeliveryBlocker, assertNoRemotePersonalDeliveryShipment } from "../lib/personal-delivery-policy.ts";

const ready = { status: "ready", paymentStatus: "paid", deliveryMethod: "courier" };
test("personal delivery requires paid, ready courier order and actual handover confirmation", () => {
  assert.equal(personalDeliveryBlocker(ready), null);
  for (const status of ["new", "processing", "dispatched", "delivered", "cancelled"]) assert.ok(personalDeliveryBlocker({ ...ready, status }));
  assert.ok(personalDeliveryBlocker({ ...ready, paymentStatus: "pending" }));
  assert.ok(personalDeliveryBlocker({ ...ready, deliveryMethod: "collection" }));
  assert.equal(personalDeliveryInput.safeParse({ expectedRevision: 0, receivedByCustomer: false }).success, false);
  assert.equal(personalDeliveryInput.safeParse({ expectedRevision: 0, receivedByCustomer: true }).success, true);
});
test("active, uncertain and historical waybill identifiers block personal delivery", () => {
  for (const shipment of [{ status: "booking" }, { status: "booked" }, { status: "failed", providerShipmentId: "123" },
    { status: "cancelled", trackingNumber: "ABC" }, { status: "failed", leaseExpiresAt: new Date(Date.now() + 60000) }])
    assert.ok(personalDeliveryBlocker(ready, shipment));
  assert.equal(personalDeliveryBlocker(ready, { status: "not_ready" }), null);
});
test("only an explicitly empty remote fulfilment response is accepted", () => {
  assert.doesNotThrow(() => assertNoRemotePersonalDeliveryShipment({ order_fulfillments: [], count: 0 }));
  for (const response of [null, {}, { order_fulfillments: [] }, { order_fulfillments: [], count: 1 },
    { order_fulfillments: [{}], count: 1 }, { order_fulfillments: [], count: 0, has_more: true }])
    assert.throws(() => assertNoRemotePersonalDeliveryShipment(response));
});
test("the reviewed control is the same control embedded in Framer", () => {
  const component = readFileSync(new URL("../components/personal-delivery-choice.tsx", import.meta.url), "utf8");
  const portal = readFileSync(new URL("../framer/AdminPortal.tsx", import.meta.url), "utf8").replaceAll("\r", "");
  const control = component.slice(component.indexOf("export default function")).trim().replace("export default function", "function");
  assert.ok(portal.includes(control));
});
