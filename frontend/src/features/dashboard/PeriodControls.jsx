import React, { useEffect, useRef, useState } from "react";
import { Icon } from "../../shared/ui";
import { periodRange } from "./reportTypes";
import "./financial.css";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day:"numeric", month:"short", year:"numeric", timeZone:"UTC",
});
export const shortDate = date => date ? dateFormat.format(new Date(date)) : "";


const monthFormat = new Intl.DateTimeFormat("en-GB", {month:"long",year:"numeric",timeZone:"UTC"});
const iso = date => date.toISOString().slice(0,10);

function RangeCalendar({ today, from, to, onApply, close }) {
  const dialog = useRef(null);
  const [month, setMonth] = useState(() => new Date((to || today).slice(0,7) + "-01T00:00:00Z"));
  const [first, setFirst] = useState("");
  const [hover, setHover] = useState("");
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  function move(offset) {
    const next = new Date(month);
    next.setUTCMonth(next.getUTCMonth()+offset);
    if (next.getUTCFullYear() >= 1 && next.getUTCFullYear() <= 9999) setMonth(next);
    setHover("");
  }
  function choose(date) {
    if (!first) {
      setFirst(date);
      setHover("");
      return;
    }
    onApply([first, date].sort());
    close();
  }
  const [start,end] = first ? [first, hover || first].sort() : [from,to];
  const offset = (month.getUTCDay()+6)%7;
  const last = new Date(month);
  last.setUTCMonth(last.getUTCMonth()+1,0);
  return <dialog ref={dialog} className="range-calendar" aria-label="Choose date range"
    onCancel={close} onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <div className="calendar-inner">
      <div className="calendar-heading"><h2>Choose dates</h2>
        <button className="text-btn" onClick={close}>Cancel</button>
      </div>
      <div className="calendar-selection">
        <div className={!first ? "current" : ""}><small>From</small><b>{shortDate(first || from) || "Select date"}</b></div>
        <div className={first ? "current" : ""}><small>Through</small><b>{shortDate(first ? hover : to) || "Select date"}</b></div>
      </div>
      <p role="status">{first ? "Select the last day. Tap the same date for one day." : "Select the first day of your range."}</p>
      <div className="calendar-heading">
        <button aria-label="Previous month" onClick={() => move(-1)}>&lsaquo;</button>
        <strong aria-live="polite">{monthFormat.format(month)}</strong>
        <button aria-label="Next month" onClick={() => move(1)}>&rsaquo;</button>
      </div>
      <div className="calendar-days" onMouseLeave={() => setHover("")}>
        {["Mo","Tu","We","Th","Fr","Sa","Su"].map(day => <small key={day}>{day}</small>)}
        {Array.from({length:offset},(_,i)=><span key={i}/>)}
        {Array.from({length:last.getUTCDate()},(_,i)=>{
          const date = iso(new Date(month.getTime()+i*86400000));
          const disabled = !!first && Math.abs(Date.parse(first)-Date.parse(date)) > 365*86400000;
          return <button key={date} disabled={disabled} aria-label={shortDate(date)}
            aria-current={date === today ? "date" : undefined}
            aria-pressed={date === start || date === end}
            className={date > start && date < end ? "between" : ""}
            onMouseEnter={() => setHover(disabled ? "" : date)}
            onClick={() => choose(date)}>{i+1}</button>;
        })}
      </div>
      <div className="calendar-heading">
        <button className="text-btn" onClick={() => {setMonth(new Date(today.slice(0,7)+"-01T00:00:00Z"));setHover("");}}>Jump to today</button>
        <small>Up to 366 days</small>
      </div>
    </div>
  </dialog>;
}

export function usePeriod(today, initial = "Last 7 days") {
  const [period, setPeriod] = useState(initial);
  const [chosen, setChosen] = useState(null);
  const [dates, setDates] = useState([today, today]);
  const [basis, setBasis] = useState("activity");
  const anchor = chosen ?? today;
  const all = period === "All time";
  const [from, to] = period === "Calendar" ? dates : periodRange(period, anchor);
  const days = 1 + (Date.parse(to) - Date.parse(from)) / 86400000;
  const valid = all || (days >= 1 && days <= 366);
  function select(next) {
    if (next === "Day" && anchor === today) setChosen(today);
    if (next === "This month" || next === "Last 7 days" || next === "All time") setChosen(null);
    else if (period === "Calendar" || !anchor) setChosen(from || today);
    setPeriod(next);
  }
  function day(value, mode) {
    setPeriod("Day");
    setChosen(value);
    setBasis(mode);
  }
  return { period, anchor, live: chosen === null, basis, from, to, valid, all, select, day, setChosen, setBasis, setDates,
    label: all ? "All time" : !valid ? "" : from === to ? shortDate(from) : shortDate(from) + " to " + shortDate(to) };
}

export function PeriodControls({ range, today, businessDate, financial, allowAll = false }) {
  const { period, anchor, basis, from, to, valid, all } = range;
  const [picking, setPicking] = useState(false);
  const presets = ["Today", "Last 7 days", "This month", ...(allowAll ? ["All time"] : [])];
  const selected = period === "Day" && range.live ? "Today" : period;
  const advanced = ["Day", "Week", "Month", "Year"];
  return <div className="financial-period">
    <div className="report-controls">
      <div className="report-period" role="group" aria-label="Date range">
        {presets.map(p => <button key={p} aria-pressed={p === selected}
          onClick={() => p === "Today" ? range.day(null, "activity") : range.select(p)}>{p}</button>)}
        <button className="calendar-trigger" aria-haspopup="dialog" aria-pressed={selected === "Calendar"}
          onClick={() => setPicking(true)}><Icon name="calendar" size={17} />Calendar</button>
      </div>
      <select aria-label="More dates" value={advanced.includes(selected) ? selected : ""}
        onChange={e => e.target.value === "business" ? range.day(businessDate, "business") : range.select(e.target.value)}>
        <option value="" disabled>More dates</option>
        {advanced.map(p => <option key={p} value={p}>Choose {p.toLowerCase()}</option>)}
        {financial && <option value="business">Open business day</option>}
      </select>
    </div>
    {picking && <RangeCalendar today={today} from={valid && !all ? from : ""} to={valid && !all ? to : ""}
      close={() => setPicking(false)} onApply={dates => {range.setDates(dates); range.select("Calendar");}} />}
    <div className="period-fields">
      {advanced.includes(selected) &&
        <label className="field">{period === "Day" ? "Date" : period + " containing"}
          <input type="date" min="0001-01-01" max="9999-12-31" value={anchor} onChange={e => range.setChosen(e.target.value)} />
        </label>}
    </div>
    {!valid ? <p className="error" role="alert">{from && to && from > to ?
      "The end date must be on or after the start date." : "Choose a date range of 1 to 366 days."}</p> :
      <div className="range-caption">
        <strong>{range.label}</strong>
        {financial && !all && <select aria-label="Date basis" value={basis} onChange={e => range.setBasis(e.target.value)}>
          <option value="activity">Activity date</option>
          <option value="business">Business date</option>
        </select>}
        {financial && businessDate !== today && <span>Open business day &middot; {shortDate(businessDate)}</span>}
      </div>}
  </div>;
}
