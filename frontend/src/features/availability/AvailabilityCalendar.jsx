import React,{useEffect,useMemo,useRef,useState} from "react";
import {Modal} from "../../shared/ui";
import {money} from "../../shared/format";
import "./calendar.css";

const add=(d,n)=>new Date(Date.parse(d+"T00:00:00Z")+n*86400000).toISOString().slice(0,10);
const format=(d,options={day:"numeric",month:"short"})=>new Date(d+"T00:00:00Z").toLocaleDateString("en-GB",{...options,timeZone:"UTC"});
const floorName=f=>!f?"Unassigned":/^\d+$/.test(f)?"Floor "+f:f;
const sort=new Intl.Collator(undefined,{numeric:true,sensitivity:"base"});
const notes={
 Occupied:"The guest is checked in. The room stays blocked until checkout.",
 Blocked:"The guest is still checked in. This future night stays blocked until checkout.",
 Booked:"A confirmed reservation covers this night.",
 Cleaning:"The room needs cleaning before check-in.",
 Open:"Check availability for the entire stay before booking.",
 Unknown:"There is no verified record for this night.",
 Vacant:"The night was closed with no overnight stay recorded for this room.",
 Stayed:"An overnight stay was recorded."
};

export function calendarStatus(room,d,today,record,closed){
 if(d<today){
   if(record)return record.status==="CHECKED_OUT"&&!record.checkout_on?"Unknown":"Stayed";
   return closed?"Vacant":"Unknown";
 }
 if(room.occupancy==="OCCUPIED")return d===today?"Occupied":"Blocked";
 if(!Array.isArray(room.reserved_dates)||!(d>=room.calendar_start&&d<room.calendar_end))return "Unknown";
 if(room.reserved_dates.includes(d))return "Booked";
 if(d===today&&room.housekeeping&&room.housekeeping!=="CLEAN")return "Cleaning";
 return "Open";
}

function NightDetails({cell,c,close,has}){
 const {room,day,status,record:r,price,history}=cell;
 const cash=n=>money(n,c);
 const diff=price-room.rate;
 return <Modal title={"Room "+room.number} subtitle={[floorName(room.floor?.trim()),room.type,format(day,{weekday:"short",day:"numeric",month:"short",year:"numeric"})].join(" · ")} close={close} size="sm">
  <div className="modal-body cal-detail">
   <strong>{status}</strong><p>{notes[status]}</p>
   {r&&<section>
    <b>{r.guest||"Reservation"} · {r.reference}</b>
    <div>{r.status==="CONFIRMED"?"Arrival":"Checked in"}<b>{r.arrival}</b></div>
    <div>{r.checkout_on?"Checked out":"Planned departure"}<b>{r.checkout_on||r.departure}</b></div>
    {r.status==="CHECKED_IN"&&<small>Still checked in</small>}
    {r.agreed!=null&&<div>Agreed for this night<b>{cash(r.agreed)}</b></div>}
    {has("folios.view")&&status!=="Blocked"&&<div>Room charge<b>{r.reversed?"Reversed":r.posted==null?"No posting":cash(r.posted)}</b></div>}
    {history&&<div>Night audit<b>{r.closed_at?r.closed_at.slice(0,16).replace("T"," "):r.closed?"Closed":"Not closed"}</b></div>}
   </section>}
   {!history&&(price!=null||status==="Open")&&<section>
    <b>{price!=null?"★ Special pricing":"Nightly price"}</b>
    <div>Default nightly price<b>{cash(room.rate)}</b></div>
    {price!=null&&<><div>Difference<b>{diff<0?"−":diff>0?"+":""}{cash(Math.abs(diff))}</b></div>
    <div>Special price<b>{cash(price)}</b></div>
    <small>For new bookings only. Existing bookings keep their agreed price.</small></>}
   </section>}
  </div>
 </Modal>
}

