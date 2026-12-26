import "./agreements.css";
import React, {useState} from "react";
import {Button, Icon, Modal, PageHead, Panel, Table} from "../../shared/ui";
import {useData} from "../../shared/useData";
import {AccessReview,BillingAccess} from "./BillingAccess";
import {cents,decimal} from "./BillingReview";

const price = p => p.currency+" "+p.amount;
const variable = p => Number(p?.commission_rate)>0;
export function termsPrice(p) {
  if(!variable(p))return price(p);
  return (Number(p.amount)>0?price(p)+" + ":"")+p.commission_rate+"% of room sales";
}
const models=[["fixed","Fixed","One fee each month"],["commission","Commission","Only a share of room sales"],["hybrid","Hybrid","Monthly fee plus commission"]];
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

export function renewalDue(term,terms){
  return termStatus(term)==="Active" && end(term)===shiftMonth(term.current_month,1)
    && !terms.some(next=>next.starts===end(term) && next.starts<end(next));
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

function Editor({selection,close,save,api}) {
  const {op,business,hotel,term,plans,currency,month}=selection;
  const [form,setForm]=useState({month,months:"12",currency,model:"fixed",accepted:false,coverage:"hotel",grace_days:"0",hotel_ids:hotel?[hotel.id]:[]});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [quote,setQuote]=useState(null);
  const [attempt,retry]=useState(0);
  const needsQuote=op==="subscription-draft" && variable(term);
  React.useEffect(()=>{
    if (!needsQuote)return;
    let alive=true;
    setError("");setQuote(null);
    api("subscription-quote",{month,tenant_id:business.id,hotel_id:hotel.id,agreement_id:term.id})
      .then(q=>{if(alive)setQuote(q);})
      .catch(e=>{if(alive)setError(e.message);});
    return ()=>{alive=false;};
  },[api,business,hotel,month,term,needsQuote,attempt]);
  const change=(key,value)=>setForm({...form,accepted:false,
    ...(key==="plan_id"?{room_basis_confirmed:false}:{}),[key]:value});
  const chosen=plans?.find(p=>p.id===form.plan_id);
  const branches=business?.hotels.filter(h=>h.active && (form.coverage==="company"||form.hotel_ids.includes(h.id))).sort((a,b)=>a.id.localeCompare(b.id))||[];
  const missing=branches.filter(h=>!business.members.some(m=>m.hotel_id===h.id && m.level==="manager"));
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
        ...form,group_id:term?.group_id,replace_id:selection.replace?.id,hotel_ids:branches.map(h=>h.id), tenant_id:business?.id, hotel_id:hotel?.id, agreement_id:term?.id,
        ...(op==="subscription-plan"?{amount:form.model==="commission"?"0":form.amount,
          commission_rate:form.model==="fixed"?"0":form.commission_rate}:{}),
        quote_id:quote?.quote_id,
        payer:business?.name,property_name:hotel?.name
      });
    } catch(err) {setError(err.message);setBusy(false);}
  }
  return <Modal title={actions[op]} subtitle={hotel?hotel.name+" · "+business.name:"Monthly pricing · "+currency} close={()=>!busy && close()}>
    <form className="modal-form" onSubmit={submit}>
      <div className="modal-body platform-form">
        {op==="subscription-plan" && <>
          {field("Plan name","name",{maxLength:80,placeholder:"Example · Standard"})}
          <div className="pricing-models" role="group" aria-label="Pricing model">
            {models.map(([model,title,hint])=><label key={model}>
              <input type="radio" name="price-model" checked={form.model===model} onChange={()=>change("model",model)}/>
              <span><b>{title}</b><small>{hint}</small></span>
            </label>)}
          </div>
          {form.model!=="commission" && field("Monthly amount per hotel ("+currency+")","amount",{type:"number",min:"0.01",step:"0.01",max:"999999999999.99"})}
          {form.model!=="fixed" && <>
            {field("Room commission (%)","commission_rate",{type:"number",min:"0.01",step:"0.01",max:"100"})}
            <p>Based on verified room nights after the month closes. Guest payments, extras and separate tax lines are excluded.</p>
          </>}
          <p>Prices are permanent. Create a new named plan for a different rate. No hotel will be enrolled automatically.</p>
        </>}
        {op==="agreement" && <>
          <strong>Paid by {business.name}</strong>
          {selection.replace?<p>Replace {selection.replace.plan} from the first service month below. Both changes will be saved together.</p>:
          business.hotels.filter(h=>h.active).length<2 ? <p>Applies to {hotel.name} only.</p> :
          <div className="pricing-models">{[["hotel","This hotel"],["selected","Selected branches"],["company","All active branches"]].map(([value,title])=>
            <label key={value}><input type="radio" name="coverage" checked={form.coverage===value}
              onChange={()=>setForm({...form,coverage:value,hotel_ids:[hotel.id],accepted:false})}/><b>{title}</b></label>)}</div>}
          {form.coverage==="selected" && business.hotels.filter(h=>h.active).map(h=>
            <label key={h.id} className="check-label"><input type="checkbox" disabled={h.id===hotel.id} checked={form.hotel_ids.includes(h.id)}
            onChange={e=>change("hotel_ids",e.target.checked?[...form.hotel_ids,h.id]:form.hotel_ids.filter(id=>id!==h.id))}/>{h.name}</label>)}
          {form.coverage!=="hotel" && <p>One fixed fee split equally across current branches. Commission uses each branch’s room sales. Future branches need separate approval.</p>}
          {missing.length>0 && <p role="alert" className="error">Assign a billing manager first · {missing.map(h=>h.name).join(", ")}</p>}
          {form.coverage!=="hotel" && branches.length<2 && <p>Choose at least two active branches.</p>}
          <div className="platform-options">{plans.map(p=><label className="check-label" key={p.id}>
            <input type="radio" name="plan" required checked={p.id===form.plan_id} onChange={()=>change("plan_id",p.id)}/>
            {p.name} · {termsPrice(p)} per month
          </label>)}</div>
          {chosen && form.coverage!=="hotel" && branches.map((h,i)=>{
            const base=cents(chosen.amount),n=BigInt(branches.length);
            return <small key={h.id}>{h.name} · {chosen.currency} {decimal(base/n+(BigInt(i)<base%n?1n:0n))} {variable(chosen)&&"+ "+chosen.commission_rate+"%"}</small>;
          })}
          {field("First service month","month",{type:"month",min:business.next_month,...(selection.replace?{max:shiftMonth(selection.replace.ends,-1)}:{})})}
          {field("Grace days after due date","grace_days",{type:"number",min:0,max:90,step:1})}
          <small>Pauses overdue reminders only. Hotel access continues.</small>
          {field("Duration in months","months",{type:"number",min:1,max:60,step:1})}
          <button className="text-btn" type="button" onClick={()=>change("months","12")}>Use one year · billed monthly</button>
          {chosen && Number(form.months)===12 && <strong>Annual fixed fees before tax · {chosen.currency} {decimal(cents(chosen.amount)*12n)}
            {variable(chosen) && " plus monthly room commission based on actual sales"}</strong>}
          {chosen && form.month && Number(form.months)>=1 && Number(form.months)<=60 &&
            <div className="notice">First draft · {termsPrice(chosen)} for {form.month}, review from {shiftMonth(form.month,1)}.
              Last service month · {shiftMonth(form.month,Number(form.months)-1)}. No automatic renewal.</div>}
          {variable(chosen) && <label className="check-label"><input type="checkbox" required checked={!!form.room_basis_confirmed} onChange={e=>change("room_basis_confirmed",e.target.checked)}/>
            The owner agreed to share sales for billing. Room rates exclude taxes and bundled services.</label>}
          {field("Owner acceptance reference","acceptance",{minLength:3,maxLength:200,placeholder:"Signed agreement number"})}
          <label className="check-label"><input type="checkbox" required checked={form.accepted} onChange={e=>change("accepted",e.target.checked)}/>
            I verified that the owner accepted these terms.</label>
        </>}
        {op==="stop-agreement" && <>
          {term.group_id && <p className="notice">Stops this shared agreement for all covered branches · {business.agreements.filter(t=>t.group_id===term.group_id).map(t=>t.property_name).join(", ")}</p>}
          <p>{term.plan} · {termsPrice(term)} per month</p>
          {field("First month without this fee","month",{type:"month",min:month,max:shiftMonth(term.ends,-1)})}
          <p>{form.month===term.starts?"This cancels the scheduled agreement.":"Earlier months and drafts stay unchanged."} Hotel operations will continue.</p>
        </>}
        {op==="subscription-draft" && <>
          <p>Service month · {month}</p>
          <strong>{term.property_name} · {term.plan}</strong>
          <p>Bill to {term.payer}</p>
          {needsQuote && !quote && !error && <p role="status">Checking closed days and room postings…</p>}
          {quote && <>
            <p>{quote.charged_nights} charged nights · {term.currency} {quote.room_sales} × {quote.commission_rate}% = {quote.commission_amount}</p>
            <p>Monthly base {quote.fixed} + commission {quote.commission_amount}</p>
            {quote.daily_sales.length>0 && <details><summary>Daily room sales</summary>
              <Table rows={quote.daily_sales} columns={[["Night","day"],["Rooms","nights"],["Sales","sales"]]}/>
            </details>}
            <label className="check-label"><input type="checkbox" required checked={!!form.verified} onChange={e=>change("verified",e.target.checked)}/>
              I reconciled the eligible room sales against the hotel records.</label>
          </>}
          {(!needsQuote || quote) && <><h3>Monthly fee · {term.currency} {quote?.total??term.amount}</h3>
            <p>{quote?.total==="0.00"?"No fee is due. Saving closes this month without issuing an invoice.":"The draft saves the fee before software tax. It creates no debt and collects no money."}</p></>}
        </>}
        {error && <div className="error" role="alert">{error}</div>}
        {needsQuote && error && <Button kind="secondary" onClick={()=>{change("verified",false);retry(n=>n+1);}}>Recheck month</Button>}
      </div>
      <div className="modal-footer">
        <Button kind="secondary" disabled={busy} onClick={close}>Cancel</Button>
        <Button type="submit" disabled={busy || (op==="agreement" && (missing.length>0 || (form.coverage!=="hotel" && branches.length<2))) || (needsQuote && (!quote || !!error))}>{busy?"Saving…":actions[op]}</Button>
      </div>
    </form>
  </Modal>;
}

