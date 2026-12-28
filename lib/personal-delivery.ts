import "server-only";
import { eq } from "drizzle-orm";
import { requireDatabase } from "./db";
import { orders, shipments, bobgoOrderSync, orderDeliveryHistory, orderStatusHistory } from "./db/schema";
import { personalDeliveryInput, personalDeliveryBlocker, assertNoRemotePersonalDeliveryShipment } from "./personal-delivery-policy";
import { getOrderSyncConfiguration } from "./integrations/bobgo/order-sync-policy";
import { preparedSyncCredentials } from "./integrations/bobgo/order-sync-runtime";
import { createBobGoSyncTransport } from "./integrations/bobgo/order-sync-transport";

export class PersonalDeliveryConflict extends Error {}

export async function recordPersonalDelivery(orderNumber: string, value: unknown, changedBy: string) {
  const input = personalDeliveryInput.parse(value);
  return requireDatabase().transaction(async tx => {
    const [order] = await tx.select().from(orders).where(eq(orders.orderNumber, orderNumber)).for("update");
    if (!order || order.archivedAt) throw new PersonalDeliveryConflict("Order not found.");
    const history = await tx.select().from(orderDeliveryHistory).where(eq(orderDeliveryHistory.orderId, order.id));
    if (order.status === "delivered" && history.some(row => row.action === "personal_delivery"))
      return { message: "Already recorded as delivered personally by Zarina." };
    if (order.deliveryRevision !== input.expectedRevision) throw new PersonalDeliveryConflict("This order changed. Refresh it before continuing.");
    const [shipment] = await tx.select().from(shipments).where(eq(shipments.orderId, order.id)).for("update");
    const blocker = personalDeliveryBlocker(order, shipment);
    if (blocker) throw new PersonalDeliveryConflict(blocker);
    const links = await tx.select().from(bobgoOrderSync).where(eq(bobgoOrderSync.orderId, order.id)).for("update");
    for (const link of links) {
      if (["queued", "syncing", "checking", "retry"].includes(link.status) || link.leaseExpiresAt && link.leaseExpiresAt.getTime() > Date.now()
        || link.submittedAt && !link.remoteOrderId) throw new PersonalDeliveryConflict("Bob Go is still checking this order. Wait for its result before recording personal delivery.");
      if (!link.remoteOrderId) continue;
      try {
        const config = getOrderSyncConfiguration(), credentials = preparedSyncCredentials(config);
        if (!credentials || config.environment !== link.environment || config.channelRef !== link.channelRef) throw new Error();
        const provider = createBobGoSyncTransport(config, credentials.token);
        if (!provider.readOrderFulfillments) throw new Error();
        assertNoRemotePersonalDeliveryShipment(await provider.readOrderFulfillments(link.remoteOrderId));
      } catch { throw new PersonalDeliveryConflict("Could not confirm that Bob Go has no waybill. Check the existing shipment in Bob Go, then try again. Nothing was changed."); }
    }
    const at = new Date(), revision = order.deliveryRevision + 1;
    await tx.update(orders).set({ status: "delivered", deliveryRevision: revision, updatedAt: at }).where(eq(orders.id, order.id));
    await tx.insert(orderDeliveryHistory).values({ orderId: order.id, revision, action: "personal_delivery",
      before: { status: order.status }, after: { status: "delivered", method: "Delivered personally by Zarina", deliveredAt: at.toISOString() }, changedBy });
    await tx.insert(orderStatusHistory).values({ orderId: order.id, fromStatus: order.status, toStatus: "delivered",
      note: `Delivered personally by Zarina; confirmed by ${changedBy}. No courier booking or tracking email requested.` });
    return { message: "Recorded as delivered personally by Zarina. No waybill or tracking email was created. Bob Go is unchanged." };
  });
}
