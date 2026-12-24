import React, { useState } from "react";
import { money, nextDate } from "../../shared/format";
import { Button, PageHead, Table } from "../../shared/ui";
import "./night-audit.css";

function day(value) {
  return new Date(value + "T00:00:00Z").toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  });
}

function roomPreview(bookings, charges, posted, date, currency) {
  const postedByStay = new Map((posted || []).map(entry => [entry.id, entry]));
  const estimates = new Map(charges.map(entry => [entry.room, entry]));
  const rows = bookings.filter(row => row.status === "CHECKED_IN").map(row => {
    const entry = postedByStay.get(row.id);
    const future = row.arrival > date;
    const due = row.departure < date || (row.departure === date && !row.flexible);
    const charge = !future && !due && estimates.get(row.room);
    if (charge) estimates.delete(row.room);
    const reason = entry ? day(entry.business_date) + " already posted (" + money(entry.amount, currency) + ")"
      : future ? "Arrives " + day(row.arrival) + ", after this business day"
      : due ? "Departure due. Confirm any extra nights."
      : charge ? (charge.renewal ? "Flexible renewal" : "Booked night") : "No new charge for this day";
    return { ...row, reason, charge };
  });
  for (const charge of estimates.values()) {
    rows.push({ room:charge.room, charge, reason:charge.renewal ? "Flexible renewal" : "Booked night" });
  }
  return rows;
}