function Recheck({row,api,close}) {
  const [quote,setQuote]=useState(null);
  const [error,fail]=useState("");
  React.useEffect(()=>{
    let alive=true;
    api("subscription-quote",{tenant_id:row.tenant_id,hotel_id:row.hotel_id,agreement_id:row.agreement_id,month:row.month})
      .then(q=>{if(alive)setQuote(q);}).catch(e=>{if(alive)fail(e.message);});
    return ()=>{alive=false;};
  },[row,api]);
  return <Modal title="Recheck room sales" subtitle={row.property_name+" · "+row.month} close={close}>
    <div className="modal-body platform-form">
      {error ? <div className="error" role="alert">{error}</div> : quote?.saved ? <>
        <strong>{quote.saved.changed?"Room postings have changed":"Room postings match the saved draft"}</strong>
        <p>Verified room sales · {row.currency} {quote.room_sales} × {quote.commission_rate}%</p>
        <p>Saved fee {quote.saved.amount} · Recalculated fee {quote.total}</p>
        <b>Difference before tax · {row.currency} {quote.saved.delta}</b>
        {quote.saved.changed && <p>Reconcile the difference before issuing. For an issued invoice, open a dispute under Invoices and review any credit with a second operator.</p>}
      </> : <p role="status">Checking room postings…</p>}
      <small>This check leaves the saved draft and invoice unchanged.</small>
    </div>
    <div className="modal-footer"><Button onClick={close}>Done</Button></div>
  </Modal>;
}

