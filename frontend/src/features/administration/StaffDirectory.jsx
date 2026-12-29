import React, { useState } from "react";
import { Button, Modal, PageHead, Panel } from "../../shared/ui";
import "./staff-directory.css";

const descriptions = {
  RECEPTIONIST:"Manage bookings, guests and check-in or checkout.",
  CASHIER:"Review accounts, post charges and collect payments.",
  HOUSEKEEPING:"Start and complete cleaning tasks assigned to you.",
  NIGHT_AUDITOR:"Review stays and close the business day.",
  HOTEL_MANAGER:"Run hotel operations and manage staff at assigned branches.",
};
const statuses = ["All staff", "Active", "Needs a role", "Inactive"];
const statusOf = person => !person.active ? 3 : person.assignments.length ? 1 : 2;
const roleCode = person => (person?.codes[0] || "").replace(/^STAFF_(?!CUSTOM_)/,"");
const snapshot = person => ({
  id:person.id, expected_name:person.name, expected_active:person.active,
  expected_assignments:person.assignments
});

export function StaffPage({config, context, mutate, loading, loadError, has}) {
  const hotel = context.info.hotel_id;
  const directory = config?.staff_directory;
  if (loadError || (loading && !directory)) return null;
  if (!has("staff.manage") || !directory) {
    return <p role="alert">Staff management is unavailable at this branch. Ask your company owner to check your access.</p>;
  }
  const menu = context.menus.find(item => item.route === "/staff");
  return <>
    <PageHead eyebrow="ADMINISTRATION" title={menu?.title || "Staff & roles"} description={context.info.hotel} />
    <StaffDirectory key={hotel} data={directory} {...{hotel, mutate, loading}} />
  </>;
}

