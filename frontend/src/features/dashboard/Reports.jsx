import React, { useState } from "react";
import { Button, PageHead, Table } from "../../shared/ui";
import { money } from "../../shared/format";
import { useData } from "../../shared/useData";
import { breakdown } from "../expenses/Expenses";
import { PeriodControls, usePeriod, shortDate } from "./PeriodControls";
import { reportTypes, datedReport, reportValue, totals } from "./reportTypes";

export function Reports({ api, context, date, c, has, version, go }) {
  const available = reportTypes.filter(r => r.financial
    ? (r.id === "expenses" ? context.finance?.expense_reports : context.finance?.reports)
    : has(r.permission));
  const [type, choose] = useState("");
  const report = available.find(r => r.id === type) || available[0];
  if (!report) return <p>No reports are available for this role.</p>;
  return <div className="reports">
    <PageHead eyebrow={context.info.hotel} title="Reports"
      description={"Today, " + shortDate(context.info.hotel_today)}
      action={<Button kind="secondary" onClick={() => go("/dashboard")}>Overview</Button>} />
    <ReportView key={context.info.hotel_id} {...{report,available,choose,api,version}}
      canExport={!report.financial || (report.id === "expenses" ? context.finance?.export_expenses : context.finance?.export)}
      today={context.info.hotel_today} businessDate={date} currency={c} hotel={context.info.hotel} />
  </div>;
}

function ReportView({ available, choose, canExport, report: original, api, version, hotel, today, businessDate, currency }) {
  const range = usePeriod(today);
  const { from, to, valid, basis } = range;
  const report = datedReport(original, basis);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const path = valid ? "reports?" + new URLSearchParams({type:report.id,from,to,...(report.financial ? {basis} : {})}) : "";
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
      setFailure(path);
    } finally { setBusy(false); }
  };
  return <section className="panel report-sheet">
    <div className="panel-head">
      <select aria-label="Choose report" className="report-picker" value={report.id} onChange={e => choose(e.target.value)}>
        {[true,false].map(financial => {
          const group = available.filter(r => r.financial === financial);
          return group.length ? <optgroup key={String(financial)} label={financial ? "Finance" : "Operations"}>
            {group.map(r => <option key={r.id} value={r.id}>{r.title}</option>)}
          </optgroup> : null;
        })}
      </select>
      {canExport && <div className="overview-actions">{["Excel","PDF"].map(format =>
        <Button key={format} kind="secondary" disabled={busy || !ready || !rows.length}
          onClick={() => download(format)}>{format}</Button>)}</div>}
    </div>
    <PeriodControls {...{range, today, businessDate}} financial={report.financial} />
    {!valid ? null :
      error ? <p className="error" role="alert">{error}</p> :
      !ready ? <p className="empty" role="status">Loading report…</p> : <>
        {failure === path && <p className="error">Export failed. Refresh and try again.</p>}
        {rows.length > 0 && report.sums.length > 0 && <dl className="overview-values financial-totals">
          {report.columns.filter(([k]) => k in sum).map(([k,label]) =>
            <div key={k} data-total={k}><dt>{label}</dt><dd>{value(k,sum[k])}</dd></div>)}</dl>}
        {report.id==="expenses" && rows.length>0 && <div className="expense-breakdown">
          {breakdown(rows).map(([name,amount])=><div key={name}><span>{name}</span><b>{money(amount/100,currency)}</b>
            <progress aria-label={name} value={amount} max={Math.round(sum.amount*100)}/></div>)}
        </div>}
        <Table compact columns={report.id==="expenses"?[
          basis === "activity" ? ["Paid on","day"] : ["Business date",r=><>{r.day}<small>Paid on {r.paid_date}</small></>],
          ["Reason / Paid to",r=><>{r.reason}<small>{r.payee}</small></>],
          ["Category","category"],["Paid by",r=><>{r.paid_by}<small>Recorded by {r.recorder}</small></>],
          ["Method",r=><>{r.method}<small>{r.receipt_no}</small></>],
          ["Amount",r=><strong>{value("amount",r.amount)}</strong>]
        ]:report.columns.map(([k,label]) => [label,r => report.sums.includes(k) ? <span className="report-number">{value(k,r[k])}</span> : k === "day" ? shortDate(r[k]) : value(k,r[k])])}
          rows={rows} empty="No records in this range. Try another date." />
      </>}
    <details className="report-info" key={report.id}>
      <summary>About this report</summary><p>{report.description}</p>
    </details>
  </section>;
}