export function NightAudit({ list, data, context, date, action, ask, loading, loadError, has, reviewBooking }) {
  const [closing, setClosing] = useState(false);
  const { hotel_today: today, timezone, currency } = context.info;
  const canClose = has("night_audit.close");
  const canReview = [...(context.menus || []), ...(context.management_index || [])]
    .some(menu => menu.route === "/reservations");
  const history = list("night-audit");
  const behind = today && date < today;
  const days = behind ? Math.round((Date.parse(today) - Date.parse(date)) / 86400000) : 0;
  const preview = !loading && !loadError && data["empty-days"]?.date === date ? data["empty-days"] : null;
  const empty = preview?.count > 0;
  const batch = behind && Number.isInteger(preview?.count) && preview.count >= 2 &&
    preview.next <= today && Date.parse(preview.next) - Date.parse(date) === preview.count * 86400000;
  const next = nextDate(date);
  const charges = Array.isArray(preview?.charges) ? preview.charges : null;
  const estimate = charges && money(charges.reduce((sum, row) =>
    sum + Math.round(Number(row.amount) * 100), 0) / 100, currency);
  const bookings = loading || loadError ? [] : list("reservations");
  const renewals = bookings.filter(r => r.status === "CHECKED_IN" && r.flexible && r.departure === date);
  const pending = bookings.filter(r =>
    (r.status === "CONFIRMED" && r.arrival <= date) ||
    (r.status === "CHECKED_IN" && (r.departure < date || (r.departure === date && !r.flexible))));
  const blocked = pending.length > 0;
  const breakdown = charges ? roomPreview(bookings, charges, preview.posted, date, currency) : [];
  const lastEnded = behind && new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10);
  const showRooms = has("reservations.view") && has("folios.view") && history.some(r => Array.isArray(r.rooms));
  const ready = behind && canClose && preview && !blocked && !closing;
  const status = !today ? "Date unavailable" : behind ? days + (days === 1 ? " day behind" : " days behind")
    : date === today ? "Up to date" : "Ahead of today";
  const message = loading ? "Checking hotel activity..." : loadError ? "Refresh to reload the closing checks."
    : !today ? "Refresh to check the local date before closing."
    : date > today ? "The open day is ahead of the hotel calendar. Ask a manager to check the hotel settings."
    : !behind ? "No closing needed yet. Return after midnight at the hotel."
    : canClose && !preview ? "The closing details are out of date. Refresh before continuing."
    : blocked ? "Confirm each guest’s actual stay with reception. Do not check out a guest who is still staying."
    : empty ? "No bookings or guest account activity to process for " + (batch ? "these days." : "this day.")
    : !canClose ? "Ask the night auditor to review any remaining activity."
    : "Check the stays and charges below before closing.";

  async function close(multiple) {
    if (!ready || (multiple && !batch)) return;
    const summary = multiple
      ? `Close ${preview.count} empty days starting ${day(date)}? The next open day will be ${day(preview.next)}. No room charges will be added. Each day will appear in history.`
      : [`Close ${day(date)} and open ${day(next)}?`,
          empty ? "No room charges will be added." : estimate ? "Estimated new room charges are " + estimate + "." : "Eligible room charges will be posted.",
          !empty && "Each eligible flexible stay due that day will renew for one night. Final rates and availability are checked when you confirm."
        ].filter(Boolean).join(" ");
    setClosing(true);
    try {
      if (await ask(multiple ? "Close empty days" : "Close business date", summary)) {
        if (multiple) await action("close-empty-days", { date, next: preview.next, confirm: true });
        else await action("night-audit", { date });
      }
    } finally {
      setClosing(false);
    }
  }

  function stays(rows, renewal) {
    return rows.map(r => {
      const arrival = r.status === "CONFIRMED";
      return <div className="audit-stay" key={r.id || r.reference}>
        <div><strong>Room {r.room} · {r.guest}</strong>
          <p>{arrival ? "Arrival" : "Departure"} {day(arrival ? r.arrival : r.departure)} · {r.reference}</p>
          <div>{renewal ? "Renews for one night unless the guest checks out first."
            : arrival ? "Check in, cancel or mark as a no-show."
            : "If the guest stayed beyond this date, extend the stay first. Check out only on the actual departure day."}</div>
        </div>
        {canReview && <Button kind="secondary" onClick={() => reviewBooking(r.reference)}>Review booking</Button>}
      </div>;
    });
  }

  return <div className="night-audit">
    <PageHead eyebrow="DAILY CLOSING" title="Night audit"
      description="The business date is the hotel’s open accounting day. It advances when you close it." />
    <section className="panel audit-summary">
      <div className="audit-dates">
        <div><span>Open business day</span><strong>{day(date)}</strong></div>
        <div><span>Today at the hotel</span><strong>{today ? day(today) : "Unavailable"}</strong></div>
        <b className={date === today ? "pill green" : "pill"}>{status}</b>
      </div>
      {behind && <div className="audit-range">
        <span><b>Awaiting close</b> {day(date)}{days > 1 && " to " + day(lastEnded)}</span>
        <span><b>Tonight</b> {day(today)} closes after midnight</span>
      </div>}
      <div className="audit-section" role="status">
        <h2>{blocked ? `Review ${pending.length} ${pending.length === 1 ? "booking" : "bookings"}`
          : !behind ? "When to close" : empty ? "Empty days" : "Closing checks"}</h2>
        <p>{message}</p>
        {!canClose && <p>View only. A night auditor can close the day.</p>}
        {blocked && stays(pending, false)}
      </div>
      {renewals.length > 0 && <div className="audit-section">
        <h2>Flexible stays due to renew</h2>
        {stays(renewals, true)}
      </div>}
      {preview && date <= today && !empty && <div className="audit-section">
        <div className="audit-total"><h2>Estimated new room charges</h2><strong>{estimate || "Preview unavailable"}</strong></div>
        <p>{!charges ? "Ask an authorized colleague to verify charges and flexible stays before closing."
          : blocked ? "This estimate may change after you resolve the bookings above."
          : "Already posted nights are excluded. Rates are checked again at closing."}</p>
        {charges && <p>Only new charges for {day(date)} count toward this estimate.</p>}
        {!!breakdown.length && <Table compact rows={breakdown} columns={[
          ["Room", "room"], ["Guest", r => r.guest || "-"], ["Room night", "reason"],
          ["New charge", r => r.charge ? money(r.charge.amount, currency) : "-"],
        ]} />}
      </div>}
      {canClose && <div className="audit-close">
        <div><strong>{batch ? "After closing all empty days" : behind ? "Next business day" : "Earliest close"}</strong>
          <p>{!today || date > today ? "Check the hotel date" : behind ? day(batch ? preview.next : next) : day(next) + " at midnight"}</p>
        </div>
        {batch && <Button disabled={!ready} onClick={() => close(true)}>Close {preview.count} empty days</Button>}
        <Button kind={batch ? "secondary" : "primary"} disabled={!ready} onClick={() => close(false)}>
          {batch ? "Close only " + day(date) : "Close business date"}
        </Button>
      </div>}
    </section>
    {has("night_audit.view") && <details className="panel audit-history">
      <summary>Closing history {history.length > 0 && <span>Last closed {day(history[0].business_date)}</span>}</summary>
      {showRooms && <p>Includes room nights posted at check-in. Closing a day does not check guests out.</p>}
      {history.length === 100 && <p>Showing the 100 most recent closings.</p>}
      <Table compact loading={loading} rows={history} empty="No business days have been closed yet." columns={[
        ["Business day", r => day(r.business_date)],
        ...(showRooms ? [["Posted room nights", r => r.rooms?.length ? r.rooms.map(n =>
          <div className="audit-night" key={n.reference}>
            <span>Room {n.room} / {n.guest}</span><b>{money(n.amount, currency)}</b>
          </div>) : "No room nights posted"]] : []),
        ["Closed at (" + (timezone || "hotel time") + ")", r => new Date(r.closed_at).toLocaleString("en-GB",
          { timeZone: timezone, dateStyle: "medium", timeStyle: "short" })],
      ]} />
    </details>}
  </div>;
}
