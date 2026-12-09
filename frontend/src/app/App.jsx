import React, { useEffect, useState, useCallback, useRef } from "react";
import { request } from "../shared/api";
import {
  clearSession,
  isSessionFresh,
  loadSession,
  saveSession,
  touchActivity,
} from "../shared/session";
import {
  clearScope,
  isPlatformPath,
  loadScope,
  normalizePath,
  saveScope,
  syncUrl,
} from "../shared/nav";
import { Brand, Button, Form, Icon, Modal, branding } from "../shared/ui";
import { Login } from "../features/auth/Login";
import { Platform } from "../features/platform/Platform";
import { Workspace } from "./Workspace";

export function App() {
  const [session, setSession] = useState(() => loadSession());
  const [work, setWork] = useState(null);
  const [scope, setScope] = useState(() => loadScope());
  const [context, setContext] = useState(null);
  const [page, setPage] = useState(() => {
    const path = normalizePath();
    return isPlatformPath(path) ? "/dashboard" : path;
  });
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [version, setVersion] = useState(0);
  const [mobile, setMobile] = useState(false);
  const [modal, setModal] = useState(null);
  const [platformView, setPlatformView] = useState(() =>
    isPlatformPath(normalizePath()) && !!loadSession()?.platform,
  );
  const [switching, setSwitching] = useState(false);
  const [compactNav, setCompactNav] = useState(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(max-width: 960px)").matches
      : false,
  );
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const pageRef = useRef(page);
  pageRef.current = page;
  const platformViewRef = useRef(platformView);
  platformViewRef.current = platformView;
  const skipPushRef = useRef(false);
  const menuToggleRef = useRef(null);
  const sidebarRef = useRef(null);
  const mobileWasOpen = useRef(false);

  const resetClient = useCallback(() => {
    clearSession();
    clearScope();
    setSession(null);
    setWork(null);
    setScope(null);
    setContext(null);
    setModal(null);
    setError("");
    setToast("");
    setPage("/dashboard");
    setPlatformView(false);
    setMobile(false);
    setSwitching(false);
    syncUrl("/dashboard", true);
  }, []);

  const login = (s) => {
    setSession(saveSession(s));
  };

  const logout = useCallback(async () => {
    const current = sessionRef.current;
    try {
      if (current?.token) await request("logout", current, null, {});
    } catch {}
    resetClient();
  }, [resetClient]);

  const loadWork = useCallback(async () => {
    if (!session) return;
    const w = await request("workspaces", session);
    setWork(w);
    let nextScope = null;
    setScope((old) => {
      const saved = old || loadScope();
      if (
        saved &&
        w.tenants.some(
          (t) =>
            t.id === saved.tenant &&
            t.hotels.some((h) => h.id === saved.hotel),
        )
      ) {
        saveScope(saved);
        nextScope = saved;
        return saved;
      }
      const t = w.tenants.find((t) => t.hotels.length);
      const next = t ? { tenant: t.id, hotel: t.hotels[0].id } : null;
      saveScope(next);
      nextScope = next;
      return next;
    });
    return { work: w, scope: nextScope };
  }, [session]);

  useEffect(() => {
    if (!session) return;
    const path = normalizePath();
    loadWork()
      .then((result) => {
        const hasHotel = !!result?.scope;
        if (isPlatformPath(path) && session.platform) {
          setPlatformView(true);
          return;
        }
        if (!session.platform) {
          setPlatformView(false);
          return;
        }
        // Platform admins without hotel access stay on the console.
        if (!hasHotel || isPlatformPath(path)) {
          setPlatformView(true);
          syncUrl("/platform", true);
          return;
        }
        setPlatformView(false);
        if (!isPlatformPath(path)) setPage(path);
      })
      .catch((e) => {
        if (e?.name === "AuthError") return;
        setError(e.message);
      });
  }, [session, loadWork]);

  useEffect(() => {
    const onUnauthorized = () => {
      resetClient();
      setError("Session expired. Sign in again.");
    };
    const onActivity = () => {
      if (sessionRef.current?.token) touchActivity();
    };
    const onUserActivity = () => {
      if (sessionRef.current?.token) touchActivity();
    };
    const watch = setInterval(() => {
      if (sessionRef.current && !isSessionFresh(sessionRef.current)) {
        resetClient();
        setError("Session expired due to inactivity. Sign in again.");
      }
    }, 30_000);
    window.addEventListener("haven:unauthorized", onUnauthorized);
    window.addEventListener("haven:activity", onActivity);
    window.addEventListener("pointerdown", onUserActivity);
    window.addEventListener("keydown", onUserActivity);
    window.addEventListener("focus", onUserActivity);
    return () => {
      clearInterval(watch);
      window.removeEventListener("haven:unauthorized", onUnauthorized);
      window.removeEventListener("haven:activity", onActivity);
      window.removeEventListener("pointerdown", onUserActivity);
      window.removeEventListener("keydown", onUserActivity);
      window.removeEventListener("focus", onUserActivity);
    };
  }, [resetClient]);

  useEffect(() => {
    const onPop = () => {
      const path = normalizePath();
      skipPushRef.current = true;
      const isPlatformUser = !!sessionRef.current?.platform;
      if (isPlatformPath(path)) {
        if (isPlatformUser) {
          if (platformViewRef.current) {
            // Already on platform — sync effect won't run to clear the skip flag.
            skipPushRef.current = false;
          } else {
            setPlatformView(true);
          }
        } else {
          const alreadyHotelDashboard =
            !platformViewRef.current && pageRef.current === "/dashboard";
          setPlatformView(false);
          setPage("/dashboard");
          syncUrl("/dashboard", true);
          // Redirect left view state unchanged, so reset skip or the next menu
          // click would update the screen without pushing a new URL.
          if (alreadyHotelDashboard) skipPushRef.current = false;
        }
      } else if (isPlatformUser && !loadScope()) {
        if (platformViewRef.current) {
          skipPushRef.current = false;
        } else {
          setPlatformView(true);
        }
        syncUrl("/platform", true);
      } else {
        const nextPage = path;
        if (!platformViewRef.current && pageRef.current === nextPage) {
          skipPushRef.current = false;
        } else {
          setPlatformView(false);
          setPage(nextPage);
        }
      }
      setMobile(false);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 960px)");
    const sync = () => {
      setCompactNav(mq.matches);
      if (!mq.matches) setMobile(false);
    };
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const el = sidebarRef.current;
    if (!el) return;
    const inert = compactNav && !mobile;
    if (inert) el.setAttribute("inert", "");
    else el.removeAttribute("inert");
    el.setAttribute("aria-hidden", inert ? "true" : "false");
  }, [compactNav, mobile]);

  useEffect(() => {
    if (mobileWasOpen.current && !mobile) {
      menuToggleRef.current?.focus?.();
    }
    mobileWasOpen.current = mobile;
  }, [mobile]);

  useEffect(() => {
    if (!session) return;
    if (skipPushRef.current) {
      skipPushRef.current = false;
      return;
    }
    syncUrl(platformView ? "/platform" : page);
  }, [session, page, platformView]);

  useEffect(() => {
    if (!mobile) return;
    const onKey = (e) => {
      if (e.key === "Escape") setMobile(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobile]);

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
    if (!scope || !session || platformView) {
      if (platformView) setSwitching(false);
      return;
    }
    let alive = true;
    api("context")
      .then((c) => {
        if (!alive) return;
        setContext(c);
        setSwitching(false);
        setPage((p) =>
          c.menus.some((m) => m.route === p)
            ? p
            : c.menus.find((m) => m.route)?.route || "/dashboard",
        );
      })
      .catch((e) => {
        if (!alive) return;
        if (e?.name === "AuthError") return;
        setContext(null);
        setSwitching(false);
        setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [scope, session, api, version, platformView]);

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
  const hotelName =
    tenant?.hotels.find((h) => h.id === scope?.hotel)?.name ||
    context?.info?.hotel ||
    "Select a hotel";
  const contextReady =
    !!context &&
    !!scope &&
    String(context.info?.hotel_id || "") === String(scope.hotel);
  const nav = context?.menus || [];
  const permitted = (p) =>
    contextReady ? !!context?.permissions[p] : false;
  const hotelActionsReady = contextReady && !switching;
  const go = (p) => {
    setPlatformView(false);
    setPage(normalizePath(p));
    setMobile(false);
  };
  const openPlatform = () => {
    if (!session.platform) return;
    setPlatformView(true);
    setMobile(false);
  };
  const openHotelWorkspace = () => {
    setPlatformView(false);
    setMobile(false);
    if (!page || isPlatformPath(page)) setPage("/dashboard");
  };
  const choose = (t, h) => {
    if (scope?.tenant === t && scope?.hotel === h) return;
    setModal(null);
    setError("");
    setSwitching(true);
    // Same company: keep menus visible while hotel data refreshes.
    // New company: drop context until the new workspace authorizes.
    if (scope?.tenant !== t) setContext(null);
    const next = { tenant: t, hotel: h };
    saveScope(next);
    setScope(next);
  };

  return (
    <div className="app">
      {mobile && (
        <button
          type="button"
          className="sidebar-backdrop"
          aria-label="Close menu"
          onClick={() => setMobile(false)}
        />
      )}
      <aside
        ref={sidebarRef}
        className={"sidebar " + (mobile ? "shown" : "")}
        id="app-sidebar"
      >
        <div className="sidebar-top">
          {platformView ? (
            <Brand size="md" />
          ) : (
            <div className="brand tenant-brand">
              <span className="brand-mark">
                <Icon name="hotel" size={20} />
              </span>
              <span className="brand-wordmark">
                {hotelName || branding.name}
                <small>HOTEL WORKSPACE</small>
              </span>
            </div>
          )}
          {compactNav && (
            <button
              type="button"
              className="icon-btn sidebar-close"
              aria-label="Close menu"
              onClick={() => setMobile(false)}
            >
              <Icon name="close" size={18} />
            </button>
          )}
        </div>
        <div className="workspace-label">
          {platformView ? "PLATFORM ADMINISTRATION" : "HOTEL WORKSPACE"}
        </div>
        {platformView ? (
          <div className="workspace-card">
            <span className="workspace-icon">
              <Icon name="shield" />
            </span>
            <div>
              <b>Platform Administrator</b>
              <small>All tenant companies</small>
            </div>
          </div>
        ) : (
          <div className="workspace-card">
            <span className="workspace-icon">
              <Icon name="hotel" />
            </span>
            <div>
              <b>{hotelName}</b>
              <small>{tenant?.name || "No workspace"}</small>
            </div>
          </div>
        )}
        <div className="nav-label">WORKSPACE</div>
        <nav>
          {platformView ? (
            <button className="nav-item selected" type="button">
              <Icon name="hotel" /> Tenant management
            </button>
          ) : (
            nav
              .filter((m) => !m.parent_code)
              .map((m) =>
                m.route ? (
                  <button
                    key={m.code}
                    type="button"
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
                          type="button"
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
                type="button"
                className="nav-item"
                onClick={() =>
                  platformView ? openHotelWorkspace() : openPlatform()
                }
              >
                <Icon name="refresh" />
                {platformView ? "Hotel workspace" : "Platform console"}
              </button>
            )}
          {!platformView && (
            <p className="powered-by" title={branding.productName}>
              {branding.poweredBy}
            </p>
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
            <button
              type="button"
              className="icon-btn"
              aria-label="Sign out"
              onClick={logout}
            >
              <Icon name="logout" size={18} />
            </button>
          </div>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <div className="top-left">
            <button
              ref={menuToggleRef}
              type="button"
              className="icon-btn mobile-toggle"
              onClick={() => setMobile((v) => !v)}
              aria-label={mobile ? "Close menu" : "Open menu"}
              aria-expanded={mobile}
              aria-controls="app-sidebar"
            >
              <Icon name={mobile ? "close" : "menu"} />
            </button>
            <b className="topbar-title">
              {platformView
                ? "Tenants"
                : nav.find((n) => n.route === page)?.title || "Workspace"}
            </b>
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
              type="button"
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
          {((switching && !contextReady) ||
            (!context && !platformView && !!scope)) && (
            <div className="loading-line" aria-live="polite" />
          )}
          {error && (
            <div className="error dismiss">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError("")}
                aria-label="Dismiss"
              >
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
          ) : !scope ? (
            <div className="empty large">
              <Icon name="hotel" size={36} />
              <h2>
                {work ? "No hotel access assigned" : "Loading workspace…"}
              </h2>
              <p>
                {work
                  ? "Ask the tenant administrator to assign a role and hotel."
                  : "Retrieving authorized configuration."}
              </p>
              <Button kind="secondary" onClick={logout}>
                Sign out
              </Button>
            </div>
          ) : !hotelActionsReady ? (
            <div className="empty large soft-loading">
              <Icon name="hotel" size={36} />
              <h2>{switching ? "Switching hotel…" : "Loading workspace…"}</h2>
              <p>
                {switching
                  ? `Loading ${hotelName} data. Hotel actions stay disabled until this hotel’s context is ready.`
                  : "Retrieving authorized configuration."}
              </p>
            </div>
          ) : (
            <Workspace
              key={scope.tenant + ":" + scope.hotel}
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
                session,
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
          size={modal.kind === "confirm" ? "sm" : "md"}
          compact={modal.kind === "confirm"}
        >
          {modal.kind === "confirm" ? (
            <div className="confirm-panel">
              <p id="modal-desc" className="confirm-message">
                {modal.subtitle}
              </p>
              <div className="modal-footer confirm-actions">
                <Button kind="secondary" onClick={() => closeModal(false)}>
                  Go back
                </Button>
                <Button onClick={() => closeModal(true)}>Confirm</Button>
              </div>
            </div>
          ) : (
            <Form
              key={modal.title}
              fields={modal.fields}
              initial={modal.initial}
              submit={modal.submit}
              onCancel={() => closeModal(false)}
              onSubmit={(b) => mutate(modal.op, b, modal.platform)}
              children={modal.children}
            />
          )}
        </Modal>
      )}
    </div>
  );
}
