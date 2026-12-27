import { SearchPicker } from "../../shared/SearchPicker";
import React, { useEffect, useState } from "react";
import { Field } from "../../shared/ui";
import { money } from "../../shared/format";

function plus(date, days) {
  const value = new Date(date + "T00:00:00Z");
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function firstArrival({ business_date, hotel_today }) {
  return hotel_today > business_date ? hotel_today : business_date;
}

export function nightsBetween(arrival, departure) {
  return (Date.parse(departure) - Date.parse(arrival)) / 86400000;
}

export function moveArrival(data, arrival) {
  const nights = nightsBetween(data.arrival, data.departure);
  return arrival && arrival <= "9999-12-30" && arrival.length === 10
    ? plus(arrival, nights > 0 && nights <= 366 ? nights : 1) : "";
}

export function bookingProblem({ arrival, departure, occupants }, earliest) {
  if (!arrival || !departure) return "Enter arrival and departure dates.";
  if (arrival < earliest || arrival.length !== 10 || departure.length !== 10)
    return "Choose an arrival on or after " + earliest + " and a valid departure.";
  const nights = nightsBetween(arrival, departure);
  if (!(nights > 0)) return "Departure must be after arrival.";
  if (nights > 366) return "Book up to 366 nights, then extend the stay if needed.";
  if (!Number.isInteger(Number(occupants)) || Number(occupants) < 1)
    return "Enter a whole number of guests, including the primary guest.";
  return "";
}

export function Booking({ data, update, api, currency, children }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState("");
  const [rooms, setRooms] = useState(null);
  const [revision, setRevision] = useState(0);
  const { arrival, departure, occupants, room_id, guest_id } = data;
  const earliest = info && firstArrival(info);
  const problem = info && bookingProblem(data, earliest);

  useEffect(() => {
    let active = true;
    api("context").then(({ info }) => {
      if (!active) return;
      const start = firstArrival(info);
      update("arrival", start);
      update("departure", plus(start, 1));
      setInfo(info);
    }).catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [api]);

  useEffect(() => {
    if (!info || problem) return;
    let active = true;
    setError("");
    api("available-rooms?" + new URLSearchParams({ arrival, departure }))
      .then(rows => { if (active) setRooms(rows || []); })
      .catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [info, arrival, departure, api, problem, revision]);

  const choices = (rooms || []).filter(r => r.capacity >= Number(occupants));
  const room = choices.find(r => r.id === room_id);
  const blocked = !info || !!problem || !room || !guest_id;
  useEffect(() => {
    if (data._block_submit !== blocked) update("_block_submit", blocked);
  }, [blocked, data._block_submit, update]);

  if (!info) return error ? <p className="wide error" role="alert">{error} Close and reopen the form.</p>
    : <p className="wide" role="status">Checking hotel dates…</p>;

  const nights = nightsBetween(arrival, departure);
  const selectRoom = id => {
    const selected = choices.find(r => r.id === id);
    update("room_id", id);
    update("expected_total", selected?.stay_total);
    if (!selected) update("_block_submit", true);
  };
  const change = (key, value) => {
    selectRoom("");
    if (key !== "occupants" || problem) setRooms(null);
    if (key === "arrival") update("departure", moveArrival(data, value));
    update(key, value);
  };
  const validArrival = arrival?.length === 10 && arrival <= "9999-12-30";
  return <>
    <div className="wide booking-dates">
      <Field label="Arrival" type="date" name="arrival" min={earliest} max="9999-12-30"
        value={arrival} onChange={change} />
      <Field label="Departure" type="date" name="departure"
        min={validArrival ? plus(arrival, 1) : undefined}
        max={validArrival && arrival < "9998-12-31" ? plus(arrival, 366) : "9999-12-31"}
        value={departure} onChange={change} />
    </div>
    <div className="wide booking-party">
      <Field label="Number of guests" name="occupants" type="number" min={1} step={1}
        value={occupants} onChange={change} />
      <fieldset className="stay-choice">
        <legend>Stay type</legend>
        {[false, true].map(flexible => <label key={String(flexible)}>
          <input type="radio" name="stay-type" checked={!!data.flexible === flexible}
            onChange={() => update("flexible", flexible)} />
          {flexible ? "Flexible" : "Fixed departure"}
        </label>)}
      </fieldset>
    </div>
    {data.flexible && <small className="wide">Choose the first planned departure. If the guest is still checked in after that day ends, the stay renews automatically at the applicable nightly rate unless the room is unavailable. Night Audit is not required.</small>}
    {arrival === info.hotel_today && info.business_date < arrival &&
      <small className="wide">Check-in will post the first night on {arrival}. Earlier accounting dates stay open.</small>}
    {problem ? <p role="alert" className="wide">{problem}</p> :
      <div className="wide booking-rooms">
        <div><strong>{nights} {nights === 1 ? "night" : "nights"}</strong>
          <button type="button" className="text-btn" onClick={() => {
            selectRoom("");
            setRooms(null);
            setRevision(n => n + 1);
          }}>Refresh rooms</button></div>
        {error ? <p role="alert">{error}</p> : rooms === null ?
          <span role="status">Checking availability…</span> : !choices.length ?
          <span role="status">No available room fits this stay. Try other dates or check the room board.</span> :
          <SearchPicker label="Available room" placeholder="Search room number or type"
            name="room_id" value={room_id} onChange={(_, id) => selectRoom(id)}
            options={choices.map(r => ({ value: r.id,
              label: r.number + " · " + r.type + " · Max " + r.capacity + " · " + money(r.stay_total, currency) }))} />}
        {room && <div aria-live="polite"><span>Room total</span><strong>{money(room.stay_total, currency)}</strong></div>}
        {room && arrival === info.hotel_today && room.housekeeping !== "CLEAN" &&
          <small>Housekeeping must clear this room before check-in.</small>}
      </div>}
    {children}
  </>;
}
