import React, {useState} from "react";
import {Button, Modal, PageHead, Panel, Table} from "../../shared/ui";
import {useData} from "../../shared/useData";

const price = p => p.currency+" "+p.amount;
const end = a => a.stopped_from || a.ends;

export function shiftMonth(month, change) {
  if (!/^\d{4}-\d{2}$/.test(month) || !Number.isInteger(change) || Math.abs(change)>60) return "";
  const [year,m] = month.split("-").map(Number);
  const n = year*12 + m-1 + change;
  return Math.floor(n/12)+"-"+String(n%12+1).padStart(2,"0");
}

export function termStatus(a) {
  if (a.starts===end(a)) return "Cancelled";
  if (a.current_month>=end(a)) return "Ended";
  return a.starts>a.current_month ? "Scheduled" : "Active";
}

export function draftMonths(a, drafts) {
  const pending=[];
  for (let m=a.starts; m<end(a) && m<a.current_month; m=shiftMonth(m,1)) {
    if (!drafts.some(d=>d.agreement_id===a.id && d.month===m)) pending.push(m);
  }
  return pending;
}

const actions = {
  "subscription-plan":"Create plan",
  "agreement":"Schedule agreement",
  "stop-agreement":"Stop agreement",
  "subscription-draft":"Save draft"
};

function Editor({selection,close,save}) {
  const {op,business,hotel,term,plans,currency,month}=selection;
  const [form,setForm]=useState({month,months:"12",currency,accepted:false});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const change=(key,value)=>setForm({...form,accepted:false,[key]:value});
  const chosen=plans?.find(p=>p.id===form.plan_id);
  const field=(label,key,props={})=><label className="field">{label}
    <input required value={form[key]??""} onChange={e=>change(key,e.target.value)} {...props}/>
  </label>;
  async function submit(e) {
    e.preventDefault();
    if(busy)return;
    setBusy(true);
    setError("");
    try {
      await save(op, {
        ...form, tenant_id:business?.id, hotel_id:hotel?.id, agreement_id:term?.id,
        payer:business?.name,property_name:hotel?.name
      });
    } catch(err) {setError(err.message);setBusy(false);}
  }
  return <Modal title={actions[op]} subtitle={hotel?hotel.name+" · "+business.name:"Fixed monthly pricing"} close={()=>!busy && close()}>
    <form className="modal-form" onSubmit={submit}>
      <div className="modal-body platform-form">
        {op==="subscription-plan" && <>
          {field("Plan name","name",{maxLength:80,placeholder:"Example · Standard"})}
          {field("Monthly amount per hotel ("+currency+")","amount",{type:"number",min:"0.01",step:"0.01",max:"999999999999.99"})}
          <p>Prices are permanent. Create a new named plan for a different rate. No hotel will be enrolled automatically.</p>
        </>}
        {op==="agreement" && <>
          <strong>Paid by {business.name}</strong>
          <div className="platform-options">{plans.map(p=><label className="check-label" key={p.id}>
            <input type="radio" name="plan" required checked={p.id===form.plan_id} onChange={()=>change("plan_id",p.id)}/>
            {p.name} · {price(p)} per month
          </label>)}</div>
          {field("First service month","month",{type:"month",min:business.next_month})}
          {field("Duration in months","months",{type:"number",min:1,max:60,step:1})}
          {chosen && form.month && Number(form.months)>=1 && Number(form.months)<=60 &&
            <div className="notice">First draft · {price(chosen)} for {form.month}, available in {shiftMonth(form.month,1)}.
              Last service month · {shiftMonth(form.month,Number(form.months)-1)}. No automatic renewal.</div>}
          {field("Owner acceptance reference","acceptance",{minLength:3,maxLength:200,placeholder:"Signed agreement number"})}
          <label className="check-label"><input type="checkbox" required checked={form.accepted} onChange={e=>change("accepted",e.target.checked)}/>
            I verified that the owner accepted these terms.</label>
        </>}
        {op==="stop-agreement" && <>
          <p>{term.plan} · {price(term)} per month</p>
          {field("First month without this fee","month",{type:"month",min:month,max:shiftMonth(term.ends,-1)})}
          <p>{form.month===term.starts?"This cancels the scheduled agreement.":"Earlier months and drafts stay unchanged."} Hotel operations will continue.</p>
        </>}
        {op==="subscription-draft" && <>
          <p>Service month · {month}</p>
          <strong>{term.property_name} · {term.plan}</strong>
          <p>Bill to {term.payer}</p>
          <h3>Monthly fee · {price(term)}</h3>
          <p>The draft saves this amount before any software taxes. It creates no debt, sends no invoice and collects no money.</p>
        </>}
        {error && <div className="error" role="alert">{error}</div>}
      </div>
      <div className="modal-footer">
        <Button kind="secondary" disabled={busy} onClick={close}>Cancel</Button>
        <Button type="submit" disabled={busy}>{busy?"Saving…":actions[op]}</Button>
      </div>
    </form>
  </Modal>;
}

