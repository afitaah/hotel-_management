import React,{useRef,useState} from "react";
import {Button,Modal} from "../../shared/ui";
import {codeGenerator,parseRows,reviewRows,typeHeaders,roomHeaders} from "./inventory";
import {downloadTemplate} from "./workbook";
import {readSheet} from "./readSheet";
import "./inventory.css";

export function InventoryDialog({creatingTypes,hotel,currency,types,rooms,mutate,close}) {
  const [excel,setExcel]=useState(false);
  const [text,setText]=useState("");
  const [draft,setDraft]=useState([]);
  const grid=useRef(null);
  const [name,setName]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [reading,setReading]=useState(false);
  const file=useRef(null);
  const active=types.filter(t=>t.active!==false);
  const headers=creatingTypes?typeHeaders:roomHeaders;
  const noun=creatingTypes?"room type":"room";
  const rows=reviewRows(draft,creatingTypes,types,rooms);
  const invalid=rows.filter(r=>r.error).length;
  const missingCodes=!creatingTypes && active.some(t=>!t.type_code);
  const code=codeGenerator(types)(name);
  const disabled=busy||reading;
  const button=excel?"Import "+rows.length+" "+noun+(rows.length===1?"":"s"):
    creatingTypes?"Create room type":"Create rooms";

  function load(text){
    try{setDraft(parseRows(text,creatingTypes));setText("");setError("");}
    catch(err){setError(err.message);}
  }

  function edit(line,index,value){
    setError("");
    setDraft(prev=>prev.map(row=>row.line===line?
      {...row,cells:row.cells.map((cell,i)=>i===index?value:cell)}:row));
  }

  function focusIssue(){
    grid.current?.querySelector('[aria-invalid="true"]')?.focus();
  }

  async function upload(e){
    const picked=e.target.files[0];
    if(!picked)return;
    e.target.value="";
    setText("");setError("");setReading(true);
    try{load(await readSheet(picked,creatingTypes));}
    catch(err){setError(err instanceof RangeError || err instanceof TypeError || !err.message ?
      "Cannot read this workbook. Use the Excel template or paste your rows." :err.message);}
    finally{setReading(false);}
  }

  async function submit(e){
    e.preventDefault();
    if(disabled || (excel && (!rows.length || invalid || missingCodes)))return;
    const payload=excel?{rows:rows.map(r=>r.value)}:Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);setError("");
    try{await mutate(creatingTypes?"room-types":"rooms",payload);close();}
    catch(err){setError(err.message);setBusy(false);}
  }

  return <Modal title={creatingTypes?"New room type":"Add multiple rooms"} subtitle={hotel+" / "+currency}
    size={excel?"lg":"md"} close={()=>!busy&&close()}>
    <form className="modal-form inventory-form" onSubmit={submit}>
      <div className="modal-body">
        <div className="inventory-switch">
          {[false,true].map(mode=><button type="button" key={String(mode)} disabled={disabled}
            aria-pressed={mode===excel} onClick={()=>{setExcel(mode);setError("");}}>
            {mode?"Import from Excel":creatingTypes?"One room type":"Enter room numbers"}
          </button>)}
        </div>
        <fieldset disabled={disabled||excel} hidden={excel}>
          {creatingTypes?<div className="form-grid">
            <label className="field">Type name<input name="name" required value={name} placeholder="Twin Room" onChange={e=>setName(e.target.value)}/></label>
            <label className="field">Automatic code<input className="inventory-code" readOnly value={code} placeholder="Assigned on save"/></label>
            <label className="field">Default nightly price ({currency})<input name="rate" type="number" min="0.01" max="999999999999.99" step="0.01" required/></label>
            <label className="field">Guest capacity<input name="capacity" type="number" min="1" max="2147483647" step="1" defaultValue="2" required/></label>
          </div>:<div className="form-grid">
            <label className="field">Room numbers<input name="numbers" required placeholder="101, 102, 103"/></label>
            <label className="field">Room type<select name="type_id" required defaultValue=""><option value="">Select room type</option>
              {active.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
            <label className="field">Floor (optional)<input name="floor"/></label>
          </div>}
          <p>{creatingTypes?"HotelHub assigns a permanent code on save. The default price applies unless you schedule a special price.":"Separate up to 100 numbers with commas. All rooms use the same type and floor."}</p>
        </fieldset>
        {excel && (missingCodes?<div className="notice">Some types have no code. Ask the administrator to run the room code update before importing rooms.</div>:<>
          {!rows.length ? <>
            <div className="row-actions">
              <Button kind="secondary" disabled={disabled} onClick={()=>downloadTemplate(creatingTypes,hotel,types)}>Download Excel template</Button>
              <Button kind="secondary" disabled={disabled} onClick={()=>file.current.click()}>{reading?"Reading...":"Choose .xlsx file"}</Button>
              <input ref={file} type="file" hidden accept=".xlsx" onChange={upload}/>
            </div>
            <p>Use the first sheet with headers. Up to 100 rows and 1 MB. {creatingTypes?"Codes are assigned on save.":"Use the Codes sheet to find room types. Keep room numbers as text to preserve leading zeros."}</p>
            <label className="field">Paste rows from Excel
              <textarea rows="4" disabled={disabled} value={text}
                placeholder={headers.join("   /   ")} onChange={e=>{setText(e.target.value);setError("");}}
                onPaste={e=>{
                  const pasted=e.clipboardData.getData("text");
                  if(!text && pasted.includes("\t")){e.preventDefault();setText(pasted);load(pasted);}
                }}/>
            </label>
            {text && <Button kind="secondary" disabled={disabled} onClick={()=>load(text)}>Review pasted rows</Button>}
          </> : <>
            <div className="inventory-summary">
              <strong aria-live="polite">{rows.length-invalid} of {rows.length} ready</strong>
              {invalid>0 && <button type="button" className="inventory-jump" onClick={focusIssue}>
                {invalid} {invalid===1?"row needs":"rows need"} attention &#8595;
              </button>}
              <button type="button" className="text-btn" disabled={busy} onClick={()=>{setDraft([]);setError("");}}>Start over</button>
            </div>
            <div className="inventory-review" ref={grid}>
              <table aria-label="Edit imported rows">
                <thead><tr>{["Row",...headers,creatingTypes?"Auto code":"Room type","Status",""].map(h=><th key={h}>{h}</th>)}</tr></thead>
                {rows.map(r=><tbody key={r.line} className={r.error?"needs-fix":""}>
                  <tr>
                    <td>{r.line}</td>
                    {r.cells.map((v,i)=>{
                      const props={"aria-label":headers[i]+" row "+r.line,"aria-invalid":!!r.errors[i],
                        "aria-describedby":r.errors[i]?"issue-"+r.line+"-"+i:undefined,
                        disabled:busy,onChange:e=>edit(r.line,i,e.target.value)};
                      return <td key={i} data-field={headers[i]}>
                        {!creatingTypes && i===1 ?
                          <select {...props} value={r.value.type_code}>
                            {r.errors[i] && <option value={r.value.type_code}>{v||"Choose"}</option>}
                            {active.map(t=><option key={t.id} value={t.type_code}>{t.type_code}</option>)}
                          </select> :
                          <input {...props} value={v} autoComplete="off" inputMode={creatingTypes&&i>0?"decimal":"text"}/>}
                      </td>;
                    })}
                    <td data-field={creatingTypes?"Auto code":"Room type"}>{r.detail||"?"}</td>
                    <td><span className="inventory-state">{r.error?"Fix row":"Ready"}</span></td>
                    <td><button type="button" className="text-btn" disabled={busy} aria-label={"Remove row "+r.line}
                      onClick={()=>{setDraft(draft.filter(row=>row.line!==r.line));setError("");}}>Remove</button></td>
                  </tr>
                  {r.error && <tr className="inventory-issues"><td colSpan={7}>
                    {r.errors.map((msg,i)=>msg&&<div key={i} id={"issue-"+r.line+"-"+i}>{msg}</div>)}
                  </td></tr>}
                </tbody>)}
              </table>
            </div>
          </>}
        </>)}
      </div>
      {error && <div role="alert" className="error">{error}</div>}
      <div className="modal-footer form-footer">
        <Button kind="secondary" disabled={busy} onClick={close}>Cancel</Button>
        {excel && invalid>0 ?
          <Button onClick={focusIssue}>Go to first issue</Button> :
          <Button type="submit" disabled={disabled||(excel?!rows.length||missingCodes:creatingTypes&&!code)}>{busy?"Saving...":button}</Button>}
      </div>
    </form>
  </Modal>;
}
