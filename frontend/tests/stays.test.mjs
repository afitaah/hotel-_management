import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { request, belongsToSession } from "../src/shared/api.js";
import { normalizePath } from "../src/shared/nav.js";
import { branding } from "../src/shared/branding/config.js";

test("only Somalia hotel sidebars credit Abaal Software", () => {
  assert.equal(branding.sidebarCredit("SO"), "Powered by Abaal Software");
  assert.equal(branding.sidebarCredit("ET"), "Powered by HotelHub");
  assert.equal(branding.sidebarCredit("KE"), "Powered by HotelHub");
});

test("only an authenticated response from the current session can expire it",async t=>{
  const original=globalThis.window;
  globalThis.window=new EventTarget();
  t.after(()=>{if(original===undefined)delete globalThis.window;else globalThis.window=original});
  t.mock.method(globalThis,"fetch",async()=>new Response("{}",{status:401}));
  const events=[];
  window.addEventListener("haven:unauthorized",event=>events.push(event));
  await assert.rejects(request("login",null,null,{}),{status:401});
  assert.equal(events.length,0);
  const old={token:"old"},current={token:"new"};
  await assert.rejects(request("workspaces",old),{status:401});
  assert.equal(belongsToSession(events[0],current),false);
  await assert.rejects(request("workspaces",current),{status:401});
  assert.equal(belongsToSession(events[1],current),true);
});