function HotelTerms({business,hotel,plans,edit}) {
  const terms=business.agreements.filter(a=>a.hotel_id===hotel.id);
  const choices=plans.filter(p=>p.currency===business.currency);
  const live=terms.filter(a=>["Active","Scheduled"].includes(termStatus(a)));
  const start=live.reduce((latest,a)=>end(a)>latest?end(a):latest,business.next_month);
  return <Panel title={hotel.name} subtitle={business.name+" · "+hotel.code+" · "+business.currency}
    action={business.active && hotel.active && choices.length>0 ?
      <Button kind="secondary" onClick={()=>edit({op:"agreement",hotel,business,plans:choices,month:start})}>
        {live.length?"Schedule next term":"Assign plan"}
      </Button> : null}>
    {!live.length && <div className="platform-line">No active or scheduled agreement.</div>}
    {terms.map(term=>{
      const pending=draftMonths(term,business.drafts);
      const firstStop=term.starts>term.current_month?term.starts:shiftMonth(term.current_month,1);
      return <div key={term.id} className="platform-line">
        <div><strong>{term.plan} · {price(term)} / month</strong>
          <small>{termStatus(term)} · {term.starts===end(term)?term.starts:term.starts+" through "+shiftMonth(end(term),-1)}</small>
          <small>Owner approval · {term.acceptance}</small>
        </div>
        {pending.length>0 && <Button onClick={()=>edit({op:"subscription-draft",hotel,business,term,month:pending[0]})}>
          Review draft · {pending[0]}
        </Button>}
        {!term.stopped_from && firstStop<term.ends && <Button kind="secondary" onClick={()=>edit({op:"stop-agreement",hotel,business,term,month:firstStop})}>Stop agreement</Button>}
      </div>;
    })}
  </Panel>;
}

export function Subscriptions({api,version,refresh,onBack}) {
  const {data,loading,error}=useData(api,["subscriptions"],version);
  const {plans=[],businesses=[]}=data.subscriptions || {};
  const [tab,switchTab]=useState("Hotels");
  const [query,search]=useState("");
  const [selection,edit]=useState(null);
  const [notice,setNotice]=useState("");
  const currencies=[...new Set(businesses.map(b=>b.currency))].sort();
  const hotels=businesses.flatMap(b=>b.hotels.map(h=>({hotel:h,business:b}))).filter(({hotel:h,business:b})=>
    [h.name,h.code,b.name].some(s=>s.toLowerCase().includes(query.trim().toLowerCase())));
  const drafts=businesses.flatMap(b=>b.drafts).sort((a,b)=>b.month.localeCompare(a.month));
  async function save(op,body) {
    await api(op,body);
    setNotice({"agreement":"Agreement scheduled.","subscription-plan":"Plan saved. Choose a hotel to assign it.",
      "stop-agreement":"Stop date saved.","subscription-draft":"Draft saved for review."}[op]);
    edit(null);
    if(op==="subscription-draft")switchTab("Drafts");
    refresh();
  }
  return <div className="platform-home">
    <PageHead eyebrow="PLATFORM ADMINISTRATION" title="Subscriptions" description="Set fixed monthly terms per hotel. Drafts are for internal review only."
      action={<Button kind="secondary" onClick={onBack}>Back to businesses</Button>}/>
    <div className="team-tools"><div className="tabs">{["Hotels","Plans","Drafts"].map(name=>
      <button key={name} aria-pressed={tab===name} className={tab===name?"active":""} onClick={()=>{switchTab(name);setNotice("");}}>{name}</button>)}</div>
      {tab==="Hotels" && <input type="search" aria-label="Find hotel or business" placeholder="Find hotel or business" value={query} onChange={e=>search(e.target.value)}/>}
    </div>
    {notice && <p className="notice" role="status">{notice}</p>}
    {loading ? <div className="loading-line"/> : error ? <p className="error" role="alert">{error}</p> :
      !businesses.length ? <p className="empty">Register a business first.</p> : <>
      {tab==="Hotels" && <>
        {currencies.some(c=>!plans.some(p=>p.currency===c)) &&
          <p className="notice">A hotel needs a plan in its own currency. <button className="text-btn" onClick={()=>switchTab("Plans")}>Set up plans</button></p>}
        {!hotels.length && <p className="empty">No matching hotels.</p>}
        {hotels.map(row=><HotelTerms key={row.hotel.id} {...row} plans={plans} edit={edit}/>)}
      </>}
      {tab==="Plans" && currencies.map(currency=><Panel key={currency} title={currency+" plans"} subtitle="One monthly price per hotel"
        action={["ETB","USD"].includes(currency)?<Button icon="plus" onClick={()=>edit({op:"subscription-plan",currency})}>Create plan</Button>:<span>Currency unavailable for billing</span>}>
        <Table rows={plans.filter(p=>p.currency===currency)} columns={[["Plan","name"],["Monthly fee",price]]} empty="No plans yet."/>
      </Panel>)}
      {tab==="Drafts" && <Panel title="Draft history" subtitle="Original fees before tax. Issued invoices and payments are tracked under Invoices.">
        <Table rows={drafts} empty="Review a completed service month under Hotels to save a draft." columns={[
          ["Month","month"],["Hotel","property_name"],["Payer","payer"],["Plan","plan_name"],["Draft fee",price]
        ]}/>
      </Panel>}
      {selection && <Editor selection={selection} close={()=>edit(null)} save={save}/>}
    </>}
  </div>;
}
