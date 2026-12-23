import React, {useState} from "react";
import {Button,Modal,Table} from "../../shared/ui";
import {useData} from "../../shared/useData";

export const needsSetup = hotel => hotel.active && (!hotel.rooms || !hotel.types || !hotel.booking_staff);

export function HotelAccess({business,hotel,close,enter}) {
  const [reason,choose]=useState("");
  const [notes,write]=useState("");
  const [busy,wait]=useState(false);
  const [error,fail]=useState("");
  const purpose=reason==="Other"?notes.trim():[reason,notes.trim()].filter(Boolean).join(" - ");
  async function submit(e) {
    e.preventDefault();
    if(!reason || purpose.length<3 || busy)return;
    wait(true);
    try {await enter({tenant_id:business.id,hotel_id:hotel.id,reason:purpose,destination:reason});}
    catch(err){fail(err.message);wait(false);}
  }
  return <Modal title={hotel.name} subtitle={business.name+" · "+hotel.code} close={()=>!busy && close()}>
    <form className="modal-form" onSubmit={submit}>
      <div className="modal-body platform-form">
        {!hotel.active && <p className="notice">This hotel is inactive. Only reactivation is available.</p>}
        <h3>Why are you entering this hotel?</h3>
        <div className="platform-options">{(hotel.active?["Initial setup","Staff management","Configuration","Customer support","Troubleshooting","Other"]:["Reactivate hotel"]).map(r=>
          <button key={r} type="button" onClick={()=>choose(r)} aria-pressed={reason===r}>{r}</button>)}</div>
        <label className="field">{reason==="Other"?"Reason":"Notes (optional)"}
          <input value={notes} maxLength={300} onChange={e=>write(e.target.value)} /></label>
        <p>You stay signed in as yourself. This visit and its reason are recorded. Access expires in two hours.</p>
        {error && <div role="alert" className="error">{error}</div>}
      </div>
      <div className="modal-footer"><Button kind="secondary" disabled={busy} onClick={close}>Cancel</Button>
        <Button type="submit" disabled={busy || !reason || purpose.length<3}>{busy?"Entering...":"Enter hotel"}</Button></div>
    </form>
  </Modal>;
}

export function Activity({api,business,version}) {
  const path="activity?id="+business.id;
  const {data,error,loading}=useData(api,[path],version);
  return <div className="platform-section">
    <h3>Recent platform activity</h3><p>Latest 100 records for {business.name}</p>
    {error?<div className="error">{error}</div>:<Table compact loading={loading} rows={data[path] || []}
      columns={[["When",r=>new Date(r.created_at).toLocaleString()],["Administrator","actor"],["Action","action"],["Target","target"],["Reason","reason"],["Result","result"]]} />}
  </div>;
}

export function BusinessServices({api,business,version,ask,save}) {
  const [state,set]=useState({});
  const [busy,wait]=useState(false);
  React.useEffect(()=>{
    let live=true;
    api("business-detail",{id:business.id}).then(result=>{if(live)set(result);})
      .catch(e=>{if(live)set({error:e.message});});
    return ()=>{live=false;};
  },[api,business.id,version]);
  async function toggle(item) {
    const next=!item.entitled;
    if(!await ask((next?"Include ":"Remove ")+item.title+"?",business.name+" · "+
      (next?"Staff can enable this service in Settings → Modules.":"This turns off the service across all hotels in this business."))) return;
    wait(true);
    try {await save("entitle-module",{tenant_id:business.id,code:item.code,entitled:next,reason:next?"Add service to business":"Remove service from business"});}
    catch(e){set(prev=>({...prev,error:e.message}));}
    finally{wait(false);}
  }
  return <div className="platform-section">
    <h3>Services for {business.name}</h3>
    <p>Changes apply to every property. Enable included services in hotel Settings → Modules.</p>
    {state.error && <div className="error">{state.error}</div>}
    {!state.modules && !state.error && <p>Loading services…</p>}
    {state.modules?.filter(m=>m.ready).map(m=><div className="platform-line" key={m.code}>
      <div><b>{m.title}</b><small>{m.core?"Included · Always on":m.enabled?"Included · On":m.entitled?"Included · Off":"Outside plan"}</small></div>
      {!m.core && state.can_manage_entitlements && <Button disabled={busy} kind="secondary" onClick={()=>toggle(m)}>{m.entitled?"Remove":"Include"}</Button>}
    </div>)}
  </div>;
}

export function ManagementBar({scope,exit,go,context}) {
  const [now,tick]=useState(Date.now);
  React.useEffect(()=>{
    const timer=setInterval(()=>tick(Date.now()),15000);
    return ()=>clearInterval(timer);
  },[]);
  const minutes=Math.ceil((Date.parse(scope.expiresAt)-now)/60000);
  const routes=[...(context?.menus||[]),...(context?.management_index||[])];
  const can=path=>routes.some(m=>m.route===path);
  return <div className="management-bar">
    <div><b>{scope.businessName} / {scope.hotelName}</b>
      <small>{scope.reason} · {minutes>0?minutes+" min remaining":"Session expired"}</small></div>
    {can("/rooms") && <button className="text-btn" onClick={()=>go("/rooms")}>Rooms & rates</button>}
    {can("/settings") && <button className="text-btn" onClick={()=>go("/settings")}>Team & settings</button>}
    <Button kind="secondary" onClick={exit}>Exit hotel</Button>
  </div>;
}
