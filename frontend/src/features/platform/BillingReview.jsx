import React,{useState} from "react";
import {Button,Panel,Table} from "../../shared/ui";

export function cents(value){
  const [whole,part=""]=String(value??"0").split(".");
  return BigInt(whole)*100n+BigInt(part.padEnd(2,"0"));
}
export function decimal(amount){
  return (amount<0n?"−":"")+(amount<0n?-amount:amount).toString().padStart(3,"0").replace(/(..)$/,".$1");
}

export function reminder(days){
  if(days==null)return "";
  if(days===0)return "Due today";
  const n=Math.abs(days), duration=n+(n===1?" day":" days");
  return days<0?duration+" overdue":"Due in "+duration;
}

export function statements(rows){
  const groups=new Map();
  for(const r of rows){
    if(!r.number)continue;
    const id=JSON.stringify([r.tenant_id,r.payer,r.issuer,r.currency]);
    if(!groups.has(id))groups.set(id,{id,payer:r.payer,issuer:r.issuer,currency:r.currency,lines:[],open:0n,held:0n});
    const g=groups.get(id);
    g.lines.push(r);
    g[r.disputed?"held":"open"]+=cents(r.balance);
  }
  return [...groups.values()];
}

export function Statements({rows,review}){
  const groups=statements(rows);
  if(!groups.length)return <p className="empty">No issued invoices for these filters.</p>;
  return groups.map(g=><Panel key={g.id} title={g.payer+" · "+g.currency}
    subtitle={g.issuer+" · Selected invoices only. Review and record each payment separately."}>
    <div className="platform-line"><strong>Open balance {decimal(g.open)}</strong>
      <span>On hold {decimal(g.held)}</span><span>Total balance {decimal(g.open+g.held)}</span></div>
    <Table rows={g.lines} columns={[
      ["Hotel","property_name"],["Month","month"],["Invoice",r=>"#"+r.number],["Due","due_date"],
      ["Balance","balance"],["Status",r=>r.disputed?"On hold":r.status],
      ["Action",r=><Button kind="secondary" onClick={()=>review(r.id)}>Review</Button>]
    ]}/>
  </Panel>);
}

// Match only within the selected invoice. References can recur across businesses.
export function checkReceipt(row,{method,reference,amount,currency}){
  const ref=reference.trim().toLowerCase();
  if(!ref || !/^(0|[1-9]\d{0,13})(\.\d{1,2})?$/.test(amount) || !cents(amount))return "Enter a reference and a positive amount with up to two decimals.";
  const matches=row.events.filter(e=>e.kind==="payment" && e.method===method && e.reference?.trim().toLowerCase()===ref);
  if(matches.length!==1)return "No unique receipt with this method and reference.";
  const payment=matches[0];
  for(const req of row.events.filter(e=>e.kind==="reverse_request" && e.target===payment.number)){
    if(row.events.some(e=>e.kind==="reverse" && e.target===req.number))return "Receipt reversed";
    if(!row.events.some(e=>e.kind==="reject" && e.target===req.number))return "Reversal pending";
  }
  if(row.currency!==currency.trim().toUpperCase() || cents(payment.amount)!==cents(amount))return "Amount or currency differs";
  return "Matches receipt #"+payment.number;
}

export function ReceiptCheck({row}){
  const [form,set]=useState({method:"BANK",reference:"",amount:"",currency:""});
  const [result,show]=useState("");
  function change(key,value){show("");set({...form,[key]:value});}
  return <details><summary>Compare a bank or mobile transfer</summary>
    <form className="platform-form" onSubmit={e=>{e.preventDefault();show(checkReceipt(row,form));}}>
      <p>Use the settled transfer on your provider statement. This local comparison cannot confirm settlement or change balances.</p>
      <div className="row-actions">{["BANK","MOBILE_MANUAL"].map(m=>
        <label key={m}><input type="radio" name="transfer" checked={form.method===m} onChange={()=>change("method",m)}/>
          {m==="BANK"?"Bank":"Mobile"}</label>)}</div>
      {["reference","currency","amount"].map(k=><label className="field" key={k}>Statement {k}
        <input required autoComplete="off" value={form[k]} maxLength={k==="currency"?3:100}
          onChange={e=>change(k,e.target.value)}/></label>)}
      <Button type="submit" kind="secondary">Compare receipt</Button>
      {result && <strong role="status">{result}</strong>}
    </form>
  </details>;
}
