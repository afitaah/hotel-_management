import React,{useState} from "react";
import {Button,Icon,Modal,Panel} from "../../shared/ui";
import "./sidebar-editor.css";

const group = row => row.parent_code || "";
const siblings = (rows,parent) => rows.filter(r=>group(r)===parent);
const available = row => row.module_ready && row.module_enabled && row.module_entitled;
const translations = row => Object.entries(row.translations||{}).map(([locale,title])=>({locale,title}));
const linked = {"/dashboard":"Reports","/reservations":"Stay Management"};

// Preserve the registry order until a user reorders one set of siblings.
// Assign distinct ranks to that set even when the original numbers were tied.
export function moveMenu(rows,code,target){
  const row=rows.find(r=>r.code===code);
  if(!row || target===code)return rows;
  const list=siblings(rows,group(row));
  const index=list.findIndex(r=>r.code===target);
  if(index<0)return rows;
  list.splice(list.indexOf(row),1);
  list.splice(index,0,row);
  const ranked=list.map((item,i)=>({...item,sort_order:(i+1)*10}));
  let cursor=0;
  return rows.map(item=>group(item)===group(row)?ranked[cursor++]:item);
}

export function menuChanges(original,rows){
  const changes=[];
  for(const r of rows){
    const old=original.find(item=>item.code===r.code);
    const change={code:r.code,title:r.title,sort_order:r.sort_order,visible:r.visible};
    if(old.parent_setting!==r.parent_setting)change.parent_code=r.parent_setting;
    if(old.icon_override!==r.icon_override)change.icon=r.icon_override||"REGISTRY_DEFAULT";
    if(r.labels && JSON.stringify(r.labels)!==JSON.stringify(translations(old)))change.translations=r.labels;
    if(old.title!==r.title || old.visible!==r.visible || old.sort_order!==r.sort_order ||
       change.parent_code || change.icon || change.translations)changes.push(change);
  }
  return changes;
}

export function SidebarEditor({config,mutate,loading,setDirty}){
  const [draft,setDraft]=useState(null);
  const [editing,edit]=useState(null);
  const [reorder,arrange]=useState(false);
  const [preview,show]=useState(false);
  const [busy,wait]=useState(false);
  const [error,fail]=useState("");
  const source=config.menus||[];
  const original=draft?.original||source;
  const rows=draft?.rows||source;
  const stale=!!draft && JSON.stringify(original)!==JSON.stringify(source);
  const changes=menuChanges(original,rows);
  const manage=config.can_manage_menus;
  const disabled=loading||busy||stale;
  function update(next){
    const dirty=menuChanges(original,next).length>0;
    setDraft(dirty?{original,rows:next}:null);
    setDirty(dirty);
    fail("");
  }
  function replace(item){
    const current=rows.find(r=>r.code===item.code);
    if(group(item)===group(current)){
      update(rows.map(r=>r===current?item:r));
    }else{
      const peers=siblings(rows,group(item));
      update([...rows.filter(r=>r!==current),{...item,sort_order:(peers.at(-1)?.sort_order||0)+10}]);
    }
    edit(null);
  }
  function reset(){setDirty(false);setDraft(null);fail("");arrange(false);}
  async function save(){
    if(disabled||!changes.length)return;
    wait(true);fail("");
    try{
      await mutate("menu",{expected:original,changes});
      reset();
    }catch(err){fail(err.message);}
    finally{wait(false);}
  }
  function renderList(parent=""){
    const list=siblings(rows,parent);
    const section=rows.find(r=>r.code===parent);
    return list.map((row,i)=>{
      const children=siblings(rows,row.code);
      const hiddenByGroup=section && (!section.visible || !available(section));
      const visible=row.visible && available(row) && !hiddenByGroup;
      if(preview && (!visible || (!row.route && !children.some(r=>r.visible && available(r)))))return null;
      const note=!available(row)?"Service off":hiddenByGroup?"Hidden by "+section.title:!row.visible?"Hidden":
        !row.route?children.filter(r=>r.visible && available(r)).length+" of "+children.length+" pages shown":
        linked[row.route]?"Also controls "+linked[row.route]:"";
      return <div key={row.code} className={row.route?"se-page":"se-section"}>
        <div className={"se-row"+(!visible?" se-muted":"")}>
          <span className="se-icon"><Icon name={row.icon} size={18}/></span>
          <div className="se-name"><b>{row.title}</b>{note && !preview && <small>{note}</small>}</div>
          {!preview && (manage?reorder?
            <div className="se-arrows">
              {[-1,1].map(step=>{
                const label="Move "+row.title+(step<0?" up":" down");
                return <button key={step} type="button" aria-label={label} title={label} disabled={disabled||!list[i+step]}
                  onClick={()=>update(moveMenu(rows,row.code,list[i+step].code))}><Icon name="arrow" size={17}/></button>;
              })}
            </div>:
            <>
              <button className="text-btn" type="button" aria-label={"Edit "+row.title} disabled={disabled} onClick={()=>edit(row)}>Edit</button>
              {row.code==="ADMIN"?<span className="se-lock" title="Administration stays visible" aria-label="Always visible"><Icon name="lock" size={17}/></span>:
                <button type="button" role="switch" className="se-switch" aria-label={"Show "+row.title} aria-checked={row.visible}
                  disabled={disabled} onClick={()=>replace({...row,visible:!row.visible})}/>}
            </>:<small>{visible?"Shown":"Hidden"}</small>)}
        </div>
        {preview && linked[row.route] && <div className="se-row"><span className="se-icon"><Icon name={row.route==="/dashboard"?"reports":"bed"} size={18}/></span>{linked[row.route]}</div>}
        {!row.route && <div className="se-children">{renderList(row.code)}</div>}
      </div>;
    });
  }
  return <div className="sidebar-editor">
    <Panel title={preview?"Sidebar preview":"Sidebar menu"}
      subtitle={preview?"Staff see only the pages their roles allow.":manage?"Applies to all branches. Change staff permissions in Roles & access.":"View only. A company administrator manages this sidebar."}
      action={<div className="row-actions">
        {manage&&!preview&&<Button kind="secondary" disabled={disabled} onClick={()=>arrange(!reorder)}>{reorder?"Done moving":"Reorder"}</Button>}
        <Button kind="secondary" onClick={()=>show(!preview)}>{preview?"Back to menu":"Preview"}</Button>
      </div>}>
      {!preview&&reorder&&<p className="notice">Move a section with its pages, or move a page within its section. Use Edit to move a page to a different section.</p>}
      <div className={preview?"se-preview":"se-list"}>{renderList()}</div>
      {!!changes.length && <div className="se-save">
        <b>Unsaved changes · All branches</b>
        {(stale||error)&&<div role="alert" className="error">{stale?"The sidebar has changed. Discard this draft to see the latest version.":error}</div>}
        <div className="row-actions">
          <Button kind="secondary" disabled={busy} onClick={reset}>Discard</Button>
          <Button disabled={disabled} onClick={save}>{busy?"Saving…":"Save changes"}</Button>
        </div>
      </div>}
    </Panel>
    {editing&&<EditMenu item={editing} rows={rows} icons={config.menu_icons||[]} apply={replace} close={()=>edit(null)}/>}
  </div>;
}