export function StaffDirectory({data, hotel, mutate, loading}) {
  const {roles, people, hotels, level, history, permissions} = data;
  const owner = level === "owner";
  const [tab,setTab] = useState("Staff");
  const [status,setStatus] = useState(0);
  const [query,search] = useState("");
  const [branch,select] = useState("");
  const [filter,choose] = useState("");
  const [offset,page] = useState(0);
  const [dialog,open] = useState(null);
  const [busy,wait] = useState(false);
  const [error,fail] = useState("");
  const name = id => hotels.find(h=>h.id===id)?.name || (id?"Inactive branch":"All branches");
  const matches = people.filter(p=>(!status||statusOf(p)===status) &&
    (!branch || p.sites.includes(branch) || p.sites.includes("")) &&
    (!filter || roleCode(p)===filter) &&
    [p.name,p.email,...p.titles,roleCode(p)].join(" ").toLowerCase().includes(query.toLowerCase().trim()));
  const limit=15;
  const start=Math.min(offset,Math.max(0,Math.floor((matches.length-1)/limit)*limit));
  const title = code => permissions.find(p=>p.code===code)?.title || code;
  function reset() { page(0);search("");select("");choose("");setStatus(0); }
  function close() { if (!busy) {open(null);fail("");} }
  async function save(operation,body) {
    if(busy)return;
    fail("");wait(true);
    try {
      await mutate(operation,body);
      open(null);reset();setTab(operation==="staff-role"?"Roles":"Staff");
    } catch(e){fail(e.message);} finally{wait(false);}
  }
  const member=dialog?.member;
  const selected=roles.find(r=>r.code===dialog?.code);
  const patch=changes=>{open({...dialog,...changes});fail("");};
  function edit(p) {
    open({member:p,code:roleCode(p),sites:p?.sites.length?p.sites:[hotel]});
  }
  function submit(event){
    event.preventDefault();
    const f=new FormData(event.currentTarget);
    if(dialog.custom) return save("staff-role",{title:f.get("title"),permissions:f.getAll("permission")});
    if(dialog.status) return save("staff-member",{...snapshot(member),active:!member.active});
    if(!selected||!dialog.sites.length)return fail("Choose a branch and role.");
    return save("staff-member",{
      ...(member?snapshot(member):{email:f.get("email"),password:f.get("password")}),
      name:f.get("name"),code:selected.code,permissions:selected.permissions,hotel_ids:dialog.sites
    });
  }
  return <section className="staff-directory">
    <Panel title={owner?"Company staff":name(hotel)+" staff"}
      subtitle={owner?"Manage staff across your branches.":"Manage employees who work only at this branch. Ask the owner about shared staff."}
      action={<Button icon="plus" disabled={loading} onClick={()=>edit(null)}>Add member</Button>}>
      <div className="staff-stats">{statuses.map((label,i)=>
        <button key={label} aria-pressed={tab==="Staff"&&status===i} onClick={()=>{reset();setStatus(i);setTab("Staff");}}>
          {label}<b>{i?people.filter(p=>statusOf(p)===i).length:people.length}</b>
        </button>)}</div>
      <div className="tabs">{["Staff","Roles","Access history"].map(t=>
        <button key={t} className={tab===t?"active":""} onClick={()=>setTab(t)}>{t}</button>)}</div>
      {tab==="Staff" && <>
        <div className="staff-tools">
          <input type="search" placeholder="Search name, email or role" aria-label="Find staff" value={query} onChange={e=>{search(e.target.value);page(0);}}/>
          {owner&&hotels.length>1&&<select aria-label="Filter branch" value={branch} onChange={e=>{select(e.target.value);page(0);}}>
            <option value="">All branches</option>{hotels.map(h=><option key={h.id} value={h.id}>{h.name}</option>)}</select>}
          <select aria-label="Filter role" value={filter} onChange={e=>{choose(e.target.value);page(0);}}>
            <option value="">All roles</option>{roles.map(r=><option key={r.code} value={r.code}>{r.title}</option>)}</select>
        </div>
        {matches.slice(start,start+limit).map(p=><div className="staff-line" key={p.id}>
          <div><strong>{p.name}</strong><small>{p.email}</small></div>
          <div><span>{(p.codes.length===1&&roles.find(r=>r.code===roleCode(p))?.title)||p.titles.join(", ")||"No role"}</span><small>{p.sites.map(name).join(", ")}</small></div>
          <span className={"staff-state state-"+statusOf(p)}>{statuses[statusOf(p)]}</span>
          {p.editable?<Button kind="secondary" disabled={loading} onClick={()=>p.active?edit(p):open({member:p,status:true})}>{p.active?"Manage":"Reactivate"}</Button>:<small>View only</small>}
        </div>)}
        <div className="staff-tools">
          {matches.length?<small>{start+1}–{Math.min(matches.length,start+limit)} of {matches.length}</small>:<small>No matching staff.</small>}
          {start>0&&<Button kind="secondary" onClick={()=>page(start-limit)}>Previous</Button>}
          {start+limit<matches.length&&<Button kind="secondary" onClick={()=>page(start+limit)}>Next</Button>}
        </div>
      </>}
      {tab==="Roles"&&<>
        {owner&&<div className="staff-tools"><Button icon="plus" onClick={()=>open({custom:true})}>Create staff role</Button></div>}
        {roles.map(r=><details className="staff-details" key={r.code}><summary>{r.title} · {r.permissions.length} permissions</summary>
          <ul>{r.permissions.map(code=><li key={code}>{title(code)}</li>)}</ul>
          <Button kind="secondary" onClick={()=>{reset();choose(r.code);setTab("Staff");}}>View staff</Button>
        </details>)}
      </>}
      {tab==="Access history"&&<div className="staff-details">
        <small>Recent changes made through Staff &amp; roles</small>
        {history.map((e,i)=><p key={i}>{e.summary}<small>{e.actor} · {new Date(e.created_at).toLocaleString()}</small></p>)}
        {!history.length&&<p>No changes yet.</p>}
      </div>}
    </Panel>
    {dialog&&<Modal close={close} title={dialog.custom?"Create staff role":dialog.status?(member.active?"Deactivate employee":"Reactivate employee"):member?"Manage employee":"Add member"}
      subtitle={member?.email||name(hotel)}>
      <form className="modal-form" onSubmit={submit}>
        <div className="modal-body staff-editor">
          {dialog.custom?<><label className="field">Role name<input name="title" required maxLength={80}/></label>
            <p>Select the responsibilities for this role.</p>
            <div className="staff-options">{permissions.map(p=><label key={p.code}><input type="checkbox" name="permission" value={p.code}/>{p.title}</label>)}</div>
          </>:dialog.status?<p>{member.active?"Remove":"Restore"} access for <b>{member.name}</b> at {member.sites.map(name).join(", ")||"this business"}? Other businesses and past records are unaffected.</p>:<>
            <label className="field">Full name<input name="name" defaultValue={member?.name} required maxLength={120}/></label>
            {!member&&<>
              <label className="field">Email address<input type="email" name="email" required autoComplete="off"/></label>
              <label className="field">Temporary password<input type="password" name="password" autoComplete="new-password" required minLength={8} maxLength={72}/></label>
              <small>Use at least 8 characters. The employee will change this password at first sign-in.</small>
            </>}
            <div><strong>Branch access</strong><p>{dialog.sites.map(name).join(", ")||"Select a branch"}</p>
            {owner&&hotels.length>1&&<details><summary>Change branches</summary>
              <div className="staff-options">{hotels.map(h=><label key={h.id}><input type="checkbox" checked={dialog.sites.includes(h.id)}
                onChange={e=>patch({sites:e.target.checked?[...dialog.sites,h.id]:dialog.sites.filter(id=>id!==h.id)})}/>{h.name}</label>)}</div>
            </details>}</div>
            <strong>Staff role</strong>
            <div className="staff-options">{roles.map(r=><label key={r.code}>
              <input type="radio" name="role" required checked={dialog.code===r.code} onChange={()=>patch({code:r.code})}/>
              <span>{r.title}<small>{descriptions[r.code]||r.permissions.map(title).join(", ")}</small></span>
            </label>)}</div>
            {selected&&<details><summary>Review permissions</summary><ul>{selected.permissions.map(c=><li key={c}>{title(c)}</li>)}</ul></details>}
          </>}
          {error&&<div className="error" role="alert">{error}</div>}
        </div>
        <div className="modal-footer">
          {member&&!dialog.status&&<Button kind="secondary" disabled={busy} onClick={()=>patch({status:true})}>Deactivate</Button>}
          <Button kind="secondary" disabled={busy} onClick={close}>Cancel</Button>
          <Button type="submit" disabled={busy||loading}>{busy?"Saving…":dialog.custom?"Create role":dialog.status?(member.active?"Confirm deactivation":"Reactivate"):member?"Save changes":"Create member"}</Button>
        </div>
      </form>
    </Modal>}
  </section>;
}