const monthName = (month,style="long") => new Date(month+"-01T00:00:00Z")
  .toLocaleDateString("en-US",{month:style,year:"numeric",timeZone:"UTC"});

export function agreementSummary(term) {
  // The API returns an exclusive end month and the branch's own fixed share.
  const index = month => Number(month.slice(0,4))*12 + Number(month.slice(5));
  const months = index(end(term))-index(term.starts);
  if (!months) return {months,period:"Cancelled before start"};
  const last = shiftMonth(end(term),-1);
  const first = monthName(term.starts,"short");
  const period = months===1 ? monthName(last) :
    (term.starts.slice(0,4)===last.slice(0,4) ? first.slice(0,3) : first)+" ? "+monthName(last,"short");
  const fixed = cents(term.amount);
  const sum = term.currency+" "+decimal(fixed*BigInt(months));
  const total = !variable(term) ? sum : fixed ? sum+" + commission" : "Varies by month";
  return {months,period,total,last};
}

function Agreement({term,terms,business,hotel,plans,edit,sales,primary}) {
  const {months,period,total,last}=agreementSummary(term);
  const status=termStatus(term);
  const pending=draftMonths(term,business.drafts);
  const firstStop=term.starts>term.current_month?term.starts:shiftMonth(term.current_month,1);
  const canStop=!term.stopped_from && firstStop<term.ends;
  const shared=term.group_id && business.agreements.filter(t=>t.group_id===term.group_id).map(t=>t.property_name);
  const history=status==="Ended" || status==="Cancelled";
  return <section className="agreement-term">
    {!primary && <div className="agreement-row">
      <strong>{term.plan} ? {period}</strong><span className="term-badge" data-state={status}>{status}</span>
    </div>}
    {!history && <div className="agreement-facts">
      <div><b>{shared?"Branch monthly fee":"Monthly fee"}</b><strong>{termsPrice(term)}</strong><small>{term.plan}</small></div>
      <div><b>Service period</b><strong>{period}</strong><small>{months} {months===1?"month":"months"} ? Billed monthly</small></div>
      <div><b>{shared?"Branch total before tax":"Total before tax"}</b><strong>{total}</strong>
        <small>{variable(term) ? term.commission_rate+"% of monthly room sales" : price(term)+" ? "+months+" "+(months===1?"month":"months")}</small></div>
    </div>}
    {primary}
    {renewalDue(term,terms) && <p className="notice">Ends this month. No next term scheduled.</p>}
    {pending.length>0 && <div className="agreement-row">
      {variable(term) && !sales ? <small>Sales permission required for review</small> :
        <Button onClick={()=>edit({op:"subscription-draft",hotel,business,term,month:pending[0]})}>Review draft ? {monthName(pending[0])}</Button>}
    </div>}
    <details>
      <summary>Agreement details<Icon name="arrow" size={17}/></summary>
      <dl>
        <dt>Who pays</dt><dd>{term.payer}</dd>
        <dt>Coverage</dt><dd>{shared ? "Shared agreement ? "+shared.join(", ") : hotel.name+" only"}</dd>
        {history && <><dt>Monthly terms</dt><dd>{termsPrice(term)}</dd></>}
        {history && months>0 && <><dt>Total before tax</dt><dd>{total}</dd></>}
        <dt>Owner approval reference</dt><dd>{term.acceptance}</dd>
        <dt>Payment reminders</dt><dd>{term.grace_days ? "Wait "+term.grace_days+" extra "+(term.grace_days===1?"day":"days")+" after the due date before reminders." : "No grace period. Reminders can start the day after payment is due."}</dd>
        {status==="Scheduled" && <><dt>First billing review</dt><dd>Review {monthName(term.starts)} in {monthName(shiftMonth(term.starts,1))}.</dd></>}
        {!history && <><dt>Last service month</dt><dd>{monthName(last)} ? No automatic renewal</dd></>}
      </dl>
      {canStop && <div className="agreement-row">
        {!shared && status==="Active" && <Button kind="secondary" onClick={()=>edit({op:"agreement",hotel,business,plans,month:firstStop,replace:term})}>Change plan</Button>}
        <Button kind="danger" onClick={()=>edit({op:"stop-agreement",hotel,business,term,month:firstStop})}>Stop agreement</Button>
      </div>}
    </details>
  </section>;
}

