import { apiJson, apiOptions } from "@/lib/api-response";
import { getRequestAdmin } from "@/lib/auth";
import { getAdminSnapshot } from "@/lib/admin-data";
import { personalDeliveryInput } from "@/lib/personal-delivery-policy";
import { PersonalDeliveryConflict, recordPersonalDelivery } from "@/lib/personal-delivery";

export function OPTIONS() { return apiOptions(); }
export async function POST(request: Request, context: { params: Promise<{ orderNumber: string }> }) {
  const admin = await getRequestAdmin(request);
  if (!admin) return apiJson({ error: "Unauthorized" }, { status: 401 });
  const parsed = personalDeliveryInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiJson({ error: "Confirm that the customer has received the parcel." }, { status: 400 });
  const { orderNumber } = await context.params;
  try {
    const result = await recordPersonalDelivery(orderNumber, parsed.data, admin.email);
    const snapshot = await getAdminSnapshot().catch(() => null);
    return apiJson({ ...result, order: snapshot?.orders.find(order => order.id === orderNumber),
      warning: snapshot ? undefined : "Delivery saved. Refresh orders to see its updated status." });
  } catch (error) {
    return apiJson({ error: error instanceof PersonalDeliveryConflict ? error.message : "Delivery could not be confirmed. Refresh the order before retrying." },
      { status: error instanceof PersonalDeliveryConflict ? 409 : 503 });
  }
}
