import React,{useState} from "react";
import {Button,PageHead,Panel,Metric,Pill} from "../../shared/ui";
import {useData} from "../../shared/useData";
import {ModuleRegistry} from "./ModuleRegistry";
import {Revenue} from "./Revenue";
import {Subscriptions} from "./Subscriptions";
import {InvoiceBook} from "./InvoiceBook";
import {Registration} from "./Registration";
import {AddBranch} from "./AddBranch";
import {BusinessServices,hotelAction,needsSetup} from "./HotelAccess";
import "./platform.css";

export function platformSummary(rows) {
  const real=rows.filter(r=>!r.smoke_test);
  const active=real.filter(r=>r.active);
  const hotels=active.flatMap(r=>r.hotels.filter(h=>h.active));
  return {real,hotels,users:active.reduce((n,r)=>n+r.user_count,0),pending:hotels.filter(needsSetup).length};
}

export function Platform({api,version,open,ask,onManageBusiness,refresh,onSection,listState}) {
  const {data,loading,error}=useData(api,["overview"],version);
  const info=data.overview || {};
  const rows=info.businesses || [];
  const {real,hotels,users,pending}=platformSummary(rows);
  const [view,setView]=useState(listState.current?.view || "Businesses");
  const [query,search]=useState(listState.current?.query || "");
  const [filter,choose]=useState(listState.current?.filter || "All");
  const [register,show]=useState(false);
  const [branchFor,setBranchFor]=useState(null);
  const [entry,enter]=useState(null);
  const [selected,select]=useState({});
  const [created,mark]=useState("");
  const [failure,fail]=useState("");
  const developer=view==="Developer tools";
  React.useEffect(()=>{
    onSection(developer ? "Test businesses" : view);
  },[view,developer,onSection]);
  const needle=query.trim().toLowerCase();
  const matches=(...fields)=>fields.some(v=>v?.toLowerCase().includes(needle));
  const visible=(developer?rows.filter(b=>b.smoke_test):real).filter(b=>
    (filter==="All" || (filter==="Setup needed"?b.active && b.hotels.some(needsSetup):filter==="Active"?b.active:!b.active))
    && (matches(b.name,b.code,b.owners) || b.hotels.some(h=>matches(h.name,h.code,h.owners))));
  async function visit(b,h,action){
    if(entry)return;
    fail("");enter(h.id);
    listState.current={query,filter,view};
    try {
      await onManageBusiness({tenant_id:b.id,hotel_id:h.id,destination:action[1],settingsTab:action[2]});
    } catch(e){fail(e.message);enter(null);}
  }
  function navigate(next){
    setView(next);choose("All");search("");select({});fail("");mark("");
  }
  async function save(op,body){
    const result=await api(op,body);
    refresh();
    return result;
  }
  async function status(b){
    const label=b.active?"Suspend":"Activate";
    if(!await ask(label+" "+b.name+"?",b.active?"This stops access to every hotel in this business. Existing records are kept.":"This restores access for authorized users."))return;
    try {await save("status",{id:b.id,active:!b.active,reason:label+" business from Platform"});select({});}
    catch(err){fail(err.message);}
  }
  if(view==="Services")return <ModuleRegistry {...{api,version,open}} onBack={()=>navigate("Businesses")}/>;
  if(view==="Subscriptions" && info.subscriptions)return <Subscriptions initialCode={query} {...{api,version,refresh}} onBack={()=>navigate("Businesses")}/>;
  if(view==="Invoices" && info.invoices)return <InvoiceBook {...{api,version}} onBack={()=>navigate("Businesses")}/>;
  if(view==="Revenue" && info.sales)return <Revenue {...{api,version,refresh}} zone={info.defaults.timezone} onBack={()=>navigate("Businesses")}/>;
  return <div className="platform-home">
    <PageHead eyebrow="PLATFORM ADMINISTRATION" title={developer?"Test businesses":"Hotel businesses"}
      description={developer?"Isolated from the overview totals. Changes here still affect stored test records.":"Select a hotel to manage it or continue setup."}
      action={<div className="row-actions">{developer?<Button kind="secondary" onClick={()=>navigate("Businesses")}>Back to businesses</Button>:<>
        {info.sales && <Button kind="secondary" onClick={()=>navigate("Revenue")}>Hotel revenue</Button>}
        {info.subscriptions && <Button kind="secondary" onClick={()=>navigate("Subscriptions")}>Subscriptions</Button>}
        {info.invoices && <Button kind="secondary" onClick={()=>navigate("Invoices")}>Invoices</Button>}
        <Button kind="secondary" onClick={()=>navigate("Services")}>Services</Button>
        {info.manage && <Button icon="plus" onClick={()=>show(true)}>Register Business</Button>}
      </>}</div>}/>
    {loading && <div className="loading-line"/>}
    {(error || failure) && <div className="error" role="alert">{error || failure}</div>}
    {!developer && info.businesses && <div className="metrics">
      <Metric t="Businesses" v={real.length} i="hotel" sub={real.filter(b=>b.active).length+" active · "+real.filter(b=>!b.active).length+" suspended"}/>
      <Metric t="Active hotels" v={hotels.length} i="bed" sub="In active businesses"/>
      <Metric t="Active memberships" v={users} i="users" sub="Counted per business"/>
      <Metric t="Setup needed" v={pending} i="settings" sub="Hotels missing rooms or booking staff"/>
    </div>}
    {created && !created.hotel && <p role="status" className="notice">Business registered. Choose Continue setup for the first hotel or Add branch for another location.</p>}
    <div className="team-tools">
      <input aria-label="Search businesses" type="search" placeholder="Search business, hotel, owner or code" value={query} onChange={e=>{mark("");search(e.target.value);}}/>
      <div className="tabs">{["All","Active","Setup needed","Suspended"].map(f=>
        <button key={f} className={filter===f?"active":""} aria-pressed={filter===f} onClick={()=>choose(f)}>{f}</button>)}</div>
    </div>
    {!visible.length && !loading && !error && <p className="empty">No matching businesses.</p>}
    {visible.map(b=>{
      const tab=selected.id===b.id?selected.tab:"";
      const toggle=name=>select({id:b.id,tab:tab===name?"":name});
      return <Panel key={b.id} title={b.name}
        subtitle={[b.code,b.currency,b.hotel_count+(b.hotel_count===1?" active hotel":" active hotels"),b.owners && "Company owner · "+b.owners].filter(Boolean).join(" · ")}
        action={<div className="row-actions">
          <Pill value={b.active?"ACTIVE":"SUSPENDED"}/>
          {info.manage && b.active && !developer && <Button kind="secondary" icon="plus" onClick={()=>setBranchFor(b)}>Add branch</Button>}
        </div>}>
        {b.hotels.filter(h=>(filter!=="Setup needed" || needsSetup(h)) &&
          (matches(b.name,b.code,b.owners) || matches(h.name,h.code,h.owners))).map(h=>{const action=hotelAction(info,h);return <div className="platform-line hotel-branch" key={h.id}>
          <div><b>{h.name}</b>
            {created.hotel===h.id && <div role="status" className="notice">Branch added. Set up rooms and staff next.
              {info.subscriptions && <button className="text-btn" onClick={()=>{navigate("Subscriptions");search(b.code);}}>Review subscriptions</button>}
            </div>}
            <small>{h.code} · {h.active?h.rooms+" rooms · Business date "+h.business_date:"Inactive · Reactivation only"}</small>
            {h.owners && <small>Hotel owner access - {h.owners}</small>}
            {b.active && needsSetup(h) && <small className="setup-needed">Next · {!h.types?"Create a room type":!h.rooms?"Add rooms":"Assign booking access"}</small>}
            {b.active && h.active && <details className="setup-progress">
              <summary>Setup checklist ({[h.types>0,h.rooms>0,h.booking_staff].filter(Boolean).length}/3)</summary>
              <ul>
                <li>{h.types? "Done - Room types and base rates" : "Create room types and nightly rates in Room board."}</li>
                <li>{h.rooms? "Done - Active rooms" : "Add room numbers individually or in bulk."}</li>
                <li>{h.booking_staff? "Done - Booking role assigned" : "Assign booking access in Administration under Staff & permissions."}</li>
              </ul>
              <small>Before taking bookings, confirm services, rates, hotel date, taxes and staff access. This checklist does not change availability.</small>
            </details>}
          </div>
          {b.active && (action ?
            <Button disabled={!!entry} onClick={()=>visit(b,h,action)}>{entry===h.id?"Opening...":action[0]}</Button>
            : <small>Hotel access unavailable</small>)}
        </div>})}
        <div className="platform-actions">
          <button className="text-btn" aria-expanded={tab==="services"} onClick={()=>toggle("services")}>Business services</button>
          {info.manage && <button className="text-btn" aria-expanded={tab==="status"} onClick={()=>toggle("status")}>Business status</button>}
        </div>
        {tab==="services" && <BusinessServices {...{api,version,ask,save}} business={b}/>}
        {tab==="status" && info.manage && <div className="platform-section">
          <p>Changing status affects all hotels and users in {b.name}.</p>
          <Button kind="secondary" onClick={()=>status(b)}>{b.active?"Suspend business":"Activate business"}</Button>
        </div>}
      </Panel>;
    })}
    {!developer && info.manage && <details className="platform-tools"><summary>Developer tools</summary>
      <p>Smoke tests use temporary businesses to verify workflows. They are excluded from operating totals.</p>
      <Button kind="secondary" onClick={()=>navigate("Developer tools")}>View test businesses</Button>
    </details>}
    {branchFor && <AddBranch business={branchFor} close={()=>setBranchFor(null)} save={async form=>{
      const result=await save("branches",{...form,tenant_id:branchFor.id});
      setBranchFor(null);navigate("Businesses");search(branchFor.code);mark({hotel:result.hotel_id});
    }}/>}
    {register && <Registration billing={info.subscriptions} defaults={info.defaults} delegate={info.delegate} close={()=>show(false)} save={async form=>{
      const result=await save("tenants",form);
      show(false);navigate(form.setup_plan?"Subscriptions":"Businesses");mark({business:result.id});search(form.code);
    }}/>}
  </div>;
}