function HotelTerms({business,hotel,plans,edit,sales}) {
  const terms=business.agreements.filter(a=>a.hotel_id===hotel.id);
  const choices=plans.filter(p=>p.currency===business.currency);
  const live=terms.filter(a=>["Active","Scheduled"].includes(termStatus(a))).sort((a,b)=>a.starts.localeCompare(b.starts));
  const start=live.reduce((latest,a)=>end(a)>latest?end(a):latest,business.next_month);
  const managers=business.members.filter(m=>m.hotel_id===hotel.id && m.level==="manager").map(m=>m.name);
  const current=live[0];
  const status=current ? termStatus(current) : "No plan";
  const managerRow=<div className="agreement-row">
    <div className="agreement-person">
      <span className="avatar">{managers.length ? managers[0].slice(0,1).toUpperCase() : <Icon name="users"/>}</span>
      <div><strong>{managers.length ? managers.join(", ")+" ? Billing manager"+(managers.length>1?"s":"") : "No billing manager"}</strong>
        <small>{managers.length ? "Handles payment reminders and disputes." : "Assign a billing manager before scheduling an agreement."}</small></div>
    </div>
    <Button kind="secondary" onClick={()=>edit({op:"billing-access",business,hotel})}>Manage billing access</Button>
  </div>;
  const renderTerm=term=><Agreement key={term.id} {...{term,terms,business,hotel,edit,sales}} plans={choices} primary={term===current ? managerRow : null}/>;
  return <article className="panel hotel-agreement">
    <div className="agreement-row">
      <div className="agreement-person"><span className="metric-icon"><Icon name="hotel" size={25}/></span>
        <div><h2>{hotel.name}</h2><small>{business.name!==hotel.name && business.name+" ? "}{hotel.code==="MAIN"?"Main branch":hotel.code} ? {business.currency}</small></div>
      </div>
      <span className="term-badge" data-state={status}>{current && <Icon name="calendar" size={15}/>}{status}</span>
    </div>
    {current ? live.map(renderTerm) : managerRow}
    {terms.filter(t=>!live.includes(t)).map(renderTerm)}
    <div className="agreement-row agreement-next">
      <div><strong>{!current ? "No active or scheduled agreement" : status==="Scheduled" ? "Starts in "+monthName(current.starts) : "Active since "+monthName(current.starts)}</strong>
        {current && <small>{live.length>1 ? "Next term starts in "+monthName(live[1].starts)+". " : ""}Ends in {monthName(shiftMonth(end(live[live.length-1]),-1))}. Renewal is manual.</small>}
      </div>
      {business.active && hotel.active && choices.length>0 && <Button disabled={!managers.length} onClick={()=>edit({op:"agreement",hotel,business,plans:choices,month:start})}>
        {current?"Schedule next term":"Assign plan"}
      </Button>}
    </div>
  </article>;
}

