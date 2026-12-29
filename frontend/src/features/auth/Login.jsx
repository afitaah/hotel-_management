import React, { useState } from "react";
import { Brand, Button, Icon, branding } from "../../shared/ui";
import { request } from "../../shared/api";

export function Login({ onLogin, notice = "" }) {
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [err, setErr] = useState(notice);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState("login");
  const [mfaToken, setMfaToken] = useState("");
  const [otp, setOtp] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [resetRequested, setResetRequested] = useState(false);
  const [info, setInfo] = useState("");

  const [pending, setPending] = useState(null);
  const finishLogin = (session) => {
    if (!session.must_change_password) return onLogin(session);
    setPending(session);
    setMode("change");
  };

  return (
    <div className="login">
      <div className="login-story">
        <Brand size="md" />
        <div>
          <span className="eyebrow light">{branding.description.toUpperCase()}</span>
          <h1>
            Exceptional stays.
            <br />
            Effortless operations.
          </h1>
          <p>{branding.slogan}</p>
        </div>
        <div className="login-art">
          <div />
          <div />
          <div />
          <div />
        </div>
        <small>
          {branding.name.toUpperCase()} / {branding.description.toUpperCase()}
        </small>
      </div>
      <main className="login-main">
        <div className="login-form">
          <span className="eyebrow">WELCOME BACK</span>
          <h1>
            {mode === "change" ? "Choose a new password" : mode === "mfa"
              ? "MFA check"
              : mode === "reset"
                ? "Reset password"
                : `Sign in to ${branding.name}`}
          </h1>
          <p>
            {mode === "change" ? "Replace the temporary password before continuing." : mode === "mfa"
              ? "Enter the 6-digit code from your authenticator app."
              : mode === "reset"
                ? "Request a reset message, then enter the delivered code and a new password."
                : "Access your hotel's operating workspace."}
          </p>
          {mode === "change" && (
            <form onSubmit={async e=>{
              e.preventDefault();
              const values=new FormData(e.currentTarget);
              const password=values.get("new").trim();
              if(password!==values.get("confirm").trim())return setErr("Passwords do not match.");
              if(password===pass.trim())return setErr("Choose a different password.");
              setBusy(true);
              try{
                await request("account/password",pending,null,{current_password:pass,password});
                setPass("");
                onLogin({...pending,must_change_password:false});
              }catch(error){setErr(error.message);}
              finally{setBusy(false);}
            }}>
              <label className="field">New password
                <input type="password" name="new" required minLength={8} autoComplete="new-password"/>
              </label>
              <label className="field">Confirm password
                <input type="password" name="confirm" required minLength={8} autoComplete="new-password"/>
              </label>
              {err && <div className="error" role="alert">{err}</div>}
              <Button type="submit" disabled={busy}>Save password and continue</Button>
              <button type="button" className="text-btn" disabled={busy} onClick={()=>{
                request("logout",pending,null,{}).catch(()=>{});
                setPending(null);setPass("");setErr("");setMode("login");
              }}>Back to sign in</button>
            </form>
          )}
          {mode === "login" && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setShowPassword(false);
                setBusy(true);
                setErr("");
                setInfo("");
                try {
                  const result = await request("login", null, null, {
                    email,
                    password: pass,
                  });
                  if (result.mfa_required) {
                    setMfaToken(result.mfa_token);
                    setMode("mfa");
                    return;
                  }
                  finishLogin(result);
                } catch (e) {
                  setErr(e.message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label className="field">
                Email address
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="username"
                  placeholder="you@hotel.com"
                />
              </label>
              <div className="field">
                <label htmlFor="login-password">Password</label>
                <div className="password-entry">
                  <input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    value={pass}
                    onChange={(e) => setPass(e.target.value)}
                    required
                    autoComplete="current-password"
                    placeholder="Enter password"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowPassword(visible => !visible)}
                  >
                    <Icon name={showPassword ? "eyeOff" : "eye"} size={18} />
                  </button>
                </div>
              </div>
              {err && <div className="error">{err}</div>}
              <Button type="submit" disabled={busy}>
                {busy ? "Signing in…" : "Sign in"}
              </Button>
              <button
                type="button"
                className="text-btn"
                onClick={() => {
                  setShowPassword(false);
                  setMode("reset");
                  setErr("");
                  setInfo("");
                }}
              >
                Forgot password?
              </button>
            </form>
          )}
          {mode === "mfa" && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                setErr("");
                try {
                  finishLogin(
                    await request("login/mfa", null, null, {
                      mfa_token: mfaToken,
                      code: otp,
                    }),
                  );
                } catch (e) {
                  setErr(e.message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label className="field">
                Authenticator code
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  required
                  minLength={6}
                  maxLength={6}
                  placeholder="6-digit code"
                />
              </label>
              {err && <div className="error">{err}</div>}
              <Button type="submit" disabled={busy}>
                {busy ? "Verifying…" : "Continue"}
              </Button>
              <button
                type="button"
                className="text-btn"
                onClick={() => {
                  setMode("login");
                  setOtp("");
                  setMfaToken("");
                }}
              >
                Back to sign in
              </button>
            </form>
          )}
          {mode === "reset" && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                setErr("");
                setInfo("");
                try {
                  if (!resetRequested) {
                    const result = await request(
                      "password-reset/request",
                      null,
                      null,
                      { email },
                    );
                    setResetRequested(true);
                    if (result.delivery === "outbox") {
                      setInfo(
                        result.message ||
                          "Reset queued to the local mail outbox. Ask an authorized local developer to retrieve the code with scripts/read-mail-outbox.ps1.",
                      );
                    } else {
                      setInfo(
                        result.message ||
                          "If that account exists, a reset message was sent. Enter the code and a new password.",
                      );
                    }
                  } else {
                    await request("password-reset/confirm", null, null, {
                      token: resetToken,
                      password: pass,
                    });
                    setInfo("Password updated. You can sign in now.");
                    setMode("login");
                    setResetToken("");
                    setResetRequested(false);
                    setPass("");
                  }
                } catch (e) {
                  setErr(e.message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label className="field">
                Email address
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="username"
                />
              </label>
              {resetRequested ? (
                <>
                  <label className="field">
                    Reset code
                    <input
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value)}
                      required
                      autoComplete="one-time-code"
                    />
                  </label>
                  <label className="field">
                    New password
                    <input
                      type="password"
                      value={pass}
                      onChange={(e) => setPass(e.target.value)}
                      required
                      minLength={8}
                      placeholder="At least 8 characters"
                    />
                  </label>
                </>
              ) : null}
              {info && <div className="notice">{info}</div>}
              {err && <div className="error">{err}</div>}
              <Button type="submit" disabled={busy}>
                {busy
                  ? "Working…"
                  : resetRequested
                    ? "Set new password"
                    : "Request reset code"}
              </Button>
              <button
                type="button"
                className="text-btn"
                onClick={() => {
                  setMode("login");
                  setResetToken("");
                  setResetRequested(false);
                  setInfo("");
                  setErr("");
                }}
              >
                Back to sign in
              </button>
            </form>
          )}
          {import.meta.env.VITE_ENABLE_DEMO_LOGIN === "true" &&
          mode === "login" ? (
            <div className="demo">
              <b>Local demo accounts</b>
              <p>Choose an account to fill the email. Enter the local demo password yourself.</p>
              {[
                ["owner@demo.local", "Hotel owner"],
                ["desk@demo.local", "Receptionist"],
                ["platform@demo.local", "Platform admin"],
              ].map(([demoEmail, label]) => (
                <button
                  key={demoEmail}
                  type="button"
                  onClick={() => {
                    setEmail(demoEmail);
                    setPass("");
                    setErr("");
                  }}
                >
                  {label}
                  <Icon name="arrow" size={14} />
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}
