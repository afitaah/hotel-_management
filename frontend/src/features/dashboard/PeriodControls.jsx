import React, { useState } from "react";
import { periodRange } from "./reportTypes";
import "./financial.css";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day:"numeric", month:"short", year:"numeric", timeZone:"UTC",
});
export const shortDate = date => date ? dateFormat.format(new Date(date)) : "";


export function usePeriod(today, initial = "Last 7 days") {
  const [period, setPeriod] = useState(initial);
  const [chosen, setChosen] = useState(null);
  const [custom, setCustom] = useState([today, today]);
  const [basis, setBasis] = useState("activity");
  const anchor = chosen ?? today;
  const all = period === "All time";
  const [from, to] = period === "Custom" ? custom : periodRange(period, anchor);
  const days = 1 + (Date.parse(to) - Date.parse(from)) / 86400000;
  const valid = all || (days >= 1 && days <= 366);
  function select(next) {
    if (next === "Day" && anchor === today) setChosen(today);
    if (next === "Custom" && period !== "Custom") setCustom([from || today, to || today]);
    if (next === "This month" || next === "Last 7 days" || next === "All time") setChosen(null);
    else if (period === "Custom" || !anchor) setChosen(from || today);
    setPeriod(next);
  }
  function day(value, mode) {
    setPeriod("Day");
    setChosen(value);
    setBasis(mode);
  }
  return { period, anchor, live: chosen === null, basis, from, to, valid, all, select, day, setChosen, setBasis, setCustom,
    label: all ? "All time" : !valid ? "" : from === to ? shortDate(from) : shortDate(from) + " to " + shortDate(to) };
}

export function PeriodControls({ range, today, businessDate, financial, allowAll = false }) {
  const { period, anchor, basis, from, to, valid, all } = range;
  const presets = ["Today", "Last 7 days", "This month", ...(allowAll ? ["All time"] : []), "Custom"];
  const selected = period === "Day" && range.live ? "Today" : period;
  const advanced = ["Day", "Week", "Month", "Year"];
  return <div className="financial-period">
    <div className="report-controls">
      <div className="report-period" role="group" aria-label="Date range">
        {presets.map(p => <button key={p} aria-pressed={p === selected}
          onClick={() => p === "Today" ? range.day(null, "activity") : range.select(p)}>{p}</button>)}
      </div>
      <select aria-label="More dates" value={advanced.includes(selected) ? selected : ""}
        onChange={e => e.target.value === "business" ? range.day(businessDate, "business") : range.select(e.target.value)}>
        <option value="" disabled>More dates</option>
        {advanced.map(p => <option key={p} value={p}>Choose {p.toLowerCase()}</option>)}
        {financial && <option value="business">Open business day</option>}
      </select>
    </div>
    <div className="period-fields">
      {period === "Custom" ? ["From", "Through"].map((label, i) =>
        <label key={label} className="field">{label}
          <input type="date" min="0001-01-01" max="9999-12-31" value={i ? to : from}
            onChange={e => range.setCustom(i ? [from, e.target.value] : [e.target.value, to])} />
        </label>) : advanced.includes(selected) &&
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
