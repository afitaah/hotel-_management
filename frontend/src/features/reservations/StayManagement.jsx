import React, { useState } from "react";
import { Button, Icon, PageHead, Panel } from "../../shared/ui";
import { money, pretty } from "../../shared/format";
import { useData } from "../../shared/useData";
import { openCheckout } from "./Checkout";
import { openExtension } from "./Extension";
import { nightsBetween } from "./Booking";
import { checkoutBalance, openPayment } from "../billing/Folios";
import { paymentType } from "../billing/ManualPayment";

export async function changeStayType(row, ask, action) {
    const message = row.flexible ? "Automatic renewal will stop. The scheduled departure stays the same." :
      "If this guest remains checked in, the system adds one night at the applicable rate after each departure day ends, even without Night Audit. Confirm the guest agreed.";
    if (await ask("Room " + row.room + " · Switch to " + (row.flexible ? "fixed departure?" : "flexible stay?"), message))
      action("stay-type", { id: row.id, departure: row.departure, flexible: !row.flexible });
}

export function stayStatus(row, today) {
  if (row.status === "CHECKED_OUT") return "Checked out";
  if (row.departure < today) return "Overdue";
  if (row.departure === today) return "Due today";
  return "In house";
}

export function blockedReason(room) {
  if (!room.active || room.type_active === false) return "Out of service";
  if (room.occupancy !== "OCCUPIED" && room.housekeeping !== "CLEAN")
    return "Awaiting housekeeping · " + pretty(room.housekeeping);
  return "";
}

export function overlaps(row, from, to, today) {
  const end = row.status === "CHECKED_IN" ? today : row.checkout_on;
  return (!to || row.arrival <= to) && (!from || (end ? end >= from : row.arrival >= from));
}

function Timeline({ row, bill, api, version, currency, timezone }) {
  const history = "stay-history?id=" + row.id;
  const ledger = bill && "folio-entries?folio_id=" + bill.id;
  const { data, error, loading } = useData(api, ledger ? [history, ledger] : [history], version);
  if (loading) return <p role="status">Loading stay history…</p>;
  if (error) return <p role="alert">{error}</p>;
  const extensions = data[history] || [];
  const events = [{ day: row.arrival, text: "Checked in", actor: row.checked_in_by }];
  for (const e of extensions) {
    const stamp = new Date(e.created_at).toLocaleString("en-GB", { timeZone: timezone });
    events.push({ day: e.previous_departure, text: (e.automatic ? "Automatically renewed" : "Extended") +
      " to " + e.departure, actor: e.actor + " · " + stamp });
  }
  for (const e of (data[ledger] || []).slice().reverse()) {
    events.push({ day: e.business_date, text: paymentType(e) || e.description || pretty(e.kind),
      actor: e.actor, amount: money(e.amount, currency) });
  }
  if (row.status === "CHECKED_OUT") events.push({ day: row.checkout_on || "Unrecorded",
    text: "Checked out", actor: row.checked_out_by });
  events.sort((a, b) => a.day.localeCompare(b.day));
  return <div className="stay-timeline">
    <strong>Stay history · Original departure {extensions[0]?.previous_departure || row.departure}</strong>
    <ol>{events.map((e, i) => <li key={i}>
      <time>{e.day}</time><div>{e.text}{e.actor && <small>{e.actor}</small>}</div>
      {e.amount && <b>{e.amount}</b>}
    </li>)}</ol>
    {bill && <div className="stay-totals"><span>Charges {money(bill.charges, currency)}</span>
      {Number(bill.pending) > 0 && <span>Unposted nights {money(bill.pending, currency)}</span>}
      <span>Paid {money(bill.paid, currency)}</span><strong>{checkoutBalance(bill) < 0 ? "Guest credit" : "Due at checkout"} {money(Math.abs(checkoutBalance(bill)), currency)}</strong></div>}
  </div>;
}