function EditMenu({item,rows,icons,apply,close}){
  const [title,rename]=useState(item.title);
  const [parent,place]=useState(item.parent_setting);
  const [icon,choose]=useState(item.icon_override||"");
  const [labels,translate]=useState(item.labels||translations(item));
  const groups=rows.filter(r=>!r.route&&!r.parent_code);
  const defaultGroup=groups.find(r=>r.code===item.default_parent);
  const positions=[["REGISTRY_DEFAULT","Default · "+(defaultGroup?.title||"Main menu")],
    ...(defaultGroup?[["TOP_LEVEL","Main menu"]]:[]),...groups.filter(r=>r!==defaultGroup).map(r=>[r.code,r.title])];
  if(!positions.some(([code])=>code===parent))positions.push([parent,groups.find(g=>g.code===parent)?.title||"Main menu"]);
  function submit(e){
    e.preventDefault();
    if(!title.trim())return;
    apply({...item,title:title.trim(),labels,icon_override:icon,icon:icon||item.default_icon,
      parent_setting:parent,parent_code:parent==="REGISTRY_DEFAULT"?item.default_parent:parent==="TOP_LEVEL"?null:parent});
  }
  return <Modal title={"Edit "+item.title} subtitle="Apply your edits, then save the sidebar." close={close}>
    <form className="modal-form" onSubmit={submit}>
      <div className="modal-body platform-form">
        <label className="field">Menu name<input required value={title} onChange={e=>rename(e.target.value)}/></label>
        {item.route&&item.code!=="ADMIN"&&<fieldset className="se-options"><legend>Show under</legend>
          {positions.map(([code,label])=><button type="button" key={code} aria-pressed={parent===code} onClick={()=>place(code)}>{label}</button>)}
        </fieldset>}
        <fieldset className="se-options"><legend>Menu icon</legend>
          <button type="button" aria-pressed={!icon} onClick={()=>choose("")}><Icon name={item.default_icon} size={17}/>Default</button>
          {icons.map(({icon:code})=><button key={code} type="button" aria-pressed={icon===code} aria-label={code} title={code} onClick={()=>choose(code)}><Icon name={code} size={18}/></button>)}
        </fieldset>
        <details open={labels.length>0||undefined}><summary>Other languages ({labels.length})</summary>
          <MenuTranslations entries={labels} onChange={translate}/>
        </details>
      </div>
      <div className="modal-footer"><Button kind="secondary" onClick={close}>Cancel</Button><Button type="submit" disabled={!title.trim()}>Apply</Button></div>
    </form>
  </Modal>;
}

function MenuTranslations({ entries, onChange }) {
  const change = (index, key, value) =>
    onChange(entries.map((entry, i) => (i === index ? { ...entry, [key]: value } : entry)));
  return (
    <div className="wide form-grid">
      {entries.map((entry, index) => (
        <React.Fragment key={index}>
          <label className="field">
            <span>Language tag</span>
            <input required placeholder="Language code" value={entry.locale} onChange={(e) => change(index, "locale", e.target.value)} />
          </label>
          <label className="field">
            <span>Translated title</span>
            <input required value={entry.title} onChange={(e) => change(index, "title", e.target.value)} />
          </label>
          <div className="wide">
            <Button kind="secondary" onClick={() => onChange(entries.filter((_, i) => i !== index))}>
              Remove translation
            </Button>
          </div>
        </React.Fragment>
      ))}
      <div className="wide">
        <Button kind="secondary" onClick={() => onChange([...entries, { locale: "", title: "" }])}>
          Add translation
        </Button>
      </div>
    </div>
  );
}
