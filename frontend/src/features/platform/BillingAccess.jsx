import React,{useState} from "react";
import {cents,decimal} from "./BillingReview";
import {Button,Modal,Panel} from "../../shared/ui";

const levels=[["hidden","Hidden","Hotel operations only"],["view","View only","Terms and invoices"],["manager","Billing manager","Also reminders and disputes"]];
const label=level=>levels.find(l=>l[0]===level)?.[1];

export function accessRows(businesses,query="",filter="visible"){
  const needle=query.trim().toLowerCase();
  const matches=(...values)=>values.some(v=>v?.toLowerCase().includes(needle));
  return businesses.flatMap(business=>{
    const byHotel=new Map(business.hotels.map(h=>[h.id,[]]));
    for(const m of business.members)byHotel.get(m.hotel_id)?.push(m);
    return business.hotels.flatMap(hotel=>{
      const members=byHotel.get(hotel.id);
      const visible=members.filter(m=>m.level!=="hidden");
      const managers=visible.filter(m=>m.level==="manager").length;
      const branchMatch=matches(business.name,business.code,hotel.name,hotel.code);
      const listed=(filter==="all"?members:visible).filter(m=>branchMatch||matches(m.name,m.email));
      if(!branchMatch && !listed.length)return [];
      if(filter==="review" && managers && !visible.some(m=>m.inherited))return [];
      return [{business,hotel,listed,managers,visible:visible.length,hidden:members.length-visible.length}];
    });
  });
}

export function AccessReview({businesses,edit}){
  const [query,search]=useState("");
  const [filter,choose]=useState("visible");
  const rows=accessRows(businesses,query,filter);
  return <>
    <div className="team-tools">
      <input type="search" aria-label="Search billing access" placeholder="Business, hotel, name or email" value={query} onChange={e=>search(e.target.value)}/>
      <div className="tabs">{[["visible","Can see billing"],["review","Needs review"],["all","Include hidden"]].map(([id,title])=>
        <button key={id} aria-pressed={filter===id} className={filter===id?"active":""} onClick={()=>choose(id)}>{title}</button>)}</div>
    </div>
    <p className="notice">New members start hidden. Review access carried over from previous owner roles. Counts include all eligible members at each branch.</p>
    {!rows.length && <p className="empty">No matching branches.</p>}
    {rows.map(({business,hotel,listed,managers,visible,hidden})=>
      <Panel key={business.id+hotel.id} title={hotel.name} subtitle={business.name+" · "+visible+" with billing access · "+hidden+" hidden"}
        action={<Button kind="secondary" onClick={()=>edit({op:"billing-access",business,hotel})}>Manage access</Button>}>
        {(!business.active||!hotel.active) && <p className="notice">Inactive branch or business. These assignments are currently suspended.</p>}
        {!managers && <p className="notice">{hotel.manager_required?"Billing manager missing. Assign a replacement.":"Assign a billing manager before scheduling a plan."}</p>}
        {listed.map(m=><div className="platform-line" key={m.user_id}>
          <div><strong>{m.name}</strong><small>{m.email}</small></div>
          <div><b>{label(m.level)}</b>
            {m.inherited && <small>Carried over from owner access</small>}
            {!m.inherited && m.changed_at && <small>{new Date(m.changed_at).toLocaleDateString()} · {m.change_reason}</small>}
          </div>
          <Button kind="secondary" onClick={()=>edit({op:"billing-access",business,hotel,initial:m})}>Review access</Button>
        </div>)}
      </Panel>)}
  </>;
}

export function BillingAccess({business,hotel,initial=null,close,save}){
  const members=business.members.filter(m=>m.hotel_id===hotel.id);
  const [member,pick]=useState(initial);
  const [level,choose]=useState(initial?.level||"hidden");
  const [search,filter]=useState("");
  const [error,fail]=useState("");
  const [busy,wait]=useState(false);
  const [all,spread]=useState(false);
  const targets=member?business.members.filter(m=>m.user_id===member.user_id && (all||m.hotel_id===hotel.id) && m.level!==level):[];
  const blocked=targets.some(t=>t.level==="manager" && business.hotels.find(h=>h.id===t.hotel_id)?.manager_required &&
    !business.members.some(m=>m.hotel_id===t.hotel_id && m.user_id!==t.user_id && m.level==="manager"));
  async function submit(e){
    e.preventDefault();
    if(busy || blocked || !targets.length)return;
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
          <small>Current access · {label(member.level)}{member.inherited?" · Carried over from owner access":""}</small>
          <div className="pricing-models">{levels.map(([id,title,hint])=><label key={id}>
            <input type="radio" name="level" checked={level===id} onChange={()=>choose(id)}/><span><b>{title}</b><small>{hint}</small></span></label>)}</div>
          <label className="check-label"><input type="checkbox" checked={all} onChange={e=>spread(e.target.checked)}/>Apply across current branches this member can access</label>
          {!targets.length && <small>No changes selected.</small>}
          {targets.map(t=><div key={t.hotel_id}><strong>{business.hotels.find(h=>h.id===t.hotel_id)?.name}</strong>
            <p>{label(t.level)} → {label(level)}</p></div>)}
          {blocked && <p className="error" role="alert">Assign a replacement before removing the last billing manager for a branch with an agreement or outstanding balance.</p>}
          <label className="field">Reason<input name="reason" required minLength={3} maxLength={200}/></label>
          <label className="check-label" key={level+all}><input required type="checkbox"/>I confirm this change for the listed branches.</label>
          {error && <p role="alert" className="error">{error}</p>}
        </>}
      </div>
      <div className="modal-footer"><Button kind="secondary" disabled={busy} onClick={close}>Close</Button>
        {member && <Button type="submit" disabled={busy||blocked||!targets.length}>Save access</Button>}</div>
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
