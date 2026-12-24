import { Appearance } from "../../shared/Appearance";
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../../shared/ui";
import { request } from "../../shared/api";
import { AccountSecurity } from "./AccountSecurity";
import "./account.css";

function Avatar({ name }) {
  const words = name.trim().split(/\s+/);
  const initials = words.length > 1 ? words[0][0] + words.at(-1)[0] : name.slice(0, 2);
  return <span className="account-avatar" aria-hidden="true">{initials.toUpperCase()}</span>;
}

function Profile({ session, workspace, role, settings }) {
  const [account, setAccount] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    request("account", session)
      .then(result => { if (active) setAccount(result); })
      .catch(e => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [session]);
  if (error) return <p className="error" role="alert">{error}</p>;
  if (!account) return <p role="status">Loading profile...</p>;
  return <div className="account-profile">
    <div className="profile-person">
      <Avatar name={account.name} />
      <div><h3>{account.name}</h3><p>{account.email}</p></div>
    </div>
    <dl>
      <div><dt>Account type</dt><dd>{role}</dd></div>
      <div><dt>Workspace</dt><dd>{workspace}</dd></div>
      <div><dt>Two-step verification</dt>
        <dd>{account.mfa_enabled ? "Enabled" : account.mfa_pending ? "Setup pending" : "Off"}</dd>
      </div>
    </dl>
    <button className="btn secondary" onClick={settings}><Icon name="settings" size={17} />Account settings</button>
  </div>;
}

export function AccountMenu({ session, workspace, logout }) {
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState("");
  const root = useRef(null);
  const trigger = useRef(null);
  const dialog = useRef(null);
  const role = session.platform ? "Platform administrator" : "Hotel team";
  useEffect(() => {
    if (!open) return;
    function outside(e) {
      if (!root.current?.contains(e.target)) setOpen(false);
    }
    function escape(e) {
      if (e.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  function show(title) {
    setOpen(false);
    setPanel(title);
    trigger.current?.focus();
    if (!dialog.current.open) dialog.current.showModal();
    dialog.current.querySelector("button").focus();
  }
  return <div className="account-menu" ref={root}>
    <button className="account-trigger" ref={trigger} type="button"
      aria-label={"Account menu for " + session.name} aria-expanded={open}
      aria-controls={open ? "account-options" : undefined} onClick={() => setOpen(!open)}>
      <Avatar name={session.name} />
      <span className="account-name"><b>{session.name}</b><small>{role}</small></span>
      <Icon name="arrow" size={15} />
    </button>
    {open && <div className="account-options" id="account-options" role="group" aria-label="My account">
      <div className="account-summary"><b>{session.name}</b><small>{role}</small></div>
      <button onClick={() => show("My profile")}><Icon name="users" size={18} />My profile</button>
      <button onClick={() => show("Account settings")}><Icon name="settings" size={18} />Account settings</button>
      <div className="account-appearance"><strong>Appearance</strong><Appearance /></div>
      <button className="account-logout" onClick={() => { setOpen(false); logout(); }}>
        <Icon name="logout" size={18} />Sign out
      </button>
    </div>}
    {createPortal(
      <dialog className={"account-dialog" + (panel === "Account settings" ? " security-dialog" : "")} ref={dialog} aria-labelledby="account-title"
        onClose={() => { setPanel(""); trigger.current?.focus(); }}
        onClick={e => { if (e.target === e.currentTarget) dialog.current.close(); }}>
        <div>
          <div className="account-heading">
            {panel === "Account settings" && <span className="security-symbol"><Icon name="shield" size={25} /></span>}
            <div>
              <h2 id="account-title">{panel}</h2>
              {panel === "Account settings" && <p>{session.name}</p>}
            </div>
            <button className="icon-btn" aria-label="Close" onClick={() => dialog.current.close()}><Icon name="close" /></button>
          </div>
          {panel === "My profile" && <Profile {...{session, workspace, role}} settings={() => show("Account settings")} />}
          {panel === "Account settings" && <AccountSecurity session={session} close={() => dialog.current.close()} />}
        </div>
      </dialog>, document.body)}
  </div>;
}
