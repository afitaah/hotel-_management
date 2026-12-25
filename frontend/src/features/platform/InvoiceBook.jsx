import React,{useState} from "react";
import {Button,Metric,Modal,PageHead,Panel,Table} from "../../shared/ui";
import {useData} from "../../shared/useData";
import {nextDate,pretty} from "../../shared/format";
import "./platform.css";
import {MyTerms} from "./BillingAccess";
import {cents,decimal,reminder,Statements,ReceiptCheck} from "./BillingReview";

const labels={
  issue:"Issue invoice",payment:"Record payment",credit_request:"Request credit",
  reverse_request:"Request reversal",approve:"Approve correction",reject:"Reject correction",
  dispute:"Open dispute",resolve:"Resolve dispute"
};
export function invoiceQuote(row,settings) {
  const base=cents(row.subtotal);
  const tax=(base*cents(settings.tax_percent)+5000n)/10000n;
  let due=row.today;
  for(let i=0;i<settings.due_days;i++)due=nextDate(due);
  return {total:decimal(base+tax),tax:decimal(tax),due};
}

export function calculationText(c){
  return "Room sales "+c.base+" × "+c.rate+"% = "+c.commission+" commission · Fixed fee "+c.fixed;
}

function download(row){
  const text=[
    row.issuer,"Invoice #"+row.number,"Issued "+row.issued+" · Due "+row.due_date,
    "Payer "+row.payer,"Hotel "+row.property_name,"Service month "+row.month,
    ...(row.calculation?[calculationText(row.calculation),row.calculation.nights+" charged nights"]:[]),
    row.plan_name+" · "+row.currency+" "+row.subtotal,"Tax "+row.tax_percent+"% · "+row.tax,
    "Total "+row.currency+" "+row.total,"","Account activity as of "+row.today,
    ...row.events.filter(e=>["payment","reverse","credit"].includes(e.kind)).map(e=>
      [e.posted,"#"+e.number,pretty(e.kind),e.method,row.currency,e.amount].filter(Boolean).join(" ")),
    "Balance "+row.currency+" "+row.balance
  ].join("\r\n");
  const url=URL.createObjectURL(new Blob([text],{type:"text/plain;charset=utf-8"}));
  const link=document.createElement("a");
  link.href=url;link.download="HotelHub-invoice-"+row.number+".txt";link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function ActionForm({action,row,settings,back,save}){
  const {kind,event}=action;
  const [form,set]=useState({method:"CASH",amount:row.balance,confirmed:false});
  const [error,fail]=useState("");
  const [busy,wait]=useState(false);
  const change=(key,value)=>set({...form,confirmed:false,[key]:value});
  const quote=kind==="issue" ? invoiceQuote(row,settings) : null;
  async function submit(e){
    e.preventDefault();
    if (busy)return;
    wait(true);
    try{
      await save({kind,id:row.id,tenant_id:row.tenant_id,hotel_id:row.hotel_id,version:row.version,
        request_id:action.key,confirmed:form.confirmed,target:event?.number,
        ...(quote?{...settings,today:row.today}:{reason:form.reason}),
        ...(["payment","credit_request"].includes(kind)?{amount:form.amount}:{}),
        ...(kind==="payment"?{method:form.method,reference:form.reference}:{})});
    }catch(err){fail(err.message);wait(false);}
  }
  return <form className="modal-form" onSubmit={submit}>
    <div className="modal-body platform-form">
      <b>{row.payer} · {row.plan_name} · {row.month}</b>
      {quote ? <>
        <p>{settings.issuer} · Issue date {row.today} · Due {quote.due}</p>
        <p>Fee {row.subtotal} + tax {settings.tax_percent}% ({quote.tax})</p>
        <h3>Total {row.currency} {quote.total}</h3>
        <p>Issuing creates an outstanding balance visible to the owner. This action cannot be undone.</p>
      </> : <p>Invoice #{row.number} · Outstanding {row.currency} {row.balance}</p>}
      {event && <p>#{event.number} · {pretty(event.kind)} · {event.amount} {row.currency} · {event.reason}</p>}
      {["payment","credit_request"].includes(kind) && <label className="field">Amount ({row.currency})
        <input type="number" min="0.01" step="0.01" max={row.balance} required value={form.amount} onChange={e=>change("amount",e.target.value)}/></label>}
      {kind==="payment" ? <>
        <div className="platform-options">{[["CASH","Cash"],["BANK","Bank"],["MOBILE_MANUAL","Mobile · manual"]].map(([id,title])=>
          <label key={id} className="check-label"><input type="radio" name="method" checked={form.method===id} onChange={()=>change("method",id)}/>{title}</label>)}</div>
        <label className="field">Payment reference (optional)<input maxLength={100} value={form.reference||""} onChange={e=>change("reference",e.target.value)}/></label>
        <p>Record funds already received by HotelHub. No money moves through this screen.</p>
      </> : !quote && <label className="field">Reason<input minLength={3} maxLength={300} required value={form.reason||""} onChange={e=>change("reason",e.target.value)}/></label>}
      {kind.endsWith("_request") && <p>A different authorized operator must approve this correction. Reversals correct a receipt and do not send a refund.</p>}
      <label className="check-label"><input type="checkbox" required checked={form.confirmed} onChange={e=>change("confirmed",e.target.checked)}/>
        {kind==="payment"?"I verified receipt of this payment.":"I reviewed and confirm this action."}</label>
      {error && <div role="alert" className="error">{error}</div>}
    </div>
    <div className="modal-footer"><Button kind="secondary" disabled={busy} onClick={back}>Back</Button>
      <Button disabled={busy} type="submit">{busy?"Saving…":labels[kind]}</Button></div>
  </form>;
}

function Details({row,rights,owner,close,save}){
  const [action,set]=useState(null);
  const button=(kind,event)=><Button kind="secondary" onClick={()=>set({kind,event,key:crypto.randomUUID()})}>{labels[kind]}</Button>;
  const due=cents(row.balance)>0n;
  const enabled=!!rights.settings && row.pilot;
  const activity=row.events;
  const pending=e=>!activity.some(d=>d.target===e.number && ["reverse","credit","reject"].includes(d.kind));
  return <Modal title={action?labels[action.kind]:row.number?"Invoice #"+row.number:row.status==="No fee"?"No fee":"Draft invoice"}
    subtitle={row.property_name+" · "+row.month} close={close}>
    {action ? <ActionForm {...{action,row,save}} settings={rights.settings} back={()=>set(null)}/> :
      <div className="modal-body platform-form">
        <strong>{row.payer} · {row.plan_name}</strong>
        {row.calculation && <>
          <p>{calculationText(row.calculation)}</p>
          <details><summary>{row.calculation.nights} charged nights · Daily breakdown</summary>
            <Table rows={row.calculation.days} columns={[["Night","day"],["Rooms","nights"],["Sales","sales"]]} empty="No billable room nights."/>
          </details>
        </>}
        <p>Monthly fee {row.currency} {row.subtotal}</p>
        {!owner && !row.pilot && <p>Billing is disabled for this hotel.</p>}
        {row.status==="No fee" ? <p>No invoice or payment is required.</p> :
        !row.number ? (row.variable_fee && !row.calculation ? <p>Sales access required to issue this draft.</p> :
          enabled && rights.issue ? button("issue") : <p>Awaiting authorized issue.</p>) : <>
          <p>{row.issuer} · Issued {row.issued} · Due {row.due_date}</p>
          <p>Tax {row.tax_percent}% ({row.tax}) · Invoice total {row.total} · Paid {row.paid} · Credits {row.credited}</p>
          <h3>Outstanding {row.currency} {row.balance}</h3>
          {row.reminder_days!=null && <strong>{reminder(row.reminder_days)}</strong>}
          {!owner && rights.collect && <ReceiptCheck row={row}/>}
          <div className="row-actions">
            <Button kind="secondary" onClick={()=>download(row)}>Download statement</Button>
            {enabled && rights.collect && due && !row.disputed && button("payment")}
            {enabled && rights.issue && due && button("credit_request")}
            {(rights.manager || enabled && rights.issue) && !row.disputed && button("dispute")}
            {enabled && rights.issue && row.disputed && button("resolve")}
          </div>
          {row.disputed && <p role="status">Disputed · Collection paused</p>}
          <b>History</b>
          {activity.length===0 && <p>No payments or adjustments yet.</p>}
          {activity.map(e=><div key={e.number}>
            <b>#{e.number} · {pretty(e.kind)} {e.method && "· "+pretty(e.method)}</b>
            <p>{e.posted} {cents(e.amount)>0n && "· "+row.currency+" "+e.amount} {e.reference} {e.reason} {e.target && "· Related #"+e.target}</p>
            {e.kind==="payment" && enabled && rights.collect && !activity.some(r=>r.kind==="reverse_request" && r.target===e.number &&
              !activity.some(d=>d.kind==="reject" && d.target===r.number)) && button("reverse_request",e)}
            {e.kind.endsWith("_request") && pending(e) && (enabled && rights.approve && e.actor!==rights.operator
              ? <div className="row-actions">{button("approve",e)}{button("reject",e)}</div>
              : <small>Awaiting independent review</small>)}
          </div>)}
        </>}
      </div>}
  </Modal>;
}

export function InvoiceBook({api,version,owner=false,manager=false,onBack}){
  const [revision,refresh]=useState(0);
  const [selected,select]=useState(null);
  const [query,search]=useState("");
  const [month,setMonth]=useState("");
  const [tab,show]=useState("Invoices");
  const [notice,message]=useState("");
  const op=owner?"owner-invoices":"invoices";
  const {data,error,loading}=useData(api,owner?[op,"owner-terms"]:[op],version+"-"+revision);
  const rights=owner?{manager}:data[op]||{};
  const rows=owner?data[op]||[]:rights.businesses?.flat()||[];
  const cash=tab==="Receipts";
  const filtered=rows.filter(r=>[r.property_name,r.payer,r.number].some(v=>v?.toLowerCase().includes(query.trim().toLowerCase())));
  const visible=cash ? filtered.flatMap(r=>r.events.filter(e=>["payment","reverse"].includes(e.kind)&&e.posted.startsWith(month))
      .map(e=>({...r,entry:e}))) : filtered.filter(r=>r.month.startsWith(month) &&
        (tab==="Disputes"?r.disputed:tab==="Reminders"?r.reminder_days!=null:true));
  async function save(body){
    const result=await api(owner?"owner-dispute":"invoices",body);
    message("Saved · "+pretty(body.kind)+" #"+result.number);
    select(null);refresh(n=>n+1);
  }
  return <div className="platform-home">
    <PageHead eyebrow={owner?"HOTEL ACCOUNT":"PLATFORM BILLING"} title="HotelHub invoices"
      description="Hotel software fees and payments. Guest accounts are separate."
      action={<Button kind="secondary" onClick={onBack}>{owner?"Back to overview":"Back to businesses"}</Button>}/>
    <div className="team-tools">
      <div className="tabs">{["Invoices","Receipts","Disputes",...(!owner||manager?["Reminders"]:[]),...(owner?[]:["Statements"])].map(name=>
        <button key={name} aria-pressed={tab===name} className={tab===name?"active":""} onClick={()=>show(name)}>{name}</button>)}</div>
      <label>{cash?"Receipt month":"Service month"}<input type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label>
      <input type="search" aria-label="Search invoices" placeholder="Hotel, payer or invoice number" value={query} onChange={e=>search(e.target.value)}/>
      <button className="text-btn" onClick={()=>{search("");setMonth("");}}>Reset filters</button>
    </div>
    {notice && <p className="notice" role="status">{notice}</p>}
    {loading ? <div className="loading-line"/> : error ? <p role="alert" className="error">{error}</p> : <>
      {owner && tab==="Invoices" && <MyTerms api={api} refresh={()=>{message("Billing contact saved.");refresh(n=>n+1);}} rows={data["owner-terms"]||[]}/>}
      {!owner && !rights.settings && <p className="notice">Billing is disabled. You can review existing records.</p>}
      {tab==="Reminders" && <p>In-app reminders start three days before payment is due. Disputed invoices are paused.</p>}
      {tab==="Statements" ? <Statements rows={visible} review={select}/> : !visible.length ?
        <p className="empty">No matching records.</p> : [...new Set(visible.map(r=>r.currency))].map(currency=>{
        const group=visible.filter(r=>r.currency===currency);
        const total=fn=>decimal(group.reduce((sum,r)=>sum+fn(r),0n));
        const view=r=><Button kind="secondary" onClick={()=>select(r.id)}>Review</Button>;
        return <Panel key={currency} title={currency+" · "+tab}
          subtitle={cash?"Net received by posting date, after reversals":"Balances as of today for selected service months. Drafts excluded from totals."}>
          <div className="metrics fee-summary">{cash ?
            <Metric t="Net received" v={total(r=>cents(r.entry.amount)*(r.entry.kind==="reverse"?-1n:1n))}/> :
            <>
              <Metric t="Invoiced" v={total(r=>cents(r.total))}/>
              <Metric t="Paid" v={total(r=>cents(r.paid))}/>
              <Metric t="Credits" v={total(r=>cents(r.credited))}/>
              <Metric t="Outstanding" v={total(r=>cents(r.balance))}/>
              <Metric t="Overdue" v={total(r=>r.status==="Overdue"?cents(r.balance):0n)}/>
            </>}</div>
          <Table rows={group.map(r=>({...r,id:r.entry?.number||r.id,invoice:r}))} columns={[
            ["Hotel",r=><div><b>{r.property_name}</b><div>{r.payer}</div></div>],
            ["Invoice",r=>r.number?"#"+r.number:"Draft"],
            ...(cash?[["Receipt",r=>"#"+r.entry.number],["Date",r=>r.entry.posted],
              ["Method",r=>pretty(r.entry.method||r.entry.kind)],["Amount",r=>(r.entry.kind==="reverse"?"−":"")+r.entry.amount]] :
              [["Month","month"],["Total",r=>r.total||r.subtotal],["Balance","balance"],
                ["Status",r=><div>{r.status+(r.disputed?" · Disputed":"")}{r.reminder_days!=null && <div><b>{reminder(r.reminder_days)}</b> · {r.due_date}</div>}</div>]]),
            ["Action",r=>view(r.invoice)]
          ]}/>
        </Panel>;
      })}
      {selected && rows.some(r=>r.id===selected) && <Details row={rows.find(r=>r.id===selected)} {...{owner,rights,save}} close={()=>select(null)}/>}
    </>}
  </div>;
}