export function StayManagement({ list, context, date, c, api, has, version, open, showFolio,
  loading, ask, action, go }) {
  const [filter, setFilter] = useState("In house");
  const [query, search] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [expanded, expand] = useState("");
  const today = context.info.hotel_today || date;
  const bills = new Map(list("folios").map(f => [f.id, f]));
  const stays = list("reservations").filter(r => ["CHECKED_IN","CHECKED_OUT"].includes(r.status));
  const live = stays.filter(r => r.status === "CHECKED_IN").sort((a,b) => a.departure.localeCompare(b.departure));
  const upcoming = new Map();
  for (const r of list("reservations")) {
    if (r.status === "CONFIRMED" && (!upcoming.has(r.room_id) || r.arrival < upcoming.get(r.room_id)))
      upcoming.set(r.room_id, r.arrival);
  }
  const blocked = list("rooms").filter(blockedReason);
  const groups = {
    "In house": live,
    "Due today": live.filter(r => r.departure === today),
    Overdue: live.filter(r => r.departure < today),
    ...(has("folios.view") ? { Unpaid: live.filter(r => Number(bills.get(r.folio_id)?.balance) > 0) } : {}),
    ...(has("rooms.view") ? { Blocked: blocked } : {}),
    "Checked out": stays.filter(r => r.status === "CHECKED_OUT"),
    "All stays": stays,
  };
  const roomsOnly = filter === "Blocked";
  const invalid = !roomsOnly && from && to && from > to;
  const matches = (groups[filter] || []).filter(r => {
    const text = roomsOnly ? [r.number, r.type, blockedReason(r)] : [r.guest, r.room, r.reference];
    return text.join(" ").toLowerCase().includes(query.trim().toLowerCase()) &&
      (roomsOnly || overlaps(r, from, to, today));
  });
  return <div className="stays">
    <PageHead eyebrow="FRONT OFFICE" title="Stay Management"
      description={"Hotel today " + today + " · Business date " + date}
      action={<Button kind="secondary" icon="calendar" onClick={() => go("/reservations")}>Reservations</Button>} />
    <div className="stay-metrics">{Object.keys(groups).map(name =>
      <button key={name} aria-pressed={filter === name} data-kind={name}
        onClick={() => { setFilter(name); expand(""); }}>
        <span>{name}</span><strong>{loading ? "…" : groups[name].length}</strong>
      </button>)}</div>
    <Panel title={filter} subtitle={roomsOnly ? "Rooms out of service or awaiting cleaning. Occupied rooms are listed under In house." :
      "Search by guest, room or reference. Dates include stays that overlap the selected period."}>
      <div className="stay-tools">
        <label className="field"><span>Search</span><input type="search" value={query}
          placeholder={roomsOnly ? "Room or reason" : "Guest, room or reference"} onChange={e => search(e.target.value)} /></label>
        {!roomsOnly && <><label className="field"><span>From</span><input type="date" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} /></label>
          <label className="field"><span>Through</span><input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} /></label></>}
        <button className="text-btn" onClick={() => { search(""); setFrom(""); setTo(""); }}>Clear filters</button>
      </div>
      {loading ? <p className="empty">Loading stays…</p> : invalid ? <p role="alert">Choose an end date on or after the start.</p> :
        !matches.length ? <p className="empty">No matching records.</p> : matches.map(row => {
          if (roomsOnly) return <article className="stay-row" key={row.id}>
            <strong>Room {row.number} · {row.type}</strong><span>{blockedReason(row)}</span>
          </article>;
          const bill = bills.get(row.folio_id);
          const active = row.status === "CHECKED_IN";
          const status = stayStatus(row, today);
          const end = active ? today : row.checkout_on;
          const nights = end ? Math.max(0, nightsBetween(row.arrival, end)) : null;
          const isOpen = expanded === row.id;
          return <article className="stay-row" key={row.id}>
            <div className="stay-main">
              <div><strong>Room {row.room} · {row.guest}</strong><small>{row.reference} · {row.occupants} {row.occupants === 1 ? "guest" : "guests"}</small></div>
              <span className="stay-status" data-kind={status}>{status}</span>
            </div>
            <dl>
              <div><dt>Arrival</dt><dd>{row.arrival}</dd></div>
              <div><dt>Planned departure</dt><dd>{row.departure}</dd></div>
              {!active && <div><dt>Actual checkout</dt><dd>{row.checkout_on || "Unrecorded"}</dd></div>}
              <div><dt>{active ? "Nights since arrival" : "Nights stayed"}</dt><dd>{nights ?? "Unrecorded"}</dd></div>
              <div><dt>Stay type</dt><dd>{row.flexible ? "Flexible" : "Fixed"}</dd></div>
              {bill && <div><dt>{checkoutBalance(bill) < 0 ? "Guest credit" : "Due at checkout"}</dt><dd>{money(Math.abs(checkoutBalance(bill)),c)}</dd></div>}
            </dl>
            {active && row.flexible && <small className="stay-next">
              {row.departure < today ? "Renewal pending. Check room availability and upcoming bookings if this stays overdue." :
                "Renews automatically after the departure day ends unless you check the guest out."}
            </small>}
            {active && upcoming.has(row.room_id) && <small className="stay-next">
              Next booking starts {upcoming.get(row.room_id)}. {upcoming.get(row.room_id) <= (today > row.departure ? today : row.departure)
                ? "Resolve the room conflict before extending." : "Extensions cannot overlap this booking."}
            </small>}
            <div className="stay-buttons">
              <button className="text-btn" aria-expanded={isOpen} onClick={() => expand(isOpen ? "" : row.id)}>
                <Icon name="calendar" size={15} /> {isOpen ? "Hide history" : "Stay history"}</button>
              {active && has("stays.extend") && <>
                <button className="text-btn" onClick={() => changeStayType(row, ask, action)}>Switch to {row.flexible ? "fixed" : "flexible"}</button>
                <Button kind="secondary" onClick={() => openExtension(open, row, api, c)}>Extend stay</Button></>}
              {bill && showFolio && <button className="text-btn" onClick={() => showFolio(bill.id)}>Guest account</button>}
              {active && bill && !bill.closed && has("payments.collect") &&
                <Button kind="secondary" onClick={() => openPayment(open,bill,c)}>Receive payment</Button>}
              {active && has("stays.check_out") && <Button onClick={() => openCheckout(row,
                { date, today, open, api, currency:c, has, showFolio })}>Check out</Button>}
            </div>
            {isOpen && <Timeline {...{row,bill,api,version}} currency={c} timezone={context.info.timezone} />}
          </article>;
        })}
    </Panel>
  </div>;
}
