import React, { useState } from "react";
import { Brand, Button } from "../../shared/ui";
import { request } from "../../shared/api";

export function Login({ onLogin }) {
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="login">
      <div className="login-story">
        <Brand />
        <div>
          <span className="eyebrow light">A BETTER WAY TO HOST</span>
          <h1>
            Exceptional stays.
            <br />
            Effortless operations.
          </h1>
          <p>
            One connected workspace for your rooms, people, guests and revenue.
          </p>
        </div>
        <div className="login-art">
          <div />
          <div />
          <div />
          <div />
        </div>
        <small>HAVEN / HOTEL OPERATIONS SYSTEM</small>
      </div>
      <main className="login-main">
        <div className="login-form">
          <span className="eyebrow">WELCOME BACK</span>
          <h1>Sign in to Haven</h1>
          <p>Access your hotel's operating workspace.</p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setErr("");
              try {
                onLogin(
                  await request("login", null, null, { email, password: pass }),
                );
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
          </form>
        </div>
      </main>
    </div>
  );
}
