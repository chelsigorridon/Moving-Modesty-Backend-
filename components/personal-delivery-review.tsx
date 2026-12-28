"use client";
import { useState, type CSSProperties } from "react";
import PersonalDeliveryChoice from "./personal-delivery-choice";

export default function PersonalDeliveryReview({ portalStyles }: { portalStyles: string }) {
  const [done, setDone] = useState(false), [booked, setBooked] = useState(false);
  return <main className="mm-admin" style={{ position: "relative", width: "100%", maxWidth: 1040, margin: "0 auto", minHeight: "100vh", background: "#EEEAE6", color: "#302A24",
    "--mm-surface": "#EEEAE6", "--mm-soft": "#CDD2CE", "--mm-ink": "#302A24", "--mm-muted": "#746D65", "--mm-sage": "#7D896D", "--mm-border": "#A69E95" } as CSSProperties}>
    <style>{portalStyles}</style><div className="mm-admin__page">
      <p className="mm-admin__eyebrow">MOVING MODESTY / LOCAL REVIEW</p>
      <p className="mm-admin__notice">Sample order only. All actions stay in this page; no live services are connected.</p>
      <h1 className="mm-admin__title">Orders</h1>
      <section className="mm-admin__detail"><h2>DEMO-001 · Sample customer</h2><p>Paid · {done ? "Delivered" : "Ready"} · R549.00</p>
        <p>1 × Sample scarf · R450.00<br />Delivery included: R99.00</p>
        <h3>Fulfilment</h3><p>{done ? "Delivered personally by Zarina" : "Courier · Customer’s door"}</p>
        {done ? <><p>No waybill was needed. The payment, delivery fee and Bob Go dashboard are unchanged.</p><button className="mm-admin__secondary-button" onClick={() => setDone(false)}>Reset sample</button></> : <>
          <h3>Arrange delivery</h3><p>Check the packed parcel, then compare courier collection and Constantia Emporium locker quotes.</p>
          <button className="mm-admin__secondary-button" disabled>Compare couriers (sample)</button>
          <h3>Personal delivery</h3><PersonalDeliveryChoice disabled={booked} blockedReason={booked ? "A courier booking exists or may be processing. Check it in Bob Go before recording personal delivery. Nothing will be cancelled here." : undefined}
            onConfirm={async () => { setDone(true); }} />
          <hr /><label><input type="checkbox" checked={booked} onChange={event => setBooked(event.target.checked)} /> Preview an order with an existing courier booking</label>
        </>}
      </section>
    </div>
  </main>;
}
