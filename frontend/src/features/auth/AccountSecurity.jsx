import React, { useEffect, useId, useState } from "react";
import { Button, Icon } from "../../shared/ui";
import { request } from "../../shared/api";

function PasswordField({ name, label, hint, autoComplete = "new-password" }) {
  const id = useId();
  const [visible, reveal] = useState(false);
  return (
    <div className="security-field">
      <div>
        <label htmlFor={id}>{label}</label>
        {hint && <small id={id + "-hint"}>{hint}</small>}
      </div>
      <div className="password-entry">
        <input id={id} name={name} type={visible ? "text" : "password"} required
          autoComplete={autoComplete} minLength={hint ? 12 : undefined}
          aria-describedby={hint ? id + "-hint" : undefined} />
        <button type="button" aria-label={(visible ? "Hide " : "Show ") + label.toLowerCase()}
          onClick={() => reveal(!visible)}>
          <Icon name={visible ? "eyeOff" : "eye"} size={18} />
        </button>
      </div>
    </div>
  );
}

export function AccountSecurity({ session, close }) {
  const [account, setAccount] = useState(null);
  const [mfa, setMfa] = useState(false);
  const [secret, setSecret] = useState("");
  const [message, notify] = useState(null);
  const [busy, setBusy] = useState(false);
  const enabled = account?.mfa_enabled;
  const pending = account?.mfa_pending;
  useEffect(() => {
    let current = true;
    request("account", session)
      .then(result => { if (current) setAccount(result); })
      .catch(error => { if (current) notify({ error: error.message }); });
    return () => { current = false; };
  }, [session]);

  function select(next) {
    if (next === mfa) return;
    setMfa(next);
    notify(null);
  }

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const cancel = event.nativeEvent.submitter?.name === "cancelSetup";
    setBusy(true);
    notify(null);
    try {
      if (!mfa) {
        const password = fields.get("password");
        if (password !== fields.get("confirm")) throw Error("New passwords do not match.");
        if (password.trim() === fields.get("current_password").trim()) throw Error("Choose a different password.");
        if (new TextEncoder().encode(password.trim()).length > 72) throw Error("Use a password of at most 72 bytes.");
        await request("account/password", session, null, {
          current_password: fields.get("current_password"), password,
        });
        notify({ success: "Password updated." });
      } else {
        const body = cancel ? { enable: false, cancel_pending: true }
          : enabled ? { enable: false, password: fields.get("password") }
          : pending ? { enable: true, code: fields.get("code") }
          : { enable: true };
        const result = await request("account/mfa", session, null, body);
        setSecret(result.secret || "");
        setAccount({ ...account, mfa_enabled: !!pending && !cancel, mfa_pending: !!result.secret });
        if (!result.secret) notify({ success: cancel ? "Setup cancelled."
          : enabled ? "Two-step verification turned off." : "Two-step verification enabled." });
      }
      form.reset();
    } catch (error) {
      notify({ error: error.message });
    } finally {
      setBusy(false);
    }
  }

  return <div className="security-pane">
    <div className="security-switch" role="group" aria-label="Security options">
      <button type="button" disabled={busy} aria-pressed={!mfa} onClick={() => select(false)}>
        <Icon name="lock" size={17} />Password
      </button>
      <button type="button" disabled={busy} aria-pressed={mfa} onClick={() => select(true)}>
        <Icon name="shield" size={18} />Two-step verification
      </button>
    </div>
    {!account && !message && <p className="security-note" role="status">Loading account...</p>}
    {message && <p className={"security-note" + (message.error ? " failed" : "")}
      role={message.error ? "alert" : "status"}>{message.error || message.success}</p>}
    {account && <form key={mfa ? "authenticator" : "password"} onSubmit={save}>
      <div className="security-fields">
        {!mfa ? <>
          <PasswordField name="current_password" label="Current password" autoComplete="current-password" />
          <PasswordField name="password" label="New password" hint="At least 12 characters" />
          <PasswordField name="confirm" label="Confirm new password" />
        </> : <>
          <div className="authenticator-title">
            <h3>Authenticator app</h3>
            <span className={enabled ? "enabled" : ""}>{enabled ? "On" : pending ? "Pending" : "Off"}</span>
          </div>
          {enabled ? <>
            <p>Enter your password to turn off the extra sign-in check.</p>
            <PasswordField name="password" label="Confirm password" autoComplete="current-password" />
          </> : pending ? <>
            {secret ? <><p>Add this setup key to your authenticator app, then enter the code it generates.</p>
              <code>{secret}</code></> :
              <p>Enter a code from your authenticator app. If you lost the setup key, cancel setup and start again.</p>}
            <label className="field">Authenticator code
              <input name="code" inputMode="numeric" autoComplete="one-time-code" required
                minLength={6} maxLength={6} pattern="[0-9]{6}" placeholder="6-digit code" />
            </label>
          </> : <p>Protect your account with a six-digit code from your authenticator app each time you sign in.</p>}
        </>}
      </div>
      <div className="security-actions">
        {mfa && pending ? <button type="submit" name="cancelSetup" formNoValidate disabled={busy}
          className="btn secondary">Cancel setup</button> :
          close && <Button kind="secondary" disabled={busy} onClick={close}>Cancel</Button>}
        <Button type="submit" disabled={busy}>
          {busy ? "Saving..." : !mfa ? "Update password" : enabled ? "Turn off verification"
            : pending ? "Verify code" : "Set up authenticator"}
        </Button>
      </div>
    </form>}
  </div>;
}