export function AvailabilityCalendar({rooms=[],date,days,rates=[],api,has=()=>false,c,version}){
 const today=date||new Date().toISOString().slice(0,10);
 const [mobile,setMobile]=useState(()=>typeof window!=="undefined"&&window.matchMedia("(max-width:700px)").matches);
 const [span,setSpan]=useState(days||0),size=span||(mobile?3:7);
 const [history,setHistory]=useState(false),[offset,move]=useState(0),[floor,setFloor]=useState(null);
 const [filters,toggle]=useState(false),[query,search]=useState(""),[only,restrict]=useState(false);
 const [fold,collapse]=useState([]),[selected,select]=useState(null),[picked,pick]=useState("");
 const [data,receive]=useState(null),[error,fail]=useState("");
 const grid=useRef(null);
 const allowed=has("reservations.view")&&!!api;
 useEffect(()=>{
   const media=window.matchMedia("(max-width:700px)");
   const resize=()=>{setMobile(media.matches);setSpan(0);move(0);pick("")};
   media.addEventListener("change",resize);
   return ()=>media.removeEventListener("change",resize);
 },[]);
 useEffect(()=>{
   let active=true;
   receive(null);fail("");select(null);
   if(allowed)api("room-calendar").then(rows=>{if(active)receive(rows)}).catch(()=>{if(active)fail("Stay details unavailable. Refresh the Room board.")});
   return ()=>{active=false};
 },[api,allowed,version,today]);
 const [records,closed]=useMemo(()=>{
   const map=new Map(),dates=new Set();
   for(const r of data||[]){
     if(r.closed)dates.add(r.day);
     if(r.room_id)map.set(r.room_id+r.day,r);
   }
   return [map,dates];
 },[data]);
 const start=history?Math.max(-28,Math.min(-size,offset-size)):Math.max(0,Math.min(14-size,offset));
 const dates=Array.from({length:size},(_,i)=>add(today,start+i)),last=dates.at(-1);
 const prices=new Map(rates.map(r=>[r.type_id+r.stay_date,r.rate]));
 const q=query.trim().toLowerCase(),groups=new Map();
 const inventory=rooms.filter(r=>history||r.active!==false&&r.type_active!==false).sort((a,b)=>sort.compare(a.number,b.number));
 for(const room of inventory){
   const key=room.floor?.trim()||"";
   const cells=dates.map(day=>{
     const record=allowed?records.get(room.id+day):null;
     return {room,day,record,history,status:calendarStatus(room,day,today,record,closed.has(day)),price:history?null:prices.get(room.type_id+day)};
   });
   const full=cells.every(x=>x.status==="Open");
   if(only&&!full)continue;
   if(q&&![room.number,room.type,...cells.flatMap(x=>[x.record?.guest,x.record?.reference])].some(v=>v?.toLowerCase().includes(q)))continue;
   if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push({room,cells,full});
 }
 const floors=[...groups.keys()].sort((a,b)=>!a?1:!b?-1:sort.compare(a,b));
 if(floor!==null&&!groups.has(floor))floors.push(floor);
 const shown=floors.filter(f=>floor===null||floor===f);
 const rows=shown.flatMap(f=>groups.get(f)||[]);
 const summary=list=>history?list.reduce((n,r)=>n+r.cells.filter(x=>x.status==="Stayed").length,0)+" occupied room nights":list.filter(r=>r.full).length+" of "+list.length+" open";
 const cell=selected&&rows.find(r=>r.room.id===selected.id)?.cells.find(x=>x.day===selected.day);
 function reset(){search("");restrict(false);collapse([]);setFloor(null)}
 function jump(n=0){move(n);pick("");grid.current?.scrollTo(0,0)}
 function view(past){setHistory(past);reset();jump()}
 const pending=history&&(!allowed||!data);
 const count=Number(!!q)+Number(only);
 return <section className="panel rc">
   <div className="rc-head">
    <div className="rc-row"><h2>Availability calendar</h2><div className="rc-period">
     {(mobile?[3,7,14]:[7,14]).map(n=><button key={n} aria-pressed={size===n} onClick={()=>{setSpan(n);jump()}}>{n} nights</button>)}
    </div></div>
    {allowed&&<div className="rc-mode"><button aria-pressed={!history} onClick={()=>view(false)}>Availability</button><button aria-pressed={history} onClick={()=>view(true)}>Stay history</button></div>}
    <div className="rc-row"><div className="rc-dates">
     <button aria-label="Previous nights" disabled={start===(history?-28:0)} onClick={()=>jump(history?start:start-size)}>←</button>
     <b>{format(dates[0])} – {format(last)} {last.slice(0,4)}</b>
     <button aria-label="Next nights" disabled={start+size===(history?0:14)} onClick={()=>jump(history?start+size*2:start+size)}>→</button>
     <button onClick={()=>jump()}>{history?"Latest":"Today"}</button>
    </div>
    <button aria-expanded={filters} onClick={()=>toggle(!filters)}>Filters{count?" ("+count+")":""}</button></div>
    {filters&&<div className="rc-mode"><input type="search" aria-label="Search calendar" placeholder={history?"Room, guest or reference":"Room number or type"} value={query} onChange={e=>{search(e.target.value);collapse([])}}/>
     {!history&&<button aria-pressed={only} onClick={()=>{restrict(!only);collapse([])}}>Open all {size} nights</button>}
     {!!count&&<button onClick={reset}>Clear</button>}</div>}
    <div className="rc-floors">{[null,...floors].map(f=><button key={f===null?"all":"f"+f} aria-pressed={floor===f} onClick={()=>{setFloor(f);collapse([]);grid.current.scrollTo(0,0)}}>{f===null?"All floors":floorName(f)}</button>)}</div>
    <div className="rc-row"><small>{history?"Last 28 nights · Select a night for stay details.":prices.size?"★ Special price · Select a starred night to compare prices.":"Select a night to see room details."}</small>
     {history&&<input aria-label="Find a past night" type="date" min={add(today,-28)} max={add(today,-1)} value={picked||dates[0]} onChange={e=>{
       const day=e.target.value;
       if(!day||!e.target.validity.valid)return;
       pick(day);move((Date.parse(day)-Date.parse(today))/86400000+size);collapse([]);
       requestAnimationFrame(()=>grid.current?.querySelector(".rc-selected")?.scrollIntoView({block:"nearest",inline:"center"}));
     }}/>}</div>
    {error&&<p role="alert">{error}</p>}
   </div>
   <div className="rc-grid" ref={grid} tabIndex={0} role="region" aria-label="Room availability by floor">
    {pending?<p>{error?"History unavailable":"Loading stays…"}</p>:!rows.length?<p>No rooms match. <button onClick={reset}>Clear filters</button></p>:
    <table style={{minWidth:(mobile?92:142)+size*(mobile?71:84)}}><thead><tr><th>Room<small>Type</small></th>
     {dates.map(d=><th key={d} className={d===picked||d===today?"rc-selected":""}><small>{d===today?"Today":format(d,{weekday:"short"})}</small>{format(d)}</th>)}</tr></thead>
     {shown.map(f=>{
       const list=groups.get(f)||[],hidden=floor===null&&fold.includes(f);
       return <tbody key={f}>
        {floor===null&&<tr className="rc-floor"><th scope="rowgroup" colSpan={size+1}><button aria-expanded={!hidden} onClick={()=>collapse(hidden?fold.filter(x=>x!==f):[...fold,f])}>{hidden?"▸":"▾"} {floorName(f)} <small>{summary(list)}</small></button></th></tr>}
        {!hidden&&list.map(({room,cells})=><tr key={room.id}><th scope="row">{room.number}<small>{room.type}</small></th>
         {cells.map(x=><td key={x.day}><button className={"rc-"+x.status} aria-label={[room.number,x.day,x.status,x.price!=null?"Special price":""].join(" ").trim()} onClick={()=>select({id:room.id,day:x.day})}>{x.status}{x.price!=null&&<i>★</i>}</button></td>)}</tr>)}
       </tbody>
     })}
    </table>}
   </div>
   {!pending&&<footer><b>{summary(rows)}{!history&&" for all "+size+" nights"}</b><small>{history?"Unknown nights have no verified stay or closure.":"Occupied rooms stay blocked until checkout."}</small></footer>}
   {cell&&<NightDetails {...{cell,c,has}} close={()=>select(null)}/>}
 </section>
}
