"use client";
import { useState } from "react";

export default function PersonalDeliveryChoice({ disabled = false, blockedReason, onConfirm }: {
  disabled?: boolean; blockedReason?: string; onConfirm: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false), [received, setReceived] = useState(false);
  const [saving, setSaving] = useState(false), [error, setError] = useState("");
  async function save() {
    if (!received || saving || disabled) return;
    setSaving(true); setError("");
    try { await onConfirm(); setOpen(false); setReceived(false); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Refresh the order before retrying."); }
    finally { setSaving(false); }
  }
  return <div>
    <p>Delivered it yourself? Complete this order without booking a courier.</p>
    <button className="mm-admin__secondary-button" type="button" disabled={disabled || saving} aria-expanded={open}
      onClick={() => { setOpen(!open); setReceived(false); setError(""); }}>Delivered personally by Zarina</button>
    {blockedReason ? <p className="mm-admin__helper">{blockedReason}</p> : null}
    {open ? <div role="group" aria-label="Confirm personal delivery">
      <p>This completes the order. The delivery fee and payment stay unchanged. No waybill or tracking email will be created, and the Bob Go dashboard is unchanged.</p>
      <label style={{ display: "flex", gap: 10, alignItems: "flex-start", margin: "16px 0" }}><input type="checkbox" checked={received} disabled={saving}
        style={{ width: 20, height: 20, flexShrink: 0 }} onChange={event => setReceived(event.target.checked)} />I have handed the parcel to the customer.</label>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <button type="button" className="mm-admin__button" disabled={!received || saving || disabled} onClick={save}>{saving ? "Saving…" : "Confirm personal delivery"}</button>
        <button type="button" className="mm-admin__secondary-button" disabled={saving} onClick={() => { setOpen(false); setReceived(false); }}>Back to courier options</button>
      </div>
      {error ? <p role="alert">{error}</p> : null}
    </div> : null}
  </div>;
}
