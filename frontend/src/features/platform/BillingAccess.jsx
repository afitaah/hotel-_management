import React,{useState} from "react";
import {cents,decimal} from "./BillingReview";
import {Button,Modal,Panel} from "../../shared/ui";

const levels=[["hidden","Hidden","Hotel operations only"],["view","View only","Terms and invoices"],["manager","Billing manager","Also reminders and disputes"]];
const label=level=>levels.find(l=>l[0]===level)?.[1];

export function BillingAccess({business,hotel,close,save}){
  const members=business.members.filter(m=>m.hotel_id===hotel.id);
  const [member,pick]=useState(null);
  const [level,choose]=useState("hidden");
  const [search,filter]=useState("");
  const [error,fail]=useState("");
  const [busy,wait]=useState(false);
  const [all,spread]=useState(false);
  const targets=member?business.members.filter(m=>m.user_id===member.user_id && (all||m.hotel_id===hotel.id) && m.level!==level):[];
  async function submit(e){
    e.preventDefault();
    if(busy || !targets.length)return;
    wait(true);
    try{
      await save("billing-access",{tenant_id:business.id,hotel_id:hotel.id,user_id:member.user_id,
        targets:targets.map(m=>({hotel_id:m.hotel_id,revision:m.revision})),level,
        reason:e.target.elements.reason.value,confirmed:true});
    }catch(err){fail(err.message);wait(false);}
  }
  return <Modal title="Billing access" subtitle={business.name+" · "+hotel.name} close={()=>!busy && close()}>
    <form className="modal-form" onSubmit={submit}>
      <div className="modal-body platform-form">
        {!member?<><p>Choose a team member with dashboard access. New accounts start hidden. Billing managers can update their own contact address.</p>
          <input type="search" placeholder="Find a member" aria-label="Find a member" value={search} onChange={e=>filter(e.target.value)}/>
          {members.filter(m=>(m.name+" "+m.email).toLowerCase().includes(search.toLowerCase())).map(m=>
            <div key={m.user_id} className="platform-line"><div><strong>{m.name}</strong><small>{m.email}</small><small>{label(m.level)} {m.level==="manager" && " · "+m.contact_email}</small></div>
              <Button kind="secondary" onClick={()=>{pick(m);choose(m.level);}}>Edit access</Button></div>)}
          {!members.length && <p>Add a member with dashboard access first.</p>}</>:<>
          <strong>{member.name} · {member.email}</strong>
          <div className="pricing-models">{levels.map(([id,title,hint])=><label key={id}>
            <input type="radio" name="level" checked={level===id} onChange={()=>choose(id)}/><span><b>{title}</b><small>{hint}</small></span></label>)}</div>
          <label className="check-label"><input type="checkbox" checked={all} onChange={e=>spread(e.target.checked)}/>Apply across current branches this member can access</label>
          <p>Changes · {targets.map(t=>business.hotels.find(h=>h.id===t.hotel_id)?.name).join(", ")||"None"}</p>
          <label className="field">Reason<input name="reason" required minLength={3} maxLength={200}/></label>
          <label className="check-label" key={level+all}><input required type="checkbox"/>I confirm this change for the listed branches.</label>
          {error && <p role="alert" className="error">{error}</p>}
        </>}
      </div>
      <div className="modal-footer"><Button kind="secondary" disabled={busy} onClick={close}>Close</Button>
        {member && <Button type="submit" disabled={busy||!targets.length}>Save access</Button>}</div>
    </form>
  </Modal>;
}

function Contact({row,api,refresh}){
  const [error,fail]=useState("");
  const [busy,wait]=useState(false);
  async function submit(e){
    e.preventDefault();
    if(busy)return;
    wait(true);
    try{
      await api("owner-contact",{email:e.target.elements.email.value,revision:row.revision});
      refresh();
    }catch(err){fail(err.message);wait(false);}
  }
  return <details><summary>Billing contact · {row.contact_email}</summary>
    <form className="platform-form" onSubmit={submit}>
      <label className="field">Billing email for {row.hotel}<input name="email" type="email" required maxLength={254} defaultValue={row.contact_email}/></label>
      <small>Contact only. Your login stays the same. Reminders remain in the app.</small>
      {error && <p role="alert">{error}</p>}
      <Button type="submit" disabled={busy}>Save billing contact</Button>
    </form></details>;
}

export function MyTerms({rows,api,refresh}){
  return <Panel title="My subscription" subtitle="Balances and terms for authorized branches. Switch hotels to open another branch’s invoices.">
    {rows.length>1 && <div className="platform-line"><b>Total outstanding · {rows[0].currency} {decimal(rows.reduce((sum,row)=>sum+cents(row.outstanding),0n))}</b></div>}
    {rows.map(r=><div key={r.hotel_id} className="platform-line">
      <div><strong>{r.hotel} · {label(r.level)} {r.selected && " · Selected"}</strong>
        {r.contact_email && <Contact row={r} api={api} refresh={refresh}/>}
        {r.terms.map((t,i)=><small key={i}>
          {t.current_month<t.starts?"Scheduled":t.current_month>t.last_month?"Ended":t.current_month===t.last_month?"Ends this month":"Active"}
          {" · "}{t.plan} · {t.starts} through {t.last_month} · {t.coverage==="hotel"?"Monthly fee":"Branch share"} {t.currency} {t.amount}
          {Number(t.commission_rate)>0 && " + "+t.commission_rate+"% of room sales"} · {t.grace_days} grace days
        </small>)}
        {!r.terms.length && <small>No agreement yet</small>}</div>
      <b>Outstanding {r.currency} {r.outstanding}</b>
    </div>)}
  </Panel>;
}
