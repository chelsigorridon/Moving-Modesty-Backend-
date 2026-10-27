import "server-only";
import { createHash } from "node:crypto";
import { normalizeDiscountEmail } from "./discount-customer";

export class NewsletterVerificationUnavailable extends Error {
  constructor() { super("Your welcome discount could not be verified just now. Please try again shortly."); }
}
// Read-only adapter for the EXISTING audience. No subscriber creation, email
// sending, contact updates, new keys or provider setting changes are implemented.
export async function isConfirmedNewsletterSubscriber(email: string, options?: {key?: string; audience?: string; transport?: typeof fetch}) {
  const key = options?.key ?? process.env.MAILCHIMP_API_KEY;
  const audience = options?.audience ?? process.env.MAILCHIMP_AUDIENCE_ID ?? "fa50c9edf6";
  const region = key?.match(/-(us\d+)$/)?.[1];
  if (!key || !region || !/^[a-f0-9]{10}$/i.test(audience)) throw new NewsletterVerificationUnavailable();
  const member = createHash("md5").update(normalizeDiscountEmail(email)).digest("hex");
  try {
    const response = await (options?.transport ?? fetch)(`https://${region}.api.mailchimp.com/3.0/lists/${audience}/members/${member}?fields=status`, {
      method:"GET",headers:{Authorization:"Basic " + Buffer.from("moving-modesty:" + key).toString("base64")},cache:"no-store",signal:AbortSignal.timeout(5000),redirect:"error",
    });
    if (response.status === 404) return false;
    if (!response.ok) throw new NewsletterVerificationUnavailable();
    const result = await response.json();
    if (!result || typeof result.status !== "string") throw new NewsletterVerificationUnavailable();
    return result.status === "subscribed";
  } catch { throw new NewsletterVerificationUnavailable(); }
}
