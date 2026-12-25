import React, {useState} from "react";
import {Button, Modal} from "../../shared/ui";

export function AddBranch({business, close, save}) {
  const [name,setName]=useState("");
  const [code,setCode]=useState("");
  const [tax,setTax]=useState("0");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const duplicate=business.hotels.some(h=>h.code.toUpperCase()===code.trim());
  async function submit(e) {
    e.preventDefault();
    if (busy || duplicate || !name.trim()) return;
    setBusy(true);
    setError("");
    try {
      await save({name:name.trim(),code:code.trim(),tax_rate:tax});
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return <Modal title="Add branch" subtitle={business.name+" · "+business.code} close={()=>!busy && close()}>
    <form className="modal-form" onSubmit={submit}>
      <div className="modal-body platform-form">
        <div className="notice">
          <b>{business.owners ? "Company owner · "+business.owners : business.name}</b>
          <div>{business.currency} · {business.timezone}</div>
          Company-wide access applies here. Staff assigned only to other branches keep their current access.
        </div>
        <label className="field">Branch name
          <input required value={name} placeholder="Royal Hotel Dire Dawa" onChange={e=>setName(e.target.value)}/>
        </label>
        <label className="field">Branch code
          <input required value={code} placeholder="DIR" pattern="[A-Za-z0-9_\-]+" title="Use letters, numbers, hyphens or underscores."
            aria-invalid={duplicate} onChange={e=>setCode(e.target.value.toUpperCase())}/>
        </label>
        {duplicate ? <div role="alert" className="error">This company already uses that code.</div> :
          <small>Choose a unique code for this location. You cannot change it later.</small>}
        <label className="field">Guest tax rate (%)
          <input required type="number" min="0" max="100" step="0.01" value={tax} onChange={e=>setTax(e.target.value)}/>
        </label>
        <small>Use 0 if no tax applies. Adding a branch leaves existing agreements unchanged and creates no fees.</small>
        {error && <div role="alert" className="error">{error}</div>}
      </div>
      <div className="modal-footer">
        <Button kind="secondary" onClick={close} disabled={busy}>Cancel</Button>
        <Button type="submit" disabled={busy || duplicate || !name.trim() || !code.trim()}>{busy?"Adding…":"Add branch"}</Button>
      </div>
    </form>
  </Modal>;
}
