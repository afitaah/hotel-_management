import React, {useState} from "react";
import {InvoiceBook} from "../platform/InvoiceBook";
import { Button, PageHead, Panel } from "../../shared/ui";
import { useData } from "../../shared/useData";
import { PeriodControls, usePeriod, shortDate } from "./PeriodControls";
import { money } from "../../shared/format";

export function Dashboard({ data, context, has, go, c, loading,api,version }) {
  const [billing,showBilling]=useState(false);
  if (billing && context.owner_invoices) return <InvoiceBook key={context.info.hotel_id} owner manager={context.billing_level==="manager"} api={api} version={version} onBack={()=>showBilling(false)}/>;
  const d = data["dashboard?period=all&basis=activity"] || data.dashboard;
  const menus = [...context.menus, ...(context.management_index || [])];
  const can = route => menus.some(m => m.route === route);
  if (!d) return <p role="status">{loading ? "Loading overview..." : "Overview unavailable. Refresh to try again."}</p>;
  const today = d.today || context.info.hotel_today;
  const day = d.business_date || context.info.business_date;
  const lag = (Date.parse(today) - Date.parse(day)) / 86400000;
  const finance = context.finance?.reports && d.collections != null && d.outstanding != null;
  const spending = has("expenses.view") && d.expenses != null;
  const occupancy = d.rooms ? Math.round(d.occupied * 100 / d.rooms) + "%" : "N/A";
  const notices = [
    [d.overdue > 0, d.overdue + (d.overdue === 1 ? " overdue stay" : " overdue stays"), "/stays", "Review stays"],
    [d.late_arrivals > 0, d.late_arrivals + (d.late_arrivals === 1 ? " past arrival" : " past arrivals") + " awaiting a decision", "/reservations", "Review arrivals"],
    [finance && d.outstanding > 0, money(d.outstanding, c) + " outstanding", "/folios", "Guest accounts"],
    [lag !== 0, "Business date is " + Math.abs(lag) + (Math.abs(lag) === 1 ? " day " : " days ") +
      (lag > 0 ? "behind" : "ahead"), "/night-audit", "Night audit"],
  ].filter(([visible]) => visible);
  const link = (route, title) => can(route) ?
    <button className="text-btn" onClick={() => go(route)}>{title}</button> : null;
  return <div className="hotel-overview" aria-busy={loading}>
    <PageHead eyebrow="HOTEL OVERVIEW" title={context.info.hotel}
      description={"Today, " + shortDate(today)}
      action={<div className="overview-actions">
        {context.owner_invoices && <Button kind="secondary" onClick={()=>showBilling(true)}>HotelHub invoices</Button>}
        {can("/reports") && <Button kind="secondary" icon="reports" onClick={() => go("/reports")}>Reports</Button>}
        {can("/reservations") && <Button icon="calendar" onClick={() => go("/reservations")}>Reservations</Button>}
      </div>} />
    {context.owner_invoices && context.invoice_reminders>0 &&
      <button className="text-btn" onClick={()=>showBilling(true)}>Review HotelHub invoices due within 3 days or overdue ({context.invoice_reminders})</button>}
    <Panel title="Rooms now" action={link("/rooms","Room board")}>
      <dl className="overview-values">
        {[["Active rooms", d.rooms], ["Occupied", d.occupied], ["Ready", d.clean], ["Occupancy", occupancy]]
          .map(([name,value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
      </dl>
      <div className="overview-line"><span>{d.reserved} reserved</span><span>{d.blocked} unavailable or awaiting cleaning</span></div>
    </Panel>
    {(finance || spending) && <FinancialSummary key={context.info.hotel_id}
      {...{finance, spending, today, day, c, link, api, version, d}} />}
    <div className="overview-bottom">
      <Panel title="Needs attention">
        {notices.length ? notices.map(([,message,route,caption]) =>
          <div className="overview-notice" key={route}><span>{message}</span>{link(route,caption)}</div>) :
          <p className="overview-line">No outstanding alerts.</p>}
      </Panel>
      <Panel title="Today at reception" action={link("/stays","Stay Management")}>
        <div className="overview-notice"><span>Expected arrivals</span><b>{d.arrivals}</b></div>
        <div className="overview-notice"><span>Departures due</span><b>{d.departures}</b></div>
      </Panel>
    </div>
  </div>;
}


function FinancialSummary({ finance, spending, today, day, c, link, api, version, d }) {
  const range = usePeriod(today, "All time");
  const { all, from, to, valid, basis, label } = range;
  const path = !all && valid ? "dashboard?" + new URLSearchParams({from, to, basis}) : "";
  const { data, loading, error } = useData(api, path ? [path] : [], version);
  const summary = all ? d : data[path];
  const ready = valid && (all || (!loading && !error && summary));
  const values = ready ? [
    ...(finance ? [["Collected", summary.collections, "", "collected"], ["Posted charges", summary.revenue]] : []),
    ...(spending ? [["Expenses", summary.expenses]] : []),
    ...(finance && spending ? [["Net movement", summary.net_movement, "Collected less expenses"]] : []),
    ...(finance ? [["Outstanding now", d.outstanding, "All open accounts", "balance"]] : []),
  ] : [];
  return <>
    <Panel title="Financial summary" action={finance && link("/folios", "Guest accounts")}>
      <PeriodControls range={range} today={today} businessDate={day} financial allowAll />
      {valid && !all && error && <p className="error" role="alert">{error}</p>}
      {valid && !all && !error && !ready && <p className="overview-line" role="status">Loading totals...</p>}
      {ready && <dl className="overview-values finance financial-totals" aria-live="polite">
        {values.map(([name, amount, note, key]) => <div key={name} data-total={key}>
          <dt>{name}</dt><dd>{money(amount, c)}</dd>{note && <small>{note}</small>}
        </div>)}
      </dl>}
    </Panel>
    {spending && ready && <Panel title="Recent expenses" subtitle={label} action={link("/expenses","View expenses")}>
      {summary.recent_expenses?.length ? summary.recent_expenses.map((r,i) =>
        <div key={i} className="overview-notice expense-recent"><div><strong>{r.reason}</strong>
          <small>{shortDate(r.day)} &middot; {r.category} &middot; Paid to {r.payee} by {r.paid_by}</small></div><b>{money(r.amount,c)}</b></div>) :
        <p className="overview-line">No expenses recorded for this period.</p>}
    </Panel>}
  </>;
}