test("room calendar and departure actions", async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { Housekeeping } = await server.ssrLoadModule("/src/features/housekeeping/Housekeeping.jsx");
  await t.test("housekeeping supervisors can clean their own assigned rooms", () => {
    const render = (status, mine, permission = "housekeeping.assign") =>
      renderToStaticMarkup(React.createElement(Housekeeping, {
        has: code => code === permission,
        list: key => key === "staff" ? [{ id:"user", name:"Alex", is_me:true }] :
          [{ id:"task", room:"201", floor:2, assignee:mine === null ? "" : "Alex", assignee_id:mine === null ? null : mine ? "user" : "other", assigned_to_me:mine, status }],
      }));
    assert.match(render("PENDING", null), /Assign to me/);
    assert.doesNotMatch(render("PENDING", false), /Assign to me/);
    assert.match(render("PENDING", true), /Alex \(you\).*Assign.*Start cleaning/);
    assert.match(render("IN_PROGRESS", true), /Mark clean/);
    assert.doesNotMatch(render("DONE", true), /Mark clean|Start cleaning|>Assign</);
    assert.match(render("PENDING", false), /Start cleaning/);
    assert.doesNotMatch(render("PENDING", null), /Start cleaning/);
    assert.match(render("IN_PROGRESS", false), /Mark clean/);
    assert.doesNotMatch(render("IN_PROGRESS", false, "housekeeping.view"), /Mark clean/);
    assert.match(render("IN_PROGRESS", false, "housekeeping.manage"), /Mark clean/);
    assert.match(render("PENDING", true, "housekeeping.assigned"), /Start cleaning/);
    assert.doesNotMatch(render("PENDING", true, "housekeeping.view"), /Start cleaning/);
  });
  const { invoiceQuote,calculationText } = await server.ssrLoadModule("/src/features/platform/InvoiceBook.jsx");
  const {termsPrice,renewalDue}=await server.ssrLoadModule("/src/features/platform/Subscriptions.jsx");
  const {accessRows}=await server.ssrLoadModule("/src/features/platform/BillingAccess.jsx");
  await t.test("billing access filters show inherited grants, missing managers and hidden members separately",()=>{
    const businesses=[{name:"Royal",hotels:[{id:"1"},{id:"2"},{id:"3"}],members:[
      {hotel_id:"1",level:"manager",inherited:true,name:"A"},
      {hotel_id:"1",level:"hidden",email:"desk@example.test"},
      {hotel_id:"2",level:"manager",name:"B"}
    ]}];
    assert.deepEqual(accessRows(businesses,"","review").map(r=>r.hotel.id),["1","3"]);
    assert.equal(accessRows(businesses,"desk").length,0);
    const [row]=accessRows(businesses,"DESK","all");
    assert.equal(row.listed.length,1);
    assert.equal(row.hidden,1);
    assert.equal(row.managers,1);
  });
  const {statements,reminder,checkReceipt}=await server.ssrLoadModule("/src/features/platform/BillingReview.jsx");
  await t.test("reminder dates and year-end renewal gaps",()=>{
    assert.deepEqual([null,-2,-1,0,1,3].map(reminder),["","2 days overdue","1 day overdue","Due today","Due in 1 day","Due in 3 days"]);
    const term={starts:"2026-01",ends:"2027-01",current_month:"2026-12"};
    assert.ok(renewalDue(term,[term]));
    assert.ok(!renewalDue(term,[term,{starts:"2027-01",ends:"2028-01"}]));
    assert.ok(renewalDue(term,[{starts:"2027-01",stopped_from:"2027-01"}]));
  });
  await t.test("statements separate payer identities, issuers, currencies and disputed balances",()=>{
    const row={tenant_id:"a",payer:"Group",issuer:"Hub",number:"1",balance:"0.11",currency:"USD"};
    const groups=statements([row,{...row,number:null},{...row,number:"2",disputed:true},
      {...row,number:"3",balance:"0.12"},{...row,tenant_id:"b"},{...row,currency:"ETB"},{...row,issuer:"Other"}]);
    assert.equal(groups.length,4);
    assert.equal(groups[0].open,23n);
    assert.equal(groups[0].held,11n);
  });
  await t.test("receipt checks reject wrong method, currency, amount and pending or reversed payments",()=>{
    const input={currency:"USD",amount:"12.1",method:"MOBILE_MANUAL",reference:" abc "};
    const row={currency:"USD",events:[{...input,number:"5",kind:"payment",reference:"ABC",amount:"12.10"}]};
    assert.equal(checkReceipt(row,input),"Matches receipt #5");
    for(const change of [{currency:"ETB"},{amount:"12.11"},{method:"BANK"},{reference:""},{amount:"1e1"}])
      assert.doesNotMatch(checkReceipt(row,{...input,...change}),/Matches/);
    row.events.push({number:"6",target:"5",kind:"reverse_request"});
    assert.equal(checkReceipt(row,input),"Reversal pending");
    row.events.push({number:"7",target:"6",kind:"reverse"});
    assert.equal(checkReceipt(row,input),"Receipt reversed");
  });
  await t.test("fee terms distinguish fixed, commission and hybrid pricing",()=>{
    const p={currency:"ETB",amount:"100.00",commission_rate:"0.00"};
    assert.equal(termsPrice(p),"ETB 100.00");
    assert.equal(termsPrice({...p,commission_rate:"5.00",amount:"0.00"}),"5.00% of room sales");
    assert.equal(termsPrice({...p,commission_rate:"5.00"}),"ETB 100.00 + 5.00% of room sales");
    assert.match(calculationText({base:"1000",rate:"5",commission:"50",fixed:"100"}),/1000 × 5% = 50 commission · Fixed fee 100/);
  });
  await t.test("invoice review rounds tax once and uses calendar days across leap day",()=>{
    assert.deepEqual(invoiceQuote({subtotal:"1250.75",today:"2024-02-16"},{tax_percent:"5.00",due_days:14}),
      {total:"1313.29",tax:"62.54",due:"2024-03-01"});
    assert.equal(invoiceQuote({subtotal:"0.10",today:"2024-02-16"},{tax_percent:"5.00",due_days:0}).tax,"0.01");
  });
  const { shiftMonth, termStatus, draftMonths, agreementSummary } = await server.ssrLoadModule("/src/features/platform/Subscriptions.jsx");
  await t.test("subscription periods start and end at whole month boundaries", () => {
    const term={id:"a",starts:"2025-12",ends:"2026-04",current_month:"2026-03"};
    assert.equal(shiftMonth(term.starts,1),"2026-01");
    assert.equal(shiftMonth("2026-01",-1),"2025-12");
    const fixed={starts:"2027-01",ends:"2028-01",currency:"USD",amount:"10.00"};
    assert.deepEqual(agreementSummary(fixed),{period:"Jan ? Dec 2027",months:12,total:"USD 120.00",last:"2027-12"});
    assert.equal(agreementSummary({...fixed,amount:"0.00",commission_rate:"9"}).total,"Varies by month");
    assert.equal(agreementSummary({...fixed,amount:"5.00",commission_rate:"3"}).total,"USD 60.00 + commission");
    assert.equal(agreementSummary({...fixed,stopped_from:"2027-02",amount:"625.37"}).total,"USD 625.37");
    assert.equal(agreementSummary({...fixed,stopped_from:fixed.starts}).months,0);
    assert.equal(agreementSummary({...fixed,starts:"2026-12"}).period,"Dec 2026 ? Dec 2027");
    assert.equal(termStatus(term),"Active");
    assert.equal(termStatus({...term,current_month:term.ends}),"Ended");
    assert.equal(termStatus({...term,current_month:"2025-11"}),"Scheduled");
    assert.equal(termStatus({...term,stopped_from:term.starts}),"Cancelled");
    assert.deepEqual(draftMonths(term,[{agreement_id:"a",month:"2026-01"}]),["2025-12","2026-02"]);
    assert.deepEqual(draftMonths({...term,stopped_from:"2026-01"},[]),["2025-12"]);
  });
  const { estimate, CurrencyReport } = await server.ssrLoadModule("/src/features/platform/Revenue.jsx");
  await t.test("HotelHub preview excludes tax, extras and payments from commission", () => {
    const hotel = {active:true, rooms:"1000.00", sales:"1200.00", tax:"180.00", collected:"-10.25"};
    const [row] = estimate([hotel],"5","0");
    assert.equal(row.fee,5000n);
    assert.equal(row.net,115000n);
    assert.equal(row.collected,-1025n);
    assert.equal(estimate([hotel],"0","50")[0].fee,5000n);
    assert.equal(estimate([hotel],"5","50")[0].fee,10000n);
    assert.equal(estimate([{...hotel,active:false}],"5","50")[0].fee,10000n);
    assert.equal(estimate([{...hotel,rooms:"0.10"}],"5","0")[0].fee,1n);
    assert.equal(estimate([hotel],"100.01","0"),null);
    assert.equal(estimate([hotel],"5","-1"),null);
    const props={hotels:[{...hotel,name:"Example",closed_days:28,month_days:28}],currency:"ETB",settings:{rate:"5"}};
    const render=calculator=>renderToStaticMarkup(React.createElement(CurrencyReport,{...props,calculator}));
    assert.doesNotMatch(render(false),/HotelHub estimate|50\.00/);
    assert.match(render(false),/Complete/);
    assert.match(render(true),/50\.00/);
    props.hotels[0].closed_days=12;
    assert.match(render(true),/Partial/);
  });
  const { firstArrival, moveArrival, bookingProblem, nightsBetween } =
    await server.ssrLoadModule("/src/features/reservations/Booking.jsx");
  await t.test("new bookings use hotel today and preserve nights across calendar boundaries", () => {
    const info = { business_date: "2026-12-09", hotel_today: "2026-12-23" };
    assert.equal(firstArrival(info), "2026-12-23");
    assert.equal(firstArrival({ ...info, business_date: "2026-12-24" }), "2026-12-24");
    assert.equal(moveArrival({}, "2026-12-31"), "2027-01-01");
    assert.equal(moveArrival({ arrival: "2026-12-23", departure: "2026-12-26" }, "2028-02-27"), "2028-03-01");
    assert.equal(nightsBetween("2028-02-27", "2028-03-01"), 3);
  });
  await t.test("invalid stays and guest counts cannot request rooms", () => {
    const check = change => bookingProblem({ arrival: "2026-12-23", departure: "2026-12-24",
      occupants: 1, ...change }, "2026-12-23");
    assert.equal(check({}), "");
    for (const change of [{arrival:"2026-12-09"}, {departure:""}, {departure:"2026-12-23"},
      {departure:"2027-12-25"}, {occupants:0}, {occupants:"1.5"}]) assert.ok(check(change));
  });
  const { StayManagement, stayStatus, overlaps, blockedReason } =
    await server.ssrLoadModule("/src/features/reservations/StayManagement.jsx");
  const active = { id:"r", status:"CHECKED_IN", arrival:"2026-12-20", departure:"2026-12-22",
    guest:"Sample Guest", reference:"RES-TEST", room:"203", occupants:2, folio_id:"f" };
  await t.test("monitor all checked-in guests even without the old reminder", () => {
    assert.equal(stayStatus(active,"2026-12-23"), "Overdue");
    assert.equal(stayStatus(active,"2026-12-22"), "Due today");
    assert.equal(stayStatus(active,"2026-12-21"), "In house");
    assert.ok(overlaps(active, "2026-12-23", "", "2026-12-23"));
    assert.ok(!overlaps({...active,status:"CHECKED_OUT",checkout_on:"2026-12-21"}, "2026-12-22", "", "2026-12-23"));
    assert.ok(blockedReason({active:true,housekeeping:"DIRTY",occupancy:"VACANT"}));
    assert.equal(blockedReason({active:true,housekeeping:"DIRTY",occupancy:"OCCUPIED"}), "");
  });
  await t.test("stay screen respects financial and operational permissions", () => {
    const render = can => renderToStaticMarkup(React.createElement(StayManagement, {
      context:{ info:{ hotel_today:"2026-12-23" } },date:"2026-12-09",has:()=>can,
      list:key=>key==="reservations"?[active]:key==="folios"&&can?[{id:"f",balance:700}]:[],
    }));
    assert.match(render(false), /Sample Guest/);
    assert.doesNotMatch(render(false), /Receive payment|Extend stay|Unpaid|Switch to flexible/);
    assert.match(render(true), /Receive payment/);
    assert.match(render(true), /Switch to flexible/);
    assert.match(render(true), /Nights since arrival<.*?>3</);
  });
  const { filterOptions } = await server.ssrLoadModule("/src/shared/SearchPicker.jsx");
  await t.test("room and guest searches match partial labels, numbers and contact details", () => {
    const rooms = [{value:"a",label:"101 Standard"}, {value:"b",label:"204 Deluxe"}];
    assert.deepEqual(filterOptions(rooms, "del 20"), [rooms[1]]);
    assert.deepEqual(filterOptions(rooms, "  "), rooms);
    assert.deepEqual(filterOptions(rooms, "205"), []);
    const guests = [{value:"g",label:"Sample Guest",keywords:"+251 912-345-678 guest@example.com"}];
    for (const term of ["sample", "912345", "EXAMPLE.COM"]) assert.deepEqual(filterOptions(guests, term), guests);
  });
  const { reportTypes, periodRange, totals, datedReport } = await server.ssrLoadModule("/src/features/dashboard/reportTypes.js");
  const { Dashboard } = await server.ssrLoadModule("/src/features/dashboard/Dashboard.jsx");
  const { Reports } = await server.ssrLoadModule("/src/features/dashboard/Reports.jsx");
  await t.test("Monday weeks, leap months, yearly periods and signed totals", () => {
    assert.deepEqual(periodRange("Last 7 days","2027-01-02"),["2026-12-27","2027-01-02"]);
    assert.deepEqual(periodRange("Day",""),["",""]);
    assert.deepEqual(periodRange("Month","2027-02-29"),["",""]);
    const expenses = reportTypes.find(r => r.id === "expenses");
    assert.equal(datedReport(expenses, "activity").columns[0][1], "Paid on");
    assert.equal(datedReport(expenses, "business").columns[0][1], "Business date");
    assert.deepEqual(periodRange("Week","2027-01-01"),["2026-12-28","2027-01-03"]);
    assert.deepEqual(periodRange("Month","2028-02-20"),["2028-02-01","2028-02-29"]);
    assert.deepEqual(periodRange("Year","2028-02-20"),["2028-01-01","2028-12-31"]);
    const report=reportTypes.find(r=>r.id==="payments");
    assert.equal(totals(report,[{collected:2.32},{collected:-0.21}]).collected,2.11);
  });
  await t.test("overview and report choices avoid disclosing finances to housekeeping", () => {
    const props={context:{info:{hotel:"Sample",hotel_today:"2026-12-23"},menus:[]},
      date:"2026-12-09", has:key=>key==="housekeeping.view", c:"ETB",
      data:{dashboard:{today:"2026-12-23",business_date:"2026-12-09",rooms:12,occupied:1,
        revenue:3500,collections:0,outstanding:3500,overdue:1}}};
    const overview=renderToStaticMarkup(React.createElement(Dashboard,props));
    assert.match(overview,/8%/);
    assert.match(overview,/14 days behind/);
    assert.doesNotMatch(overview,/ETB|Financial summary/);
    const reports=renderToStaticMarkup(React.createElement(Reports,props));
    assert.match(reports,/Housekeeping/);
    assert.doesNotMatch(reports,/Payment methods|Staff activity|Guest stays/);
  });
  await t.test("export preserves numeric amounts and keeps guest text out of spreadsheet formulas", async () => {
    const { workbook } = await server.ssrLoadModule("/src/features/dashboard/exportReport.js");
    const { unzipSync, strFromU8 } = await import("fflate");
    const bytes = workbook("Sample","Period",["Guest","Paid"],[["=1+2 & <name>",123.45]],null);
    const xml = strFromU8(unzipSync(bytes)["xl/worksheets/sheet1.xml"]);
    assert.match(xml,/=1[+]2 &amp; &lt;name&gt;/);
    assert.match(xml,/<v>123.45<[/]v>/);
    assert.doesNotMatch(xml,/<f>/);
  });
  const { tariffSheet } = await server.ssrLoadModule("/src/features/rates/tariffSheet.js");
  await t.test("CSV templates leave prices blank, quote names and keep example nights separate", () => {
    const types = [{name:'Suite, "Sea"',id:"a"}, {name:"=123",id:"b"}];
    const hotel = {hotel_code:"JIG",currency:"ETB"};
    const template = tariffSheet(types, "2028-02-28", hotel).csv;
    assert.ok(template.includes('"Suite, ""Sea""",,2028-02-28,,ETB,JIG,a'));
    assert.ok(template.includes("'=123,,2028-02-28,,ETB,JIG,b"));
    const sample = tariffSheet(types, "2028-02-28", hotel, true).csv;
    assert.ok(sample.includes(",2500,2028-02-28,,ETB,"));
    assert.ok(sample.includes(",2800,2028-02-29,2028-03-02,ETB,"));
  });
  const { Rates } = await server.ssrLoadModule("/src/features/rates/Rates.jsx");
  await t.test("tariff month and rate sources follow hotel today, including zero overrides", () => {
    const rows = {"room-types":[{id:"t",name:"Standard",rate:2500,active:true}],
      rates:[{type_id:"t",stay_date:"2028-02-17",rate:0}]};
    const html = renderToStaticMarkup(React.createElement(Rates, {
      date:"2028-02-17",c:"ETB",has:()=>false,list:k=>rows[k]||[],
    }));
    assert.match(html,/2028-02-01 to 2028-02-29/);
    assert.match(html,/ETB 2,500.00.*ETB 0.00.*Special price/);
    assert.match(html,/>Year</);
  });
  await t.test("nationalities use the hotel country and preserve older entries",async()=>{
    const {nationalityOptions,defaultNationality}=await server.ssrLoadModule("/src/features/guests/GuestFields.jsx");
    const options=nationalityOptions("ET");
    assert.equal(new Set(options.map(o=>o.code)).size,249);
    assert.equal(options[0].value,"Ethiopia");
    assert.equal(defaultNationality("SO"),"Somalia");
    assert.equal(nationalityOptions("SO")[0].value,"Somalia");
    assert.equal(nationalityOptions("ET","Legacy value")[0].value,"Legacy value");
  });
  const { AvailabilityCalendar, calendarStatus } = await server.ssrLoadModule("/src/features/availability/AvailabilityCalendar.jsx");
  const { openCheckIn } = await server.ssrLoadModule("/src/features/reservations/Reservations.jsx");
  await t.test("check-in identifies the date blocker before submission", () => {
    function review(arrival, allowed = true) {
      let modal;
      openCheckIn({ id:"r",room:"101",guest:"Sample",arrival,departure:"2026-12-25" }, {
        context:{info:{business_date:"2026-12-09",hotel_today:"2026-12-23"},menus:allowed?[{route:"/night-audit"}]:[]},
        open(...args){ modal = args; }
      });
      return [modal[3]._block_submit, renderToStaticMarkup(modal[7]())];
    }
    assert.equal(review("2026-12-09")[0],false);
    assert.equal(review("2026-12-23")[0],false);
    assert.match(review("2026-12-23")[1], /posts on 2026-12-23/);
    assert.match(review("2026-12-21")[1], /2026-12-09.*Open night audit/);
    assert.match(review("2026-12-21",false)[1], /Ask the night auditor/);
    assert.match(review("2026-12-24")[1], /Check-in opens/);
  });
  const { platformSummary } = await server.ssrLoadModule("/src/features/platform/Platform.jsx");
  await t.test("platform counts exclude test businesses and inactive hotels", () => {
    const hotel = {active:true,types:1,rooms:2,booking_staff:true};
    const live = {active:true,user_count:2,hotels:[hotel,{...hotel,booking_staff:false},{...hotel,active:false}]};
    const summary=platformSummary([live,{...live,smoke_test:true},{...live,active:false}]);
    assert.equal(summary.real.length,2);
    assert.equal(summary.hotels.length,2);
    assert.equal(summary.pending,1);
    assert.equal(summary.users,2);
  });
  const { settingsTabs } = await server.ssrLoadModule("/src/features/administration/Settings.jsx");
  await t.test("services group by availability and explain both directions of a dependency",async()=>{
    const {moduleGroups,blockedReason}=await server.ssrLoadModule("/src/features/administration/BusinessModules.jsx");
    const service={code:"HK",title:"Housekeeping",ready:true,entitled:true,enabled:true};
    const child={code:"X",title:"Room cleaning",dependencies:["HK"],ready:true,entitled:true,enabled:true};
    const all=[service,child,{code:"ADMIN",core:true},{code:"HR",ready:false},{code:"LAUNDRY",ready:true,entitled:false}];
    const groups=moduleGroups(all);
    assert.deepEqual(groups.included,[service,child]);
    assert.equal(groups.core[0].code,"ADMIN");
    assert.equal(groups.planned[0].code,"HR");
    assert.equal(groups.outside[0].code,"LAUNDRY");
    assert.equal(blockedReason(service,all),"Turn off Room cleaning first.");
    assert.equal(blockedReason({...child,enabled:false},[{...service,enabled:false}]),"Turn on Housekeeping first.");
    assert.equal(blockedReason({...child,enabled:false},all),"");
  });
  const { moveMenu,menuChanges } = await server.ssrLoadModule("/src/features/administration/SidebarEditor.jsx");
  await t.test("menu ordering resolves ties within a section and preserves customizations",()=>{
    const menu=[
      {code:"FRONT",sort_order:5},
      {code:"ROOMS",parent_code:"FRONT",sort_order:10,icon:"bed",translations:{so:"Qolalka"}},
      {code:"ADMIN",sort_order:10},
      {code:"GUESTS",parent_code:"FRONT",sort_order:10},
    ];
    const moved=moveMenu(menu,"GUESTS","ROOMS");
    assert.deepEqual(moved.map(m=>m.code),["FRONT","GUESTS","ADMIN","ROOMS"]);
    assert.equal(moved[3].translations.so,"Qolalka");
    assert.equal(moved[3].sort_order,20);
    assert.deepEqual(menuChanges(menu,moved).map(m=>m.code),["ROOMS"]);
    assert.equal(moveMenu(menu,"ROOMS","ADMIN"),menu);
    assert.deepEqual(menuChanges(menu,menu),[]);
  });
  await t.test("administration starts on a permitted section", () => {
    assert.deepEqual(settingsTabs(code => code === "hotels.view"), ["Hotels","Security"]);
    assert.deepEqual(settingsTabs(code => code === "modules.view",true), ["Modules","Security"]);
    assert.equal(normalizePath("/staff/"),"/settings");
    assert.deepEqual(settingsTabs(code => code==="staff.manage"),["Staff & permissions","Security"]);
    const managing = new Set(["staff.manage","members.view","roles.view","roles.assign","hotels.view"]);
    assert.deepEqual(settingsTabs(code => managing.has(code)),["Staff & permissions","Hotels","Security"]);
    assert.equal(settingsTabs(() => true,true).length, 5);
    assert.deepEqual(settingsTabs(()=>true),["Staff & permissions","Hotels","Security"]);
    assert.equal(settingsTabs(() => true)[0],"Staff & permissions");
  });
  const {branchIndex,roleSummary}=await server.ssrLoadModule("/src/features/administration/RoleAccess.jsx");
  const {assignedRoles}=await server.ssrLoadModule("/src/features/administration/StaffDirectory.jsx");
  await t.test("separate cashier IDs, deduplicate multi-branch staff and distinguish incomplete coverage",()=>{
    const links=[{role_id:"a",title:"Cashier (staff)",hotel_id:"1"},{role_id:"a",title:"Cashier (staff)",hotel_id:"2"}];
    const people=[{id:"x",active:true,links},{id:"y",active:false,links:links.slice(0,1)}];
    const assigned=assignedRoles(people);
    assert.equal(assigned[0].staff.size,2);
    assert.equal(assigned[0].active.size,1);
    const config={members:people,roles:[{id:"a",code:"STAFF_CASHIER"},{id:"b",code:"CASHIER"}],can_view_assignments:true,assignments:people.flatMap(p=>p.links.map(l=>({...l,user_id:p.id})))};
    assert.match(roleSummary(config).get("b").message,/Other branches/);
    config.all_branch_assignments=true;
    assert.match(roleSummary(config).get("b").message,/No staff/);
    assert.match(roleSummary(config).get("a").message,/2 assigned .1 active. . 2 branches/);
    config.can_view_assignments=false;
    assert.match(roleSummary(config).get("b").message,/unavailable/);
  });
  await t.test("role lists preserve company ownership and show only the current branch's staff",()=>{
    const roster=Array.from({length:500},(_,i)=>({role_id:"manager",user_id:String(i),hotel_id:i%2?"b":"a"}));
    const {byRole,byMember}=branchIndex([...roster,{role_id:"owner",user_id:"0",hotel_id:null}],"a");
    assert.equal(byRole.get("manager").size,250);
    assert.deepEqual(byMember.get("0").map(a=>a.role_id),["manager","owner"]);
    assert.equal(byMember.has("1"),false);
    const wide={role_id:"manager",user_id:"0",hotel_id:null};
    for(const links of [[wide,roster[0]],[roster[0],wide]]){
      assert.equal(branchIndex(links,"a").byRole.get("manager").get("0"),wide);
    }
  });
  const { assignmentProblem } = await server.ssrLoadModule("/src/features/administration/RoleTools.jsx");
  await t.test("role assignment requires a scope, confirms all hotels and prevents duplicate coverage", () => {
    const current = {role_id:"cashier",hotel_id:"hotel-a"};
    assert.ok(assignmentProblem({...current,hotel_id:""},[]));
    assert.ok(assignmentProblem(current,[current]));
    assert.ok(assignmentProblem(current,[{...current,hotel_id:null}]));
    assert.equal(assignmentProblem(current,[{...current,hotel_id:"hotel-b"}]),"");
    assert.ok(assignmentProblem({...current,hotel_id:"ALL"},[]));
    assert.equal(assignmentProblem({...current,hotel_id:"ALL",confirmAll:true},[]),"");
  });
  const { NightAudit } = await server.ssrLoadModule("/src/features/night-audit/NightAudit.jsx");
  await t.test("night audit previews only the current accounting date", () => {
    const render = date => renderToStaticMarkup(React.createElement(NightAudit, {
      context:{info:{hotel_today:"2026-12-23",currency:"ETB"}}, date:"2026-12-11",
      list:()=>[], has:()=>true, data:{"empty-days":{date,count:0,charges:[
        {room:"204",amount:3500},{room:"205",amount:900.25,renewal:true}
      ]}},
    }));
    assert.match(render("2026-12-11"), /ETB 4,400.25.*204.*Flexible renewal/);
    assert.doesNotMatch(render("2026-12-10"), /Estimated new room charges/);
    assert.match(render("2026-12-10"), /disabled/);
  });
  await t.test("night audit guards dates, permissions, stale data and guest decisions", () => {
    const date = "2026-12-11";
    const render = ({today="2026-12-23", bookings=[], preview={}, close=true, error=""} = {}) =>
      renderToStaticMarkup(React.createElement(NightAudit, {
        context:{info:{hotel_today:today,currency:"ETB",timezone:"Africa/Addis_Ababa"}},
        date, list:key=>key==="reservations" ? bookings : [],
        has:key=>key!=="night_audit.close" || close, loadError:error,
        data:{"empty-days":{date,count:0,charges:[],...preview}},
      }));
    assert.match(render({today:date}), /Up to date.*disabled/);
    assert.match(render({today:"2026-12-10"}), /Ahead of today.*disabled/);
    assert.match(render({error:"Unavailable"}), /Refresh to reload.*disabled/);
    assert.doesNotMatch(render({close:false}), /Close business date/);
    const stay = {status:"CHECKED_IN",departure:date,room:"204",id:"1"};
    assert.match(render({bookings:[stay]}), /Review 1 booking.*204.*disabled/);
    assert.match(render({bookings:[{status:"CONFIRMED",arrival:date,id:"2"}]}), /no-show.*disabled/);
    const flexible = render({bookings:[{...stay,flexible:true}]});
    assert.match(flexible, /Renews for one night/);
    assert.doesNotMatch(flexible, /disabled/);
    assert.match(render({bookings:[{...stay,flexible:true,departure:"2026-12-10"}]}), /disabled/);
    assert.match(render({preview:{count:3,next:"2026-12-14"}}), /Close 3 empty days/);
    assert.doesNotMatch(render({preview:{count:3,next:"2026-12-25"}}), /Close 3 empty days/);
  });
  await t.test("night audit explains later arrivals and separates posted nights from the estimate", () => {
    const date = "2026-12-12";
    const bookings = [
      {id:"1", room:"204", guest:"Fixed guest", status:"CHECKED_IN", departure:date, arrival:"2026-12-09"},
      {id:"2", room:"104", guest:"Later guest", status:"CHECKED_IN", departure:"2026-12-25", arrival:"2026-12-23"},
    ];
    const history = [{business_date:"2026-12-11",closed_at:"2026-12-23T10:00:00Z",
      rooms:[{room:"204",guest:"Fixed guest",reference:"A",amount:3500}]}];
    const markup = renderToStaticMarkup(React.createElement(NightAudit, {
      date, context:{info:{hotel_today:"2026-12-23",currency:"ETB",timezone:"Africa/Addis_Ababa"}},
      list:key=>key==="reservations"?bookings:history, has:()=>true,
      data:{"empty-days":{date,count:0,charges:[],posted:[{id:"2",business_date:"2026-12-23",amount:2500}]}},
    }));
    assert.match(markup,/12 Dec 2026.*22 Dec 2026.*Tonight/);
    assert.match(markup,/ETB 0.00.*Departure due.*Later guest.*23 Dec 2026 already posted.*ETB 2,500.00/);
    assert.match(markup,/Closing history.*Room 204.*Fixed guest.*ETB 3,500.00/);
  });
  const { ReservationTable } = await server.ssrLoadModule("/src/features/reservations/ReservationTable.jsx");
  const { AccountSummary, summarize, openCheckout, PaymentChoice } = await server.ssrLoadModule("/src/features/reservations/Checkout.jsx");
  const { openPayment } = await server.ssrLoadModule("/src/features/billing/Folios.jsx");
  await t.test("Guest Account suggests only the unpaid portion including unposted nights", () => {
    let form;
    const row = { status: "CHECKED_IN", balance: -500, pending: 1500, checkout_balance: 1000 };
    openPayment((...args) => { form = args; }, row, "ETB");
    assert.equal(form[3].amount, 1000);
    assert.equal(form[3].expected_balance, -500);
    assert.match(renderToStaticMarkup(form[7](form[3], () => {})), /Due after payment.*0.00/);
    openPayment((...args) => { form = args; }, { ...row, checkout_balance: 0 }, "ETB");
    assert.equal(form[3].amount, "");
  });
  await t.test("checkout distinguishes outstanding, settled and credit balances", () => {
    const charge = { kind: "CHARGE", amount: 3500 };
    const paid = { kind: "PAYMENT", amount: 3500 };
    const render = (entries, viewAccount) => renderToStaticMarkup(React.createElement(
      AccountSummary, { totals: summarize(entries), currency: "ETB", viewAccount }));
    assert.match(render([charge], () => {}), /Amount due.*ETB 3,500.00.*Open guest account/);
    assert.match(render([charge]), /Ask a cashier/);
    assert.doesNotMatch(render([charge, paid], () => {}), /Open guest account/);
    assert.match(render([charge, paid, {kind: "CHARGE", amount: -50}]), /Guest credit.*50.00/);
    assert.equal(summarize([charge, paid, {kind: "PAYMENT", amount: -25}]).balance, 25);
    const covered = summarize([charge, {kind: "PAYMENT", amount: 7000}], 3500);
    assert.equal(covered.balance, 0);
    assert.equal(summarize([charge, paid], 3500).balance, 3500);
    assert.match(renderToStaticMarkup(React.createElement(AccountSummary,
      { totals: covered, currency: "ETB" })), /Room nights to post at checkout.*3,500.00.*Amount due.*0.00/);
    assert.throws(() => summarize([{ kind: "OTHER", amount: 100 }]));
  });
  await t.test("checkout starts blocked and opens only the matching guest account", () => {
    let form, selected;
    const row = { id: "stay", folio_id: "folio-204", departure: "2026-12-12", room: "204" };
    openCheckout(row, { date: "2026-12-09", open: (...args) => { form = args; },
      has: () => true, showFolio: id => { selected = id; } });
    assert.equal(form[3]._block_submit, true);
    assert.equal(form[4], "check-out");
    form[7](form[3], () => {}).props.viewAccount();
    assert.equal(selected, "folio-204");
  });
  await t.test("manual payment requires confirmation with an optional reference and no dropdown", () => {
    const render = data => renderToStaticMarkup(React.createElement(PaymentChoice, {
      data, balance: 3500, currency: "ETB", update() {},
    }));
    assert.doesNotMatch(render({}), /Payment reference/);
    const html = render({ collect_payment: true });
    assert.doesNotMatch(html, /<select/);
    assert.equal(html.match(/type="radio"/g).length, 3);
    assert.match(html, /<input type="radio"[^>]*checked=""[^>]*value="CASH"/);
    assert.match(render({ collect_payment: true, category: "BANK" }), /by bank transfer/);
    assert.match(render({ collect_payment: true, category: "MOBILE_MANUAL" }), /by mobile payment/);
    assert.match(html, /I received ETB 3,500.00 in cash/);
    assert.match(html, /Payment reference \(optional\)/);
    assert.doesNotMatch(html.match(/<input type="text"[^>]*>/)[0], /required/);
  });
  const date = "2026-12-31";
  const calendar = room => renderToStaticMarkup(React.createElement(AvailabilityCalendar, {
    date, days: 2, rooms: [{ id: "room", number: "201", calendar_start: date,
      calendar_end: "2027-01-14", ...room }],
  }));

  await t.test("occupied rooms stay blocked after planned departure without guest details", () => {
    const html = calendar({ occupancy: "OCCUPIED", reserved_dates: [] });
    assert.match(html,/>Occupied<.*>Blocked</);
    assert.doesNotMatch(html, />Open</);
  });
  await t.test("history requires a closed night for vacancy and records for stays",()=>{
    const past="2026-12-30", room={occupancy:"OCCUPIED"};
    assert.equal(calendarStatus(room,past,date,null,false),"Unknown");
    assert.equal(calendarStatus(room,past,date,null,true),"Vacant");
    assert.equal(calendarStatus(room,past,date,{status:"CHECKED_IN"},false),"Stayed");
    assert.equal(calendarStatus(room,past,date,{status:"CHECKED_OUT"},true),"Unknown");
    assert.equal(calendarStatus(room,past,date,{status:"CHECKED_OUT",checkout_on:date},true),"Stayed");
  });
  await t.test("missing inventory never appears open", () => {
    assert.doesNotMatch(calendar({}), />Open</);
  });
  await t.test("room dates show future bookings across year boundaries", () => {
    const html = calendar({ occupancy: "VACANT", reserved_dates: ["2027-01-01"] });
    assert.match(html, />Open<.*>Booked</);
  });
  await t.test("extension requires permission and a checked-in guest", () => {
    const render = (allowed, status) => renderToStaticMarkup(React.createElement(ReservationTable, {
      rows: [{ id: "stay", status, departure: date, occupants: 2 }],
      date, action() {}, extend() {}, has: code => allowed && code === "stays.extend",
    }));
    assert.match(render(true, "CHECKED_IN"), /awaiting checkout.*Extend stay/);
    assert.doesNotMatch(render(false, "CHECKED_IN"), /Extend stay/);
    assert.doesNotMatch(render(true, "CHECKED_OUT"), /Extend stay/);
  });
});

