import React, { useEffect, useState, useCallback } from "react";
import { request } from "../shared/api";
import { Brand, Button, Form, Icon, Modal } from "../shared/ui";
import { Login } from "../features/auth/Login";
import { Platform } from "../features/platform/Platform";
import { Workspace } from "./Workspace";

const initial = () => {
  try {
    return JSON.parse(sessionStorage.getItem("haven-session") || "null");
  } catch {
    return null;
  }
};
export function App() {
  const [session, setSession] = useState(initial);
  const [work, setWork] = useState(null);
  const [scope, setScope] = useState(null);
  const [context, setContext] = useState(null);
  const [page, setPage] = useState("/dashboard");
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [version, setVersion] = useState(0);
  const [mobile, setMobile] = useState(false);
  const [modal, setModal] = useState(null);
  const [platformView, setPlatformView] = useState(false);
  const login = (s) => {
    sessionStorage.setItem("haven-session", JSON.stringify(s));
    setSession(s);
  };
  const logout = async () => {
    try {
      await request("logout", session, null, {});
    } catch {}
    sessionStorage.removeItem("haven-session");
    setSession(null);
    setWork(null);
    setScope(null);
    setContext(null);
    setModal(null);
    setError("");
    setPage("/dashboard");
  };
  const loadWork = useCallback(async () => {
    if (!session) return;
    const w = await request("workspaces", session);
    setWork(w);
    setScope((old) => {
      if (
        old &&
        w.tenants.some(
          (t) =>
            t.id === old.tenant && t.hotels.some((h) => h.id === old.hotel),
        )
      )
        return old;
      const t = w.tenants.find((t) => t.hotels.length);
      return t ? { tenant: t.id, hotel: t.hotels[0].id } : null;
    });
    return w;
  }, [session]);
  useEffect(() => {
    if (!session) return;
    setPlatformView(session.platform);
    loadWork().catch((e) => setError(e.message));
  }, [session, loadWork]);
  const api = useCallback(
    (op, b) => request("hms/" + op, session, scope, b),
    [session, scope],
  );
  const platformApi = useCallback(
    (op, b) => request("platform/" + op, session, null, b),
    [session],
  );
  const refresh = () => setVersion((v) => v + 1);
  useEffect(() => {
    if (!scope || !session) return;
    let alive = true;
    api("context")
      .then((c) => {
        if (!alive) return;
        setContext(c);
        setPage((p) =>
          c.menus.some((m) => m.route === p)
            ? p
            : c.menus.find((m) => m.route)?.route || "",
        );
      })
      .catch((e) => {
        if (alive) {
          setContext(null);
          setError(e.message);
        }
      });
    return () => {
      alive = false;
    };
  }, [scope, session, api, version]);
  useEffect(() => {
    if (toast) {
      const id = setTimeout(() => setToast(""), 3500);
      return () => clearTimeout(id);
    }
  }, [toast]);
  const mutate = async (op, b, platform = false) => {
    if (op === "assignment" && b.hotel_id === "ALL") b = { ...b, hotel_id: "" };
    await (platform ? platformApi : api)(op, b);
    setModal(null);
    setToast("Changes saved successfully.");
    refresh();
    if (["hotel", "tenants"].includes(op)) await loadWork();
  };
  const action = async (op, b, platform = false) => {
    setError("");
    try {
      await mutate(op, b, platform);
    } catch (e) {
      setError(e.message);
    }
  };
  const open = (
    title,
    subtitle,
    fields,
    initial,
    op,
    submit,
    platform = false,
    children,
  ) =>
    setModal({
      kind: "form",
      title,
      subtitle,
      fields,
      initial,
      op,
      submit,
      platform,
      children,
    });
  const ask = (title, subtitle) =>
    new Promise((resolve) => {
      setModal({
        kind: "confirm",
        title,
        subtitle,
        resolve,
      });
    });
  const closeModal = (accepted = false) => {
    setModal((current) => {
      if (current?.kind === "confirm") current.resolve(!!accepted);
      return null;
    });
  };
  if (!session) return <Login onLogin={login} />;
  const tenant = work?.tenants.find((t) => t.id === scope?.tenant);
  const nav = context?.menus || [];
  const permitted = (p) => !!context?.permissions[p];
  const go = (p) => {
    setPage(p);
    setMobile(false);
  };
  const choose = (t, h) => {
    if (scope?.tenant === t && scope?.hotel === h) return;
    setModal(null);
    setError("");
    setContext(null);
    setScope({ tenant: t, hotel: h });
    setPage("/dashboard");
  };
  return (
    <div className="app">
      <aside className={"sidebar " + (mobile ? "shown" : "")}>
        <Brand />
        <div className="workspace-label">
          {platformView ? "PLATFORM CONSOLE" : "HOTEL WORKSPACE"}
        </div>
        {platformView ? (
          <div className="workspace-card">
            <span className="workspace-icon">
              <Icon name="shield" />
            </span>
            <div>
              <b>Platform control</b>
              <small>All tenant companies</small>
            </div>
          </div>
        ) : (
          <div className="workspace-card">
            <span className="workspace-icon">
              <Icon name="hotel" />
            </span>
            <div>
              <b>{context?.info?.hotel || "Select a hotel"}</b>
              <small>{tenant?.name || "No workspace"}</small>
            </div>
          </div>
        )}
        <div className="nav-label">WORKSPACE</div>
        <nav>
          {platformView ? (
            <button className="nav-item selected">
              <Icon name="hotel" /> Tenant management
            </button>
          ) : (
            nav
              .filter((m) => !m.parent_code)
              .map((m) =>
                m.route ? (
                  <button
                    key={m.code}
                    onClick={() => go(m.route)}
                    className={
                      "nav-item " + (page === m.route ? "selected" : "")
                    }
                  >
                    <Icon name={m.icon} />
                    {m.title}
                  </button>
                ) : (
                  <div key={m.code} className="nav-group">
                    <div className="nav-parent">
                      <Icon name={m.icon} />
                      {m.title}
                    </div>
                    {nav
                      .filter((n) => n.parent_code === m.code && n.route)
                      .map((n) => (
                        <button
                          key={n.code}
                          className={
                            "nav-child " + (page === n.route ? "selected" : "")
                          }
                          onClick={() => go(n.route)}
                        >
                          {n.title}
                        </button>
                      ))}
                  </div>
                ),
              )
          )}
        </nav>
        <div className="side-bottom">
          {session.platform &&
            work?.tenants.some((t) => t.hotels.length > 0) && (
              <button
                className="nav-item"
                onClick={() => setPlatformView((v) => !v)}
              >
                <Icon name="refresh" />
                {platformView ? "Hotel workspace" : "Platform console"}
              </button>
            )}
          <div className="user">
            <span className="avatar">
              {session.name.slice(0, 2).toUpperCase()}
            </span>
            <div>
              <b>{session.name}</b>
              <small>
                {platformView ? "Platform administrator" : "Hotel team"}
              </small>
            </div>
            <button className="icon-btn" aria-label="Sign out" onClick={logout}>
              <Icon name="logout" size={18} />
            </button>
          </div>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <div className="top-left">
            <button
              className="icon-btn mobile-toggle"
              onClick={() => setMobile((v) => !v)}
              aria-label="Toggle menu"
            >
              <Icon name="menu" />
            </button>
            <span>
              {platformView ? "Platform" : "Operations"}{" "}
              <Icon name="arrow" size={14} />{" "}
              <b>
                {platformView
                  ? "Tenants"
                  : nav.find((n) => n.route === page)?.title || "Workspace"}
              </b>
            </span>
          </div>
          <div className="top-actions">
            {!platformView &&
              work?.tenants.filter((t) => t.hotels.length).length > 1 && (
                <select
                  aria-label="Tenant"
                  value={scope?.tenant || ""}
                  onChange={(e) => {
                    const t = work.tenants.find((t) => t.id === e.target.value);
                    choose(t.id, t.hotels[0].id);
                  }}
                >
                  {work.tenants
                    .filter((t) => t.hotels.length)
                    .map((t) => (
                      <option value={t.id} key={t.id}>
                        {t.name}
                      </option>
                    ))}
                </select>
              )}
            {!platformView && tenant && (
              <select
                aria-label="Hotel"
                value={scope.hotel}
                onChange={(e) => choose(scope.tenant, e.target.value)}
              >
                {tenant.hotels.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </select>
            )}
            <button
              className="icon-btn"
              onClick={() => {
                setError("");
                refresh();
              }}
              aria-label="Refresh"
            >
              <Icon name="refresh" />
            </button>
            <span className="online">
              <i /> Live workspace
            </span>
          </div>
        </header>
        <div className="content">
          {error && (
            <div className="error dismiss">
              <span>{error}</span>
              <button onClick={() => setError("")} aria-label="Dismiss">
                <Icon name="close" size={16} />
              </button>
            </div>
          )}
          {platformView ? (
            <Platform
              api={platformApi}
              version={version}
              open={open}
              action={action}
              ask={ask}
            />
          ) : !context ? (
            <div className="empty large">
              <Icon name="hotel" size={36} />
              <h2>
                {work && !scope
                  ? "No hotel access assigned"
                  : "Loading workspace…"}
              </h2>
              <p>
                {work && !scope
                  ? "Ask the tenant administrator to assign a role and hotel."
                  : "Retrieving authorized configuration."}
              </p>
              <Button kind="secondary" onClick={logout}>
                Sign out
              </Button>
            </div>
          ) : (
            <Workspace
              key={scope.tenant + scope.hotel + page}
              {...{
                api,
                version,
                open,
                action,
                ask,
                page,
                context,
                permitted,
                go,
              }}
            />
          )}
        </div>
      </main>
      {toast && (
        <div className="toast">
          <Icon name="check" />
          {toast}
        </div>
      )}
      {modal && (
        <Modal
          title={modal.title}
          subtitle={modal.subtitle}
          close={() => closeModal(false)}
        >
          {modal.kind === "confirm" ? (
            <div className="confirm-actions">
              <Button kind="secondary" onClick={() => closeModal(false)}>
                Go back
              </Button>
              <Button onClick={() => closeModal(true)}>Confirm</Button>
            </div>
          ) : (
            <Form
              key={modal.title}
              fields={modal.fields}
              initial={modal.initial}
              submit={modal.submit}
              onSubmit={(b) => mutate(modal.op, b, modal.platform)}
              children={modal.children}
            />
          )}
        </Modal>
      )}
    </div>
  );
}
