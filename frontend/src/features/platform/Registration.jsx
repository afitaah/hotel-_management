import React, {useState} from "react";
import {Button, Modal} from "../../shared/ui";

const tasks = {
  rooms:"Create and edit room types, rooms and rates",
  reception:"Manage guests, bookings, check-in and checkout",
  payments:"Post charges and collect payments",
  team:"Create and edit staff accounts and assign or revoke eligible roles",
};
const steps = ["Business","Owner","Review"];

export function Registration({defaults,delegate, close, save}) {
  const [step, move] = useState(0);
  const [form,set] = useState({owner_tasks:[]});
  const [profile,select] = useState("Monitoring");
  const [busy,wait] = useState(false);
  const [error,fail] = useState("");
  const change = (key,value) => set(prev=>({...prev,[key]:value,confirm_owner_access:false}));
  const input = (key,label,type="text",props={}) => <label className="field">{label}
    <input required type={type} value={form[key] || ""} onChange={e=>change(key,e.target.value)} {...props}/>
  </label>;
  async function submit(e) {
    e.preventDefault();
    if(busy) return;
    fail("");
    if(step===0 && /^SMOKE_/i.test(form.code.trim())) return fail("SMOKE_ is reserved for test businesses.");
    if(step===1 && new TextEncoder().encode(form.password.trim()).length>72) return fail("Use a password of at most 72 bytes.");
    if(step<2) return move(step+1);
    wait(true);
    try {await save({...form,defaults_revision:defaults?.revision,code:form.code.trim().toUpperCase()});}
    catch(err){fail(err.message);wait(false);}
  }
  return <Modal title="Register business" subtitle={"Step "+(step+1)+" of 3 · "+steps[step]} close={()=>!busy && close()}>
    <form className="modal-form" onSubmit={submit}>
      <div className="modal-body platform-form" key={step}>
        {step===0 && <>
          {input("tenant_name","Company name")}
          {input("code","Business code","text",{pattern:"[a-zA-Z0-9_\\-]+",placeholder:"Example ROYAL",title:"Use letters, numbers, underscores or hyphens."})}
          {input("hotel_name","First hotel name")}
          <small>Billing currency {defaults?.currency} / Local time {defaults?.timezone}</small>
          {input("tax_rate","Guest tax rate (%)","number",{min:0,max:100,step:0.01,placeholder:"Enter 0 if no tax applies"})}
          <small>Staff can add this tax to manual guest charges. HotelHub fees are separate.</small>
        </>}
        {step===1 && <>
          {input("name","Owner name")}
          {input("email","Owner email","email")}
          {input("password","Temporary password","password",{minLength:12,maxLength:72,autoComplete:"new-password",placeholder:"At least 12 characters"})}
          <strong>Owner access</strong>
          <p>Monitoring includes business-wide reports, room status and guest account visibility.</p>
          {delegate && <div className="platform-options">{["Monitoring","Managing","Custom"].map(p=>
            <button type="button" key={p} aria-pressed={p===profile} onClick={()=>{select(p);change("owner_tasks",p==="Managing"?Object.keys(tasks):[]);}}>{p}</button>)}</div>}
          {profile!=="Monitoring" && <><b>Additional access at {form.hotel_name}</b>
            {Object.entries(tasks).map(([task,title])=><label key={task} className="check-label">
              <input type="checkbox" checked={form.owner_tasks.includes(task)} disabled={profile==="Managing"}
                onChange={e=>change("owner_tasks",e.target.checked?[...form.owner_tasks,task]:form.owner_tasks.filter(t=>t!==task))}/>{title}</label>)}</>}
        </>}
        {step===2 && <>
          <h3>{form.tenant_name} · {form.code.toUpperCase()}</h3>
          <p>Guest tax rate {form.tax_rate}%</p>
          <p>No subscription is assigned at registration.</p>
          <p>{form.hotel_name} · {defaults?.currency} · {defaults?.timezone}</p>
          <p>{form.name} · {form.email}</p>
          <strong>{profile} owner</strong>
          {form.owner_tasks.map(task=><p key={task}>{tasks[task]}</p>)}
          {!!form.owner_tasks.length && <label className="check-label"><input required type="checkbox" checked={!!form.confirm_owner_access}
            onChange={e=>set({...form,confirm_owner_access:e.target.checked})}/>I approve these additional permissions for the first hotel.</label>}
          <p>After registration, review services, add rooms and check team access. The owner account will be created immediately.</p>
        </>}
        {error && <div className="error" role="alert">{error}</div>}
      </div>
      <div className="modal-footer">
        <Button kind="secondary" disabled={busy} onClick={()=>{fail("");step?move(step-1):close();}}>{step?"Back":"Cancel"}</Button>
        <Button type="submit" disabled={busy || (step===1 && profile==="Custom" && !form.owner_tasks.length)}>{busy?"Saving...":step===2?"Register business":"Continue"}</Button>
      </div>
    </form>
  </Modal>;
}
