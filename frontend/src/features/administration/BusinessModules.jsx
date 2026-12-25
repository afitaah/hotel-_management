import React,{useState} from "react";
import {Button,Icon,Panel} from "../../shared/ui";
import "./business-modules.css";

const services={
  SPECIAL_PRICING:["wallet","Set different prices for holidays, weekends or other dates."],
  ADMIN:["settings","Team, roles and hotel settings"],
  BILLING:["wallet","Guest accounts, charges and payments"],
  PMS:["bed","Rooms, guests and reservations"],
  HOUSEKEEPING:["clean","Assign cleaning tasks and track room readiness."],
  LAUNDRY:["laundry","Manage laundry services and prices."],
};

export function moduleGroups(modules){
  const groups={included:[],core:[],outside:[],planned:[]};
  for(const m of modules){
    const group=m.core?"core":!m.ready?"planned":m.entitled?"included":"outside";
    groups[group].push(m);
  }
  return groups;
}

export function blockedReason(item,modules){
  if(item.companyOff)return "Turn on this service in Company settings first.";
  if(item.enabled){
    const dependents=modules.filter(m=>m.enabled&&m.dependencies?.includes(item.code));
    return dependents.length?"Turn off "+dependents.map(m=>m.title).join(", ")+" first.":"";
  }
  const missing=(item.dependencies||[]).map(code=>modules.find(m=>m.code===code))
    .filter(m=>!m?.ready||!m.entitled||!m.enabled);
  if(!missing.length)return "";
  if(missing.some(m=>!m?.ready||!m.entitled||m.core))
    return "Ask the platform administrator about "+missing.map(m=>m?.title||"a required service").join(", ")+".";
  return "Turn on "+missing.map(m=>m.title).join(", ")+" first.";
}

export function BusinessModules({modules:source,hotel,manage,business,loading,mutate,ask}){
  const [companyMode,setCompanyMode]=useState(false);
  const supported=!!hotel?.hotel_id&&source.some(m=>m.branch_supported);
  const branch=supported&&!companyMode;
  const modules=branch?source.map(m=>({...m,companyOff:!m.enabled,enabled:m.enabled&&!m.branch_off})):source;
  const [pending,setPending]=useState("");
  const [error,fail]=useState(null);
  const pricing=source.find(m=>m.code==="PMS"&&typeof m.pricing_off==="boolean");
  if(branch&&pricing)modules.push({code:"SPECIAL_PRICING",title:"Special pricing",ready:true,entitled:true,enabled:!pricing.pricing_off});
  const {included,core,outside,planned}=moduleGroups(modules);
  const company=business||"this company";
  async function change(m){
    if(pending||loading||!manage||blockedReason(m,modules))return;
    setPending(m.code);
    fail(null);
    try{
      const verb=m.enabled?"Turn off":"Turn on";
      const pricingEffect=m.enabled
        ?"New bookings and extra nights will use the default nightly price. Saved schedules will pause. Existing bookings keep their prices."
        :"Saved schedules will apply again to new bookings and extra nights. Existing bookings keep their prices.";
      const effect=m.code==="SPECIAL_PRICING"?pricingEffect:branch?"Only this branch will change. Other branches keep their settings.":m.enabled?"Staff will lose access to this service in every branch.":"Branches that opted out will stay off. Other branches will gain access.";
      if(!await ask(verb+" "+m.title+"?",(branch?hotel.hotel:company)+" · "+effect))return;
      await mutate(branch?"branch-module":"module",{...(branch?{hotel_id:hotel.hotel_id}:{}),code:m.code,enabled:!m.enabled,expected_enabled:m.enabled});
    }catch(err){fail({code:m.code,message:err.message});}
    finally{setPending("");}
  }
  if(!modules.length)return loading?null:<p className="empty">No services to display.</p>;
  const icon=m=><span className="bm-icon"><Icon name={services[m.code]?.[0]||"hotel"} size={20}/></span>;
  return <div className="business-modules">
    {supported&&<div className="bm-scope" role="group" aria-label="Service settings">
      {[false,true].map(all=><Button key={String(all)} kind={companyMode===all?"primary":"secondary"}
        disabled={!!pending||loading} aria-pressed={companyMode===all} onClick={()=>{fail(null);setCompanyMode(all)}}>
        {all?"Company settings":"This branch"}
      </Button>)}
    </div>}
    <Panel title={branch?hotel.hotel:company} subtitle={branch?"Changes apply here only. Use the hotel switcher to manage another branch.":"Company settings apply to all branches. Individual branches can keep a service off."}>
      {!manage&&<p className="bm-hint">View only. A company administrator can change these services.</p>}
      {included.map(m=>{
        const blocked=blockedReason(m,modules);
        return <div className="bm-service" key={m.code}>
          {icon(m)}
          <div className="bm-copy">
            <div className="bm-heading"><b>{m.title}</b>
              <span className={m.enabled?"bm-state on":"bm-state"}>{m.enabled?"On":"Off"}</span>
            </div>
            {services[m.code]&&<small>{services[m.code][1]}</small>}
            {m.code==="SPECIAL_PRICING"&&<small>{m.enabled?"Dates without a special price use the default.":"Using default nightly prices only."}</small>}
            {branch&&m.code!=="SPECIAL_PRICING"&&!m.companyOff&&<small>{m.branch_off?"Off at this branch":"Uses company setting"}</small>}
            {blocked&&<small className="bm-block">{blocked}</small>}
          </div>
          {manage&&<Button kind={m.enabled?"secondary":"primary"} disabled={!!pending||loading||!!blocked}
            onClick={()=>change(m)}>{pending===m.code?"Please wait…":m.enabled?"Turn off":"Turn on"}</Button>}
          {error?.code===m.code&&<div className="error" role="alert">{error.message}</div>}
        </div>;
      })}
      {!included.length&&<p className="bm-hint">No optional services are included in your plan.</p>}
      {!!outside.length&&<div className="bm-extra">
        <b>Outside your plan</b>
        <small>Ask your platform administrator to add these services.</small>
        <ul>{outside.map(m=><li key={m.code}>{m.title}</li>)}</ul>
      </div>}
    </Panel>
    {!!core.length&&<Panel title="Essential services" subtitle="Always on for every branch.">
      <div className="bm-core">{core.map(m=><div key={m.code}>
        {icon(m)}<div><b>{m.title}</b><small>{services[m.code]?.[1]}</small></div>
      </div>)}</div>
    </Panel>}
    {!!planned.length&&<details className="panel bm-planned">
      <summary>Planned services ({planned.length})</summary>
      <small>These services aren’t available yet.</small>
      <ul>{planned.map(m=><li key={m.code}>{m.title}</li>)}</ul>
    </details>}
  </div>;
}
