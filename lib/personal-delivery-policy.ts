import { z } from "zod";

export const personalDeliveryInput = z.object({
  expectedRevision: z.number().int().nonnegative(),
  receivedByCustomer: z.literal(true),
});

export function personalDeliveryBlocker(order: { status: string; paymentStatus: string; deliveryMethod: string; trackingNumber?: string | null }, shipment?: {
  status: string; providerShipmentId?: string | null; trackingNumber?: string | null; leaseExpiresAt?: Date | null;
} | null) {
  if (order.paymentStatus !== "paid" || order.deliveryMethod !== "courier" || order.status !== "ready")
    return "Only a paid, packed order marked ready can be recorded as delivered personally.";
  if (order.trackingNumber || shipment && (["booking", "booked"].includes(shipment.status) || shipment.providerShipmentId || shipment.trackingNumber
    || shipment.leaseExpiresAt && shipment.leaseExpiresAt.getTime() > Date.now()))
    return "A courier booking exists or may be processing. Check it in Bob Go before recording personal delivery. Nothing will be cancelled here.";
  return null;
}

export function assertNoRemotePersonalDeliveryShipment(value: unknown) {
  const result = value as { order_fulfillments?: unknown; count?: unknown; has_more?: unknown } | null;
  // Fail closed on every existing fulfilment, including old cancelled records.
  // Those require a separate review rather than guessing their final status.
  if (!result || !Array.isArray(result.order_fulfillments) || result.order_fulfillments.length !== 0
    || result.count !== 0 || result.has_more === true)
    throw new Error("Bob Go has an existing or uncertain fulfilment. Check its waybill before recording personal delivery.");
}
