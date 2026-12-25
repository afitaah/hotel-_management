import React,{useState} from "react";
import {Button,Modal} from "../../shared/ui";
import "./team.css";

function authorized(detail,role,remove){
  if(role.system_role || !(remove?detail.can_revoke_here:detail.can_assign_here))return false;
  if(detail.can_manage_delegation)return true;
  return role.permissions?.length>0 && role.permissions.every(code=>detail.owner_authority?.[code] ||
    detail.allowed_delegations?.some(rule=>rule.hotel_id===detail.scope_hotel_id &&
      rule.permission_code===code && rule.action===(remove?"revoke":"grant")));
}

export function TeamRoles({detail,roles,hotelName,mutate,setDirty,loading,reload}){
  const [search,find]=useState("");
  const [draft,set]=useState(null);
  const [review,show]=useState(false);
  const [confirmed,confirm]=useState(false);
  const [busy,wait]=useState(false);
  const [error,fail]=useState("");
  const hotel=detail.scope_hotel_id;
  const links=(detail.assignments||[]).filter(a=>!a.hotel_id||a.hotel_id===hotel);
  const local=new Set(links.filter(a=>a.hotel_id).map(a=>a.role_id));
  const wide=new Set(links.filter(a=>!a.hotel_id).map(a=>a.role_id));
  const ids=links.map(a=>a.id).sort();
  const snapshot=JSON.stringify([ids,roles.map(r=>[r.id,r.title,[...(r.permissions||[])].sort()]),detail.member.active]);
  const stale=draft && snapshot!==draft.snapshot;
  const touched=draft?.changes||[];
  const last=links.length+touched.reduce((sum,r)=>sum+(r.remove?-1:1),0)===0;
  const matches=roles.filter(r=>(!r.system_role||local.has(r.id)||wide.has(r.id))&&r.title.toLowerCase().includes(search.toLowerCase().trim()))
    .sort((a,b)=>Number(local.has(b.id)||wide.has(b.id))-Number(local.has(a.id)||wide.has(a.id)));
  function toggle(role){
    const changes=touched.some(r=>r.role_id===role.id)?touched.filter(r=>r.role_id!==role.id):
      [...touched,{role_id:role.id,title:role.title,permissions:role.permissions,remove:local.has(role.id)}];
    set(changes.length?{snapshot,changes}:null);
    setDirty(!!changes.length);fail("");confirm(false);
  }
  function reset(){set(null);setDirty(false);show(false);confirm(false);fail("")}
  async function save(){
    if(busy||stale||!draft||(last&&!confirmed))return;
    wait(true);
    try{
      await mutate("team-roles",{user_id:detail.member.id,hotel_id:hotel,changes:touched,expected_assignments:ids,confirm_last:confirmed});
      reset();
    }catch(e){fail(e.message)}
    finally{wait(false)}
  }
  return <section className="team-roles">
    <h3>Roles at {hotelName}</h3>
    <p>{links.length?links.map(a=>a.role+(!a.hotel_id?" (all hotels)":"")).join(" · "):"No roles assigned at this hotel."}</p>
    {detail.member.active&&roles.length>0&&<>
      <input type="search" aria-label="Find a role" placeholder="Find a role" value={search} onChange={e=>find(e.target.value)}/>
      <div className="team-options">{matches.map(r=>{
        const assigned=local.has(r.id), inherited=wide.has(r.id);
        const changed=touched.some(c=>c.role_id===r.id);
        const reason=r.system_role?"Protected":inherited&&!assigned?"All hotels":!authorized(detail,r,assigned)?"Requires additional authority":inherited?"Also assigned at all hotels":"";
        return <label key={r.id}>
          <input type="checkbox" disabled={busy||!!stale||(!assigned&&inherited)||!authorized(detail,r,assigned)}
            checked={changed?!assigned:assigned||inherited} onChange={()=>toggle(r)}/>
          <span>{r.title}{reason&&<small>{reason}</small>}</span>
        </label>
      })}{!matches.length&&<p>No matching staff roles.</p>}</div>
    </>}
    {stale&&<p role="alert">Access changed. Discard your edits and review the latest roles.</p>}
    {draft&&<div className="row-actions">
      <Button kind="secondary" disabled={busy} onClick={reset}>Discard</Button>
      <Button disabled={!!stale||busy||loading} onClick={()=>show(true)}>Review changes ({touched.length})</Button>
    </div>}
    {review&&<Modal title="Review role changes" subtitle={detail.member.name+" · "+hotelName} close={()=>!busy&&show(false)}>
      <div className="modal-body">
        <ul>{touched.map(r=><li key={r.role_id}>{r.remove?"Remove":"Add"} {r.title}</li>)}</ul>
        <p>Other hotels, individual grants and billing access stay unchanged.</p>
        {last&&<label className="team-confirm"><input type="checkbox" checked={confirmed} onChange={e=>confirm(e.target.checked)}/>
          I understand this removes the last role at {hotelName} and may prevent sign-in here.</label>}
        {error&&<div role="alert" className="error">{error} <button className="text-btn" onClick={()=>{reset();reload()}}>Discard and reload</button></div>}
        {stale&&<p role="alert">Access changed. Close this review and discard your edits.</p>}
      </div>
      <div className="modal-footer"><Button kind="secondary" disabled={busy} onClick={()=>show(false)}>Back</Button>
        <Button disabled={busy||loading||!!stale||(last&&!confirmed)} onClick={save}>Save changes</Button></div>
    </Modal>}
  </section>
}