import {parseRows,reviewRows} from "../src/features/rooms/inventory.js";

test("Excel review keeps source lines, distinguishes existing and repeated rooms and rechecks edits",()=>{
  const draft=parseRows("Room number\tType code\tFloor\n202\tSGL001\t2\n203\tSGL001\t2",false);
  const check=()=>reviewRows(draft,false,[{name:"Single",type_code:"SGL001"}],[{number:"202",type:"Deluxe Room"}]);
  assert.match(check()[0].errors[0],/Room 202 already exists as Deluxe Room/);
  draft[0].cells[0]="203";
  assert.match(check()[1].error,/repeats row 2/);
  draft[0].cells[0]="004";
  assert.ok(check().every(r=>!r.error));
  assert.equal(check()[0].value.number,"004");
  draft[0].cells[1]="";
  assert.ok(check()[0].errors[1]);
  assert.throws(()=>parseRows("101\tSGL001\t1\textra",false));
});

test("Excel review identifies both price and capacity errors",()=>{
  const draft=parseRows("Twin Room\t-1\t0",true);
  const [row]=reviewRows(draft,true,[],[]);
  assert.ok(row.errors[1] && row.errors[2]);
  assert.equal(row.detail,"TWN001");
});

import {permissionGroups,visiblePermissions,selectionPlan,applySelection} from "../src/features/administration/permissionCatalog.js";
test("bulk changes preserve protected, legacy, unknown, filtered and unavailable permissions",()=>{
 const old=new Set(["admin.manage","future.read","payments.refund","guests.view","rooms.view"]);
 const items=permissionGroups(["dashboard.view","admin.manage","payments.refund","guests.view","rooms.view","roles.update","expenses.void","platform.admin","rates.update","reservations.view"].map(code=>({code,title:code,available:code!=="rooms.view"})),old,[],code=>code!=="reservations.view");
 assert.equal(items.some(p=>p.code==="platform.admin"),false);
 const additions=selectionPlan(items,old,true);
 assert.deepEqual(additions.changes.map(p=>p.code),["dashboard.view"]);
 const next=applySelection(old,additions.changes,true);
 const visible=visiblePermissions(items,next,"dashboard",true);
 const reset=applySelection(next,selectionPlan(visible,next,false).changes,false);
 assert.deepEqual(reset,old);
 assert.equal(selectionPlan(items,old,false).changes.length,1);
 assert.ok(items.find(p=>p.code==="future.read").locked);
 assert.equal(applySelection(old,items.filter(p=>p.locked),false).size,old.size);
});
test("search supports menu names, older terms and codes",()=>{
 const items=permissionGroups([{code:"folios.view",title:"View folios",module_code:"BILLING"},{code:"rates.update",title:"Update tariffs"}],new Set());
 for(const q of ["guest accounts","View folios","folios.view","billing"])assert.equal(visiblePermissions(items,new Set(),q,false)[0].code,"folios.view");
 assert.equal(visiblePermissions(items,new Set(),"tariffs",false)[0].section,"Special pricing");
});

import {previewSections, previewResult} from "../src/features/administration/accessPreview.js";
test("access preview separates page access, branch restrictions and financial actions",()=>{
 const detail={member:{active:true},finance:{split:true,edit:true,rename:false,reports:false},effective_codes:["expenses.view","expenses.edit","payments.collect"],blocked:{}};
 const sections=previewSections(detail);
 const check=row=>previewResult(detail,row,{"folios.view":"View guest accounts"});
 const payment=sections["Guest accounts"][1];
 assert.match(check(payment).reason,/View guest accounts/);
 assert(check(sections.Expenses[2]).allowed);
 assert(!check(sections.Expenses[3]).allowed);
 assert(!check(sections.Reports[0]).allowed);
 detail.blocked["folios.view"]="Module disabled";
 assert.match(check(payment).reason,/Module disabled/);
 detail.effective_codes.push("folios.view");
 assert(check(payment).allowed);
 detail.workspace_block="Member inactive";
 detail.member.active=false;
 assert(!check(payment).allowed);
 assert.match(check(payment).reason,/inactive/);
});
