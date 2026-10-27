import type { ErrorCode } from "./monitoring-policy";

// These are fixed diagnostic categories, never copies of SDK/provider text.
export function catalogueUploadDiagnostics(error: unknown) {
  const chain: Array<{ name: string; code: string; message: string; status: number | null }> = [];
  let current = error;
  for (let depth = 0; depth < 5 && current && typeof current === "object"; depth++) {
    const value = current as { name?: unknown; code?: unknown; message?: unknown; status?: unknown; cause?: unknown };
    chain.push({ name: typeof value.name === "string" ? value.name : "", code: typeof value.code === "string" ? value.code : "",
      message: typeof value.message === "string" ? value.message : "",
      status: typeof value.status === "number" && Number.isInteger(value.status) && value.status >= 400 && value.status <= 599 ? value.status : null });
    current = value.cause;
  }
  const matches = (pattern: RegExp) => chain.some(value => pattern.test(value.message) || pattern.test(value.code));
  const status = chain.find(value => value.status !== null)?.status ?? null;
  let reason = "unclassified", code: ErrorCode = "unexpected";
  if (matches(/view.only/i)) { reason = "framer_view_only"; code = "provider_auth"; }
  else if (status === 401 || matches(/UNAUTHORIZED|AUTHENTICATION_FAILED|invalid.api.key|invalid.token/i)) { reason = "framer_authentication_rejected"; code = "provider_auth"; }
  else if (status === 403 || matches(/forbidden|permission|access.denied|did not allow product publishing/i)) { reason = "framer_permission_denied"; code = "provider_auth"; }
  else if (matches(/Unexpected Framer project|different project/i)) { reason = "framer_wrong_project"; code = "configuration"; }
  else if (matches(/not configured/i)) { reason = "framer_not_configured"; code = "configuration"; }
  else if (status === 402 || status === 429) { reason = "framer_quota_or_rate_limit"; code = "provider_quota"; }
  else if (chain.some(value => ["AbortError", "TimeoutError"].includes(value.name)) || matches(/timed? out|timeout|has not confirmed|did not respond/i)) { reason = "framer_timeout"; code = "timeout"; }
  else if (matches(/FileReader|Image is not defined|File is not defined/)) { reason = "sdk_browser_api_unavailable"; code = "provider_request"; }
  else if (matches(/serialize|Uint8Array|Asset input must|transferable/i)) { reason = "sdk_asset_transport"; code = "provider_request"; }
  else if (matches(/ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|fetch failed|network/i)) { reason = "framer_network"; code = "network"; }
  else if (status && status >= 500) { reason = "framer_service_failure"; code = "provider_unavailable"; }
  else if (status && status >= 400) { reason = "framer_request_rejected"; code = "provider_request"; }
  const sdkError = chain.some(value => value.name === "FramerAPIError") ? "FramerAPIError"
    : chain.some(value => value.name === "FramerPluginError") ? "FramerPluginError"
    : chain.some(value => value.name === "TypeError") ? "TypeError" : "Error";
  return { code, reason, sdkError, providerStatus: status };
}
