"use strict";
const el = id => document.getElementById(id);
const appearance = el("appearance");
const themeKey = "hotelhub.appearance";
const darkMode = matchMedia("(prefers-color-scheme: dark)");
function applyAppearance() {
  const dark = appearance.value === "dark" || (appearance.value === "system" && darkMode.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}
function readAppearance() {
  let mode;
  try { mode = localStorage.getItem(themeKey); } catch { /* Storage disabled */ }
  appearance.value = ["light", "dark"].includes(mode) ? mode : "system";
  applyAppearance();
}
appearance.onchange = () => {
  try { localStorage.setItem(themeKey, appearance.value); } catch { /* Tab only */ }
  applyAppearance();
};
darkMode.addEventListener("change", applyAppearance);
window.addEventListener("storage", event => {
  if (event.key === themeKey || event.key === null) readAppearance();
});
readAppearance();
const dialog = document.querySelector("dialog");
const fieldBox = el("fields");
let token = "", data, saveAction;
const names = new Intl.DisplayNames(["en"], {type:"currency"});
function add(parent,tag,text,cls="") {
  const child=document.createElement(tag);
  child.className=cls;
  if(text)child.textContent=text;
  parent.append(child);
  return child;
}
function button(parent,text,action) {
  const b=add(parent,"button",text,"quiet");
  b.type="button"; b.onclick=action;
}
const hidePassword = new WeakMap();
function passwordToggle(field, label) {
  const caption = field.parentElement;
  field.id = field.form.id + "-" + field.name;
  caption.htmlFor = field.id;
  const wrap = document.createElement("div");
  wrap.className = "password-entry";
  caption.after(wrap);
  wrap.append(field);
  field.spellcheck = false;
  field.autocapitalize = "none";
  const toggle = add(wrap,"button");
  toggle.type = "button";
  const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
  svg.setAttribute("viewBox","0 0 24 24");
  svg.setAttribute("aria-hidden","true");
  const eye = document.createElementNS(svg.namespaceURI,"path");
  svg.append(eye);
  toggle.append(svg);
  function reveal(visible) {
    field.type = visible ? "text" : "password";
    toggle.setAttribute("aria-label",(visible ? "Hide " : "Show ") + label);
    eye.setAttribute("d",visible
      ? "M3 3l18 18 M9 5.5A10 10 0 0 1 12 5c6.5 0 10 7 10 7s-1 2-3 3.8 M6 7C3.4 9.1 2 12 2 12s3.5 7 10 7q2 0 4-1 M10 10a3 3 0 0 0 4 4"
      : "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0");
  }
  hidePassword.set(field, () => reveal(false));
  reveal(false);
  toggle.onclick = () => reveal(field.type === "password");
}
passwordToggle(el("login").elements.password, "password");
function hidePasswords(event) {
  event.target.querySelectorAll(".password-entry input[type=text]").forEach(field => hidePassword.get(field)());
}
document.addEventListener("submit",hidePasswords);
document.addEventListener("reset",hidePasswords);

function clearSession(){
  token="";data=null;saveAction=null;
  dialog.close();fieldBox.replaceChildren();
  el("home").hidden=el("logout").hidden=true;
  el("events").replaceChildren();el("sites").replaceChildren();
  el("login").hidden=false;
}
async function api(path,body={}){
  const response=await fetch("/"+path,{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify(body)});
  const result=await response.json();
  if(response.status===401)clearSession();
  if(!response.ok)throw Error(result.error);
  return result;
}
const countryName=code=>data.countries.find(c=>c.Code===code)?.Name || code;
function form(title,submit,action){
  dialog.querySelector("h2").textContent=title;
  el("save").textContent=submit;
  fieldBox.replaceChildren();el("error").textContent="";
  saveAction=action;
}
function input(label,name,type="text"){
  const field=add(add(fieldBox,"label",label),"input");
  Object.assign(field,{name,type,required:true});
  if(type==="password"){field.minLength=8;field.autocomplete="new-password";passwordToggle(field,"temporary password");}
}
function select(label,name,options,value=""){
  const field=add(add(fieldBox,"label",label),"select");
  Object.assign(field,{name,required:true});
  field.add(new Option("Choose "+label.toLowerCase(),""));
  for(const [key,title] of options)field.add(new Option(title,key));
  field.value=value;
  return field;
}
function currency(value){
  const codes=Object.keys(data.currencies).sort();
  return select("Default currency","currency",codes.map(c=>[c,c+" — "+names.of(c)]),value);
}
el("create").onclick=()=>{
  form("New platform","Create platform",values=>api("create",values));
  add(fieldBox,"p","Create settings first. Start the local site before adding its first administrator.");
  const available=data.countries.filter(c=>!data.sites.some(s=>s.country===c.Code));
  const c=select("Country","country",available.map(i=>[i.Code,i.Name]));
  const zone=select("Time zone","timezone",data.zones.map(z=>[z,z.replaceAll("_"," ")]));
  const cur=currency("");
  c.onchange=()=>{
    cur.value=available.find(item=>item.Code===c.value)?.Currency || "";
    zone.value=({KE:"Africa/Nairobi",DJ:"Africa/Djibouti",UG:"Africa/Kampala",TZ:"Africa/Dar_es_Salaam"})[c.value] || "";
  };
  dialog.showModal();
};
function changeCurrency(site){
  form(countryName(site.country)+" billing","Save default",values=>{
    if(values.currency===site.currency)throw Error("Choose a different currency.");
    return api("currency",{country:site.country,previous:site.currency,revision:site.revision,currency:values.currency,confirm:true});
  });
  add(fieldBox,"p","Current default "+site.currency+". Only new businesses will use the new default. Existing prices, payments and balances stay in their original currency.");
  currency(site.currency);dialog.showModal();
}
function newAdmin(site){
  form("Add administrator · "+countryName(site.country),"Create administrator",values=>api("admin",{...values,country:site.country}));
  add(fieldBox,"p","Grants full local platform administration, including access to manage businesses. The administrator must change the temporary password at sign-in.");
  input("Full name","name");input("Email address","email","email");input("Temporary password (min 8 characters, max 72 bytes)","password","password");
  dialog.showModal();
}
function status(site,admin){
  const verb=admin.active?"Disable":"Enable";
  form(verb+" administrator",verb+" access",()=>api("status",{country:site.country,id:admin.id,active:!admin.active,confirm:true}));
  add(fieldBox,"p",verb+" access for "+admin.email+" in "+countryName(site.country)+"?"+(admin.active?" Current sessions will end.":""));
  dialog.showModal();
}
async function refresh(){
  el("alert").textContent="";
  data=await api("overview");
  el("login").hidden=true;el("logout").hidden=el("home").hidden=false;
  el("sites").replaceChildren();el("events").replaceChildren();
  for(const site of data.sites){
    const card=add(el("sites"),"article","","card");
    const head=add(card,"div","","site-head");
    add(head,"h2",countryName(site.country));
    add(head,"span",site.web_port?"Configured":"Setup required",site.web_port?"":"pending");
    add(card,"p",site.timezone.replaceAll("_"," ")+" · "+(site.web_port?"Port "+site.web_port:"Awaiting local setup"));
    add(card,"small","DEFAULT CURRENCY");
    add(card,"h2",site.currency+" · "+names.of(site.currency));
    const actions=add(card,"div","","actions");
    button(actions,"Change currency",()=>changeCurrency(site));
    if(!site.web_port){
      add(card,"p","Run once from the project folder, then refresh this page and add an administrator.");
      add(card,"code","./start-platform.cmd "+site.country);
      continue;
    }
    button(actions,"Add administrator",()=>newAdmin(site));
    add(card,"small","LOCAL ADMINISTRATORS");
    if(!site.admins.length)add(card,"p","Add the first administrator to enable sign-in.");
    for(const admin of site.admins){
      const row=add(card,"div","","person");
      const info=add(row,"div",admin.name);
      add(info,"span",admin.email+(admin.active?"":" · Disabled"));
      button(row,admin.active?"Disable":"Enable",()=>status(site,admin));
    }
  }
  for(const item of data.events)add(el("events"),"div",[new Date(item.recorded_at).toLocaleString(),item.email,item.country,item.action,item.detail].join(" · "));
  if(!data.events.length)add(el("events"),"p","No changes yet.");
}
function error(e){el("alert").textContent=e.message;}
el("login").onsubmit=async event=>{
  event.preventDefault();
  const form=event.currentTarget;
  const values=Object.fromEntries(new FormData(form));form.reset();
  try{token=(await api("login",values)).token;await refresh();}catch(e){error(e);}
};
el("edit").onsubmit=async event=>{
  event.preventDefault();el("save").disabled=true;
  try{
    await saveAction(Object.fromEntries(new FormData(event.currentTarget)));
    dialog.close();await refresh();
  }catch(e){if(dialog.open)el("error").textContent=e.message;else error(e);}
  finally{el("save").disabled=false;}
};
el("refresh").onclick=()=>refresh().catch(error);
el("logout").onclick=async()=>{try{await api("logout");}finally{clearSession();}};
el("cancel").onclick=()=>dialog.close();
dialog.onclose=()=>fieldBox.replaceChildren();
