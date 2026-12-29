import React, {useState} from "react";
import {Button, Modal, PasswordField} from "../../shared/ui";

const tasks = {
  rooms:"Create and edit room types, rooms and rates",
  reception:"Manage guests, bookings, check-in and checkout",
  payments:"Post charges and collect payments",
  team:"Manage staff, managers and staff roles across all company branches",
};


export function Registration({defaults,delegate,billing, close, save}) {
  const steps=billing?["Business","Owner","Billing","Review"]:["Business","Owner","Review"];
  const review=steps.length-1;
  const [step, move] = useState(0);
  const [form,set] = useState({owner_tasks:delegate?Object.keys(tasks):[],billing_level:"hidden",tax_rate:""});
  const taxRate = String(Number(form.tax_rate || 0));
  const [profile,select] = useState(delegate?"Managing":"Monitoring");
  const [busy,wait] = useState(false);
  const [error,fail] = useState("");
  const change = (key,value) => set(prev=>({...prev,[key]:value,confirm_owner_access:false,confirm_billing:false}));
  const input = (key,label,type="text",props={}) => <label className="field">{label}
    <input required type={type} value={form[key] || ""} onChange={e=>change(key,e.target.value)} {...props}/>
  </label>;
  async function submit(e) {
    e.preventDefault();
    if(busy) return;
    fail("");
    if(step===0 && /^SMOKE_/i.test(form.code.trim())) return fail("SMOKE_ is reserved for test businesses.");
    if(step===1 && new TextEncoder().encode(form.password.trim()).length>72) return fail("Use a password of at most 72 bytes.");
    if(step===0 && (!form.tenant_name.trim() || !form.hotel_name.trim()))return fail("Enter the company and hotel names.");
    if(step<review) return move(step+1);
    wait(true);
    try {await save({...form,tax_rate:taxRate,defaults_revision:defaults?.revision,code:form.code.trim().toUpperCase()});}
    catch(err){fail(err.message);wait(false);}
  }
  return <Modal title="Register business" subtitle={"Step "+(step+1)+" of "+steps.length+" · "+steps[step]} close={()=>!busy && close()}>
    <form className="modal-form" onSubmit={submit}>
      <div className="modal-body platform-form" key={step}>
        {step===0 && <>
          {input("tenant_name","Company name","text",{onChange:e=>{
            const name=e.target.value;
            set({...form,tenant_name:name,hotel_name:form.same?name:form.hotel_name,
              code:form.manual?form.code:name.toUpperCase().replace(/[^A-Z0-9]+/g,"").slice(0,12)});
          }})}
          {input("code","Business code","text",{onChange:e=>set({...form,code:e.target.value.toUpperCase(),manual:true}),pattern:"[a-zA-Z0-9_\\-]+",placeholder:"Example ROYAL",title:"Use letters, numbers, underscores or hyphens."})}
          <label className="check-label"><input type="checkbox" checked={!!form.same} onChange={e=>set({...form,same:e.target.checked,hotel_name:e.target.checked?form.tenant_name:""})}/>Use the same name for this hotel</label>
          {input("hotel_name","First hotel name","text",{readOnly:!!form.same})}
          <small>Register the company once. For more locations, choose Add branch on its business card.</small>
          <small>Billing currency {defaults?.currency} / Local time {defaults?.timezone}</small>
          {input("tax_rate","Guest tax rate (%) (optional)","number",{
            required:false,min:0,max:100,step:0.01,placeholder:"0",inputMode:"decimal","aria-describedby":"guest-tax-help"
          })}
          <small id="guest-tax-help">Leave blank for 0%. You can change this later in Settings → Hotels. Guest tax is separate from subscription fees.</small>
        </>}
        {step===1 && <>
          {input("name","Owner name")}
          {input("email","Owner email","email")}
          <PasswordField label="Temporary password" minLength={8} maxLength={72} placeholder="At least 8 characters"
            value={form.password || ""} onChange={e=>change("password",e.target.value)} />
          <strong>Owner access</strong>
          <p>Monitoring includes business-wide reports, room status and guest account visibility.</p>
          {delegate && <div className="platform-options">{["Monitoring","Managing","Custom"].map(p=>
            <button type="button" key={p} aria-pressed={p===profile} onClick={()=>{select(p);change("owner_tasks",p==="Managing"?Object.keys(tasks):[]);}}>{p}</button>)}</div>}
          {profile!=="Monitoring" && <><b>Hotel operations at {form.hotel_name} and company staff access</b>
            {Object.entries(tasks).map(([task,title])=><label key={task} className="check-label">
              <input type="checkbox" checked={form.owner_tasks.includes(task)} disabled={profile==="Managing"}
                onChange={e=>change("owner_tasks",e.target.checked?[...form.owner_tasks,task]:form.owner_tasks.filter(t=>t!==task))}/>{title}</label>)}</>}
        </>}
        {step===2 && billing && <>
          <strong>Owner access to HotelHub billing · {form.hotel_name}</strong>
          <div className="pricing-models">{[["hidden","Hidden","Hotel operations only"],["view","View only","Terms, invoices and statements"],["manager","Billing manager","Also receives reminders and can dispute fees"]].map(([id,title,hint])=>
            <label key={id}><input type="radio" name="billing" checked={form.billing_level===id} onChange={()=>change("billing_level",id)}/><span><b>{title}</b><small>{hint}</small></span></label>)}</div>
          <label className="check-label"><input type="checkbox" checked={!!form.setup_plan} onChange={e=>change("setup_plan",e.target.checked)}/>Open subscription setup after registration</label>
          <p>Choose Fixed, Commission or Hybrid after saving. Assign a billing manager before scheduling a paid plan.</p>
        </>}
        {step===review && <>
          <h3>{form.tenant_name} · {form.code.toUpperCase()}</h3>
          <p>Guest tax rate · {taxRate}%</p>
          <p>Owner billing access · {{hidden:"Hidden",view:"View only",manager:"Billing manager"}[form.billing_level]}</p>
          {form.billing_level!=="hidden" && <label className="check-label"><input type="checkbox" required checked={!!form.confirm_billing} onChange={e=>set({...form,confirm_billing:e.target.checked})}/>I approve billing access for this hotel.</label>}
          <p>No subscription is assigned at registration.</p>
          <p>{form.hotel_name} · {defaults?.currency} · {defaults?.timezone}</p>
          <p>{form.name} · {form.email}</p>
          <strong>{profile} owner</strong>
          {form.owner_tasks.map(task=><p key={task}>{tasks[task]}</p>)}
          {!!form.owner_tasks.length && <label className="check-label"><input required type="checkbox" checked={!!form.confirm_owner_access}
            onChange={e=>set({...form,confirm_owner_access:e.target.checked})}/>I approve the permissions listed above{form.owner_tasks.includes("team")?", including staff management across all branches":""}.</label>}
          <p>After registration, review services, add rooms and check team access. The owner account will be created immediately.</p>
        </>}
        {error && <div className="error" role="alert">{error}</div>}
      </div>
      <div className="modal-footer">
        <Button kind="secondary" disabled={busy} onClick={()=>{fail("");step?move(step-1):close();}}>{step?"Back":"Cancel"}</Button>
        <Button type="submit" disabled={busy || (step===1 && profile==="Custom" && !form.owner_tasks.length)}>{busy?"Saving...":step===review?"Register business":"Continue"}</Button>
      </div>
    </form>
  </Modal>;
}
