import React, { useEffect, useState } from "react";
import { Button, Field } from "../../shared/ui";
import { money } from "../../shared/format";

function plus(date, nights) {
  const day = new Date(date + "T00:00:00Z");
  day.setUTCDate(day.getUTCDate() + nights);
  return day.toISOString().slice(0, 10);
}

function Quote({ data, update, api, currency }) {
  const [error, setError] = useState("");
  const [alternatives, setAlternatives] = useState([]);
  const { id, previous_departure, departure, quote, occupants } = data;
  const select = (next) => {
    if (next === departure) return;
    update("_block_submit", true);
    update("quote", null);
    update("departure", next);
  };
  useEffect(() => {
    let active = true;
    setError("");
    setAlternatives([]);
    if (departure <= previous_departure) return;
    const params = new URLSearchParams({ id, previous_departure, departure });
    api("extension-quote?" + params).then((result) => {
      if (!active) return;
      update("quote", result);
      update("_block_submit", false);
    }).catch(async (e) => {
      if (!active) return;
      setError(e.message);
      if (e.status === 409) {
        const rooms = await api("available-rooms?" + new URLSearchParams({
          arrival: previous_departure, departure,
        })).catch(() => []);
        if (active) setAlternatives(rooms.filter(r => r.capacity >= occupants));
      }
    });
    return () => { active = false; };
  }, [api, id, previous_departure, departure, occupants]);
  return <>
    <div className="row-actions wide">
      {[1, 7].map(n => <Button key={n} type="button" kind="secondary"
        onClick={() => select(plus(previous_departure, n))}
        disabled={departure === plus(previous_departure, n)}>
        +{n} {n === 1 ? "night" : "nights"}
      </Button>)}
    </div>
    <Field label="New departure" type="date" name="departure" value={departure}
      min={plus(previous_departure, 1)} max={plus(previous_departure, 366)}
      onChange={(_, next) => select(next)} />
    <div className="wide" aria-live="polite">
      {error && <p className="error">{error}</p>}
      {!error && !quote && <p>{departure > previous_departure
        ? "Checking availability and nightly prices..."
        : "Choose a date after the current departure."}</p>}
      {!!alternatives.length && <p>Other rooms to consider: {alternatives.map(r => r.number).join(", ")}. No transfer has been made.</p>}
      {quote && <>
        <b>Additional cost {money(quote.total, currency)}</b>
        <p>Added to the bill now: {money(quote.due_now, currency)}. Future nights post at night audit.</p>
        <details><summary>Review {quote.nights.length} nightly rates</summary>
          {quote.nights.map(n => <p key={n.date}>{n.date} · {money(n.rate, currency)}</p>)}
        </details>
      </>}
    </div>
  </>;
}

export function openExtension(open, row, api, currency) {
  open("Extend stay", row.guest + " · Room " + row.room + " · Current departure " + row.departure,
    [], { id: row.id, occupants: row.occupants, previous_departure: row.departure,
      departure: plus(row.departure, 1), request_id: crypto.randomUUID(), _block_submit: true },
    "extend-stay", "Confirm extension", false,
    (data, update) => <Quote {...{ data, update, api, currency }} />);
}
