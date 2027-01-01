import React, { useState } from "react";
import { Button, PageHead, Panel, Table } from "../../shared/ui";
import { money } from "../../shared/format";
import { useData } from "../../shared/useData";
import { breakdown } from "../expenses/Expenses";
import { reportTypes, periodRange, reportValue, totals } from "./reportTypes";

export function Reports({ api, context, date, c, has, version, go }) {
  const available = reportTypes.filter(r => r.financial
    ? (r.id === "expenses" ? context.finance?.expense_reports : context.finance?.reports)
    : has(r.permission));
  const [type, choose] = useState("");
  const report = available.find(r => r.id === type) || available[0];
  if (!report) return <p>No reports are available for this role.</p>;
  return <div className="reports">
    <PageHead eyebrow={context.info.hotel} title="Reports"
      description={"Hotel today " + context.info.hotel_today + "  /  Business date " + date}
      action={<Button kind="secondary" onClick={() => go("/dashboard")}>Overview</Button>} />
    <div className="report-tabs">{available.map(r =>
      <button key={r.id} aria-pressed={report === r} onClick={() => choose(r.id)}>{r.title}</button>)}</div>
    <ReportView key={report.financial ? "ledger" : "calendar"} {...{report,api,version}}
      canExport={!report.financial || (report.id === "expenses" ? context.finance?.export_expenses : context.finance?.export)}
      today={context.info.hotel_today} businessDate={date} currency={c} hotel={context.info.hotel} />
  </div>;
}

function ReportView({ canExport, report, api, version, hotel, today, businessDate, currency }) {
  const [period, setPeriod] = useState("Day");
  const [chosenDate, setAnchor] = useState(null);
  const anchor = chosenDate ?? (report.financial ? businessDate : today);
  const [custom, setCustom] = useState([today,today]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [from,to] = period === "Custom" ? custom : /^\d{4}-\d{2}-\d{2}$/.test(anchor) ? periodRange(period, anchor) : ["",""];
  const valid = from && to && from <= to && Date.parse(to)-Date.parse(from) <= 365*86400000;
  const path = valid ? "reports?" + new URLSearchParams({type:report.id,from,to}) : "";
  const {data,loading,error} = useData(api,path ? [path] : [],version);
  const rows = data[path] || [];
  const ready = valid && !loading && !error && !!data[path];
  const sum = totals(report,rows);
  const value = (key,v) => reportValue(report,key,v,currency);
  const download = async format => {
    if (!canExport || busy || !ready) return;
    setBusy(true);
    setFailure("");
    try {
      const { exportReport } = await import("./exportReport");
      const approved = report.financial ? await api(path+"&export="+format) : rows;
      await exportReport({format,report,rows:approved,hotel,from,to,currency});
    } catch {
      setFailure("Export failed. Refresh and try again.");
    } finally { setBusy(false); }
  };
  function changePeriod(p) {
    if (p === "Custom") setCustom([from || today,to || today]);
    else if (period === "Custom" || !anchor) setAnchor(from || today);
    setPeriod(p);
  }
  return <Panel title={report.title} subtitle={report.description}>
    <div className="report-controls">
      <div className="report-period">{["Day","Week","Month","Year","Custom"].map(p =>
        <button key={p} aria-pressed={p === period} onClick={() => changePeriod(p)}>{p}</button>)}</div>
      {period === "Custom" ? ["From","Through"].map((label,i) =>
        <label key={label} className="field">{label}<input type="date" value={custom[i]}
          onChange={e => setCustom(i ? [from,e.target.value] : [e.target.value,to])} /></label>) :
        <label className="field">{period === "Day" ? "Date" : period + " containing"}
          <input type="date" value={anchor} onChange={e => setAnchor(e.target.value)} /></label>}
      <button className="text-btn" onClick={() => {setPeriod("Day");setAnchor(today);}}>Today</button>
      {report.financial && businessDate !== today && <button className="text-btn"
        onClick={() => {setPeriod("Day");setAnchor(null);}}>Business date</button>}
    </div>
    {!valid ? <p className="error">Choose a date range of 1 to 366 days.</p> :
      error ? <p className="error" role="alert">{error}</p> :
      !ready ? <p className="empty" role="status">Loading report…</p> : <>
        <div className="report-bar"><strong>{from === to ? from : from + " – " + to}</strong>
          <div className="overview-actions">{canExport && ["Excel","PDF"].map(format =>
            <Button key={format} kind="secondary" disabled={busy || !rows.length}
              onClick={() => download(format)}>{format}</Button>)}</div></div>
        {failure && <p className="error">{failure}</p>}
        {rows.length > 0 && report.sums.length > 0 && <dl className="overview-values">
          {report.columns.filter(([k]) => k in sum).map(([k,label]) =>
            <div key={k}><dt>{label}</dt><dd>{value(k,sum[k])}</dd></div>)}</dl>}
        {report.id==="expenses" && rows.length>0 && <div className="expense-breakdown">
          {breakdown(rows).map(([name,amount])=><div key={name}><span>{name}</span><b>{money(amount/100,currency)}</b>
            <progress aria-label={name} value={amount} max={Math.round(sum.amount*100)}/></div>)}
        </div>}
        <Table compact={report.id==="expenses"} columns={report.id==="expenses"?[
          ["Business date",r=><>{r.day}<small>Paid on {r.paid_date}</small></>],
          ["Reason / Paid to",r=><>{r.reason}<small>{r.payee}</small></>],
          ["Category","category"],["Paid by",r=><>{r.paid_by}<small>Recorded by {r.recorder}</small></>],
          ["Method",r=><>{r.method}<small>{r.receipt_no}</small></>],
          ["Amount",r=><strong>{value("amount",r.amount)}</strong>]
        ]:report.columns.map(([k,label]) => [label,r => value(k,r[k])])}
          rows={rows} empty="No records for this period." />
      </>}
  </Panel>;
}