export function Subscriptions({api,version,refresh,onBack,initialCode=""}) {
  const {data,loading,error}=useData(api,["subscriptions"],version);
  const {plans=[],businesses=[]}=data.subscriptions || {};
  const [tab,switchTab]=useState("Hotels");
  const [query,search]=useState(initialCode);
  const [selection,edit]=useState(null);
  const [notice,setNotice]=useState("");
  const currencies=[...new Set(businesses.map(b=>b.currency))].sort();
  const hotels=businesses.flatMap(b=>b.hotels.map(h=>({hotel:h,business:b}))).filter(({hotel:h,business:b})=>
    [h.name,h.code,b.name,b.code].some(s=>s.toLowerCase().includes(query.trim().toLowerCase())));
  const drafts=businesses.flatMap(b=>b.drafts.map(d=>({...d,tenant_id:b.id}))).sort((a,b)=>b.month.localeCompare(a.month));
  async function save(op,body) {
    await api(op,body);
    setNotice({"billing-access":"Billing access updated.","agreement":"Agreement scheduled.","subscription-plan":"Plan saved. Choose a hotel to assign it.",
      "stop-agreement":"Stop date saved.","subscription-draft":"Draft saved for review."}[op]);
    edit(null);
    if(op==="subscription-draft")switchTab("Drafts");
    refresh();
  }
  return <div className="platform-home">
    <PageHead eyebrow="PLATFORM ADMINISTRATION" title="Subscriptions" description="Choose fixed, commission or hybrid pricing for each hotel."
      action={<Button kind="secondary" onClick={onBack}>Back to businesses</Button>}/>
    <div className="team-tools"><div className="tabs">{["Hotels","Plans","Drafts","Access review"].map(name=>
      <button key={name} aria-pressed={tab===name} className={tab===name?"active":""} onClick={()=>{switchTab(name);setNotice("");}}>{name}</button>)}</div>
      {tab==="Hotels" && <input type="search" aria-label="Find hotel or business" placeholder="Find hotel or business" value={query} onChange={e=>search(e.target.value)}/>}
    </div>
    {notice && <p className="notice" role="status">{notice}</p>}
    {loading ? <div className="loading-line"/> : error ? <p className="error" role="alert">{error}</p> :
      !businesses.length ? <p className="empty">Register a business first.</p> : <>
      {tab==="Access review" && <AccessReview businesses={businesses} edit={edit}/>}
      {tab==="Hotels" && <>
        {currencies.some(c=>!plans.some(p=>p.currency===c)) &&
          <p className="notice">A hotel needs a plan in its own currency. <button className="text-btn" onClick={()=>switchTab("Plans")}>Set up plans</button></p>}
        {!hotels.length && <p className="empty">No matching hotels.</p>}
        {hotels.map(row=><HotelTerms key={row.hotel.id} {...row} plans={plans} edit={edit} sales={data.subscriptions.sales}/>)}
      </>}
      {tab==="Plans" && currencies.map(currency=><Panel key={currency} title={currency+" plans"} subtitle="Pricing per hotel per month"
        action={["ETB","USD"].includes(currency)?<Button icon="plus" onClick={()=>edit({op:"subscription-plan",currency})}>Create plan</Button>:<span>Currency unavailable for billing</span>}>
        <Table rows={plans.filter(p=>p.currency===currency)} columns={[["Plan","name"],["Monthly terms",termsPrice]]} empty="No plans yet."/>
      </Panel>)}
      {tab==="Drafts" && <Panel title="Draft history" subtitle="Original fees before tax. Issued invoices and payments are tracked under Invoices.">
        <Table rows={drafts} empty="Review a completed service month under Hotels to save a draft." columns={[
          ["Month","month"],["Hotel","property_name"],["Payer","payer"],["Plan","plan_name"],["Commission",d=>variable(d)?d.commission_amount:"—"],["Draft fee",price],
          ["Review",d=>variable(d) && data.subscriptions.sales ? <button className="text-btn" onClick={()=>edit({recheck:d})}>Recheck sales</button>:"—"]
        ]}/>
      </Panel>}
      {selection?.recheck ? <Recheck row={selection.recheck} api={api} close={()=>edit(null)}/> :
        selection?.op==="billing-access" ? <BillingAccess {...selection} close={()=>edit(null)} save={save}/> : selection && <Editor selection={selection} close={()=>edit(null)} save={save} api={api}/>}
    </>}
  </div>;
}
