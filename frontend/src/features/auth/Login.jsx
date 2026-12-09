import React, { useState } from "react";
import { Brand, Button, Icon, branding } from "../../shared/ui";
import { request } from "../../shared/api";

export function Login({ onLogin }) {
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState("login");
  const [mfaToken, setMfaToken] = useState("");
  const [otp, setOtp] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [resetRequested, setResetRequested] = useState(false);
  const [resetDelivery, setResetDelivery] = useState("");
  const [info, setInfo] = useState("");

  const finishLogin = (session) => onLogin(session);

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
            {mode === "mfa"
              ? "MFA check"
              : mode === "reset"
                ? "Reset password"
                : `Sign in to ${branding.name}`}
          </h1>
          <p>
            {mode === "mfa"
              ? "Enter the 6-digit code from your authenticator app."
              : mode === "reset"
                ? "Request a reset message, then enter the delivered code and a new password."
                : "Access your hotel's operating workspace."}
          </p>
          {mode === "login" && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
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
              <label className="field">
                Password
                <input
                  type="password"
                  value={pass}
                  onChange={(e) => setPass(e.target.value)}
                  required
                  autoComplete="current-password"
                  placeholder="Enter password"
                />
              </label>
              {err && <div className="error">{err}</div>}
              <Button type="submit" disabled={busy}>
                {busy ? "Signing in…" : "Sign in"}
              </Button>
              <button
                type="button"
                className="text-btn"
                onClick={() => {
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
                    setResetDelivery(result.delivery || "");
                    if (result.dev_reset_token) {
                      setResetToken(result.dev_reset_token);
                      setInfo(
                        "Development reset code issued. Enter a new password below.",
                      );
                    } else if (result.delivery === "outbox") {
                      setInfo(
                        (result.message ||
                          "Reset queued to the local mail outbox.") +
                          " Use “Open local inbox” to read the delivered code.",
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
                    setResetDelivery("");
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
                      minLength={12}
                      placeholder="At least 12 characters"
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
              {resetRequested && resetDelivery === "outbox" && (
                <button
                  type="button"
                  className="text-btn"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    setErr("");
                    try {
                      const mail = await request(
                        "password-reset/inbox",
                        null,
                        null,
                        { email },
                      );
                      const match = String(mail.body || "").match(
                        /([a-f0-9]{32,})/i,
                      );
                      if (match) {
                        setResetToken(match[1]);
                        setInfo("Reset code loaded from the local mail outbox.");
                      } else {
                        setInfo(mail.message || "No reset mail for that address.");
                      }
                    } catch (e) {
                      setErr(e.message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Open local inbox
                </button>
              )}
              <button
                type="button"
                className="text-btn"
                onClick={() => {
                  setMode("login");
                  setResetToken("");
                  setResetRequested(false);
                  setResetDelivery("");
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
