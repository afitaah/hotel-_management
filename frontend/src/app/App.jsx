import { reportTypes } from "../features/dashboard/reportTypes";
import React, { useEffect, useState, useCallback, useRef } from "react";
import { belongsToSession, request } from "../shared/api";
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
import { Button, Form, Icon, Modal, branding } from "../shared/ui";
import { AccountMenu } from "../features/auth/AccountMenu";
import { Login } from "../features/auth/Login";
import { ManagementBar } from "../features/platform/HotelAccess";
import { Platform } from "../features/platform/Platform";
import { Workspace } from "./Workspace";

// The API returns only authorized hotels, sorted by name. Adding a branch
// should not change the default for an owner with access to the original one.
const defaultHotel = tenant => tenant.hotels.find(h => h.code === "MAIN") || tenant.hotels[0];

export function App() {
  const [session, setSession] = useState(() => loadSession());
  const [work, setWork] = useState(null);
  const listState = useRef(null);
  const [exitState,setExitState] = useState("");
  const [scope, setScope] = useState(() => loadScope());
  const [context, setContext] = useState(null);
  const [page, setPage] = useState(() => {
    const path = normalizePath();
    return isPlatformPath(path) ? "/dashboard" : path;
  });
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [version, setVersion] = useState(0);
  const [contextVersion, setContextVersion] = useState(0);
  const [mobile, setMobile] = useState(false);
  const [modal, setModal] = useState(null);
  const [platformSection, setPlatformSection] = useState("Businesses");
  const [platformHome, resetPlatform] = useState(0);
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
    sessionRef.current = null;
    listState.current=null;
    setExitState("");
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
    setError("");
    sessionRef.current = saveSession({...s, workspaceChannel: s.platform ? crypto.randomUUID?.() : undefined});
    setSession(sessionRef.current);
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
    if (sessionRef.current !== session) return;
    const saved = loadScope();
    const hasSavedWorkspace = saved && (
      (saved.managementToken && session.platform) ||
      w.tenants.some((tenant) =>
        tenant.id === saved.tenant && tenant.hotels.some((hotel) => hotel.id === saved.hotel),
      )
    );
    const firstTenant = w.tenants.find((tenant) => tenant.hotels.length);
    const defaultScope = firstTenant
      ? { tenant: firstTenant.id, hotel: defaultHotel(firstTenant).id }
      : null;
    const nextScope = hasSavedWorkspace ? saved : defaultScope;

    setWork(w);
    saveScope(nextScope);
    setScope((current) => {
      const sameWorkspace = current?.tenant === nextScope?.tenant &&
        current?.hotel === nextScope?.hotel &&
        current?.managementToken === nextScope?.managementToken;
      return sameWorkspace ? current : nextScope;
    });
    return { work: w, scope: nextScope };
  }, [session]);

  useEffect(() => {
    if (!session) return;
    const path = normalizePath();
    loadWork()
      .then((result) => {
        if (sessionRef.current !== session) return;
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
        if (sessionRef.current !== session || e?.name === "AuthError") return;
        setError(e.message);
      });
  }, [session, loadWork]);

  useEffect(() => {
    const onUnauthorized = (event) => {
      if (!belongsToSession(event, sessionRef.current)) return;
      resetClient();
      setError("Session expired. Sign in again.");
    };
    const onActivity = (event) => {
      if (belongsToSession(event, sessionRef.current)) touchActivity();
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

  const channel = useRef(null);
  const activeScope = useRef(scope);
  activeScope.current = scope;
  const leaveHotel = useCallback((token,message="")=>{
    if(!token || activeScope.current?.managementToken!==token)return;
    activeScope.current=null;
    clearScope();
    setScope(null);
    setContext(null);
    setModal(null);
    setExitState("");
    setPlatformView(true);
    setSwitching(false);
    setMobile(false);
    setPage("/dashboard");
    setError(message);
  },[]);
  useEffect(()=>{
    if(!session?.platform || !session.workspaceChannel || !window.BroadcastChannel)return;
    const bus=new BroadcastChannel("hotel-access-"+session.workspaceChannel);
    channel.current=bus;
    bus.onmessage=()=>leaveHotel(activeScope.current?.managementToken,"Hotel access changed in another tab. Open the hotel again to continue.");
    return ()=>{bus.close();channel.current=null;};
  },[session,leaveHotel]);
  useEffect(()=>{
    if(!scope?.managementToken)return;
    const expires=Date.parse(scope.expiresAt);
    const expire=()=>leaveHotel(scope.managementToken,"Hotel access expired. Open the hotel again to continue.");
    const timer=setTimeout(expire,Math.max(0,expires-Date.now()));
    const check=()=>{if(Date.now()>=expires)expire();};
    window.addEventListener("focus",check);
    return ()=>{clearTimeout(timer);window.removeEventListener("focus",check);};
  },[scope,leaveHotel]);
  const api = useCallback(
    async (op, b) => {
      const pending = request("hms/" + op, session, scope, b);

      try {
        const result = await pending;
        if(scope?.managementToken && activeScope.current?.managementToken!==scope.managementToken)
          throw new Error("Hotel access changed.");
        if (op === "owner-dispute") setContextVersion(v => v + 1);
        return result;
      } catch (error) {
        if (scope?.managementToken && error.status===403 && op==="context") {
          leaveHotel(scope.managementToken,"Hotel access ended. Open an authorized hotel to continue.");
        } else if (error.status === 403 && op !== "context") {
          setContextVersion((version) => version + 1);
        }
        throw error;
      }
    },
    [session, scope, leaveHotel],
  );
  const platformApi = useCallback(
    (op, b) => request("platform/" + op, session, null, b),
    [session],
  );
  const refresh = () => setVersion((v) => v + 1);

  // Re-read authoritative server dates when an open desk crosses hotel midnight.
  // The clock check is local so an idle tab does not keep a session alive.
  useEffect(() => {
    if (!context?.info?.timezone || !session || platformView) return;
    const clock = new Intl.DateTimeFormat("en-GB", { timeZone: context.info.timezone });
    let last = clock.format(new Date());
    const onChange = () => {
      const current = clock.format(new Date());
      if (current !== last && !document.hidden) {
        last = current;
        setVersion(v => v + 1);
      }
    };
    const timer = window.setInterval(onChange, 30000);
    document.addEventListener("visibilitychange", onChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onChange);
    };
  }, [context?.info?.timezone, session, platformView]);

  useEffect(() => {
    if (!scope || !session || platformView) {
      if (platformView) setSwitching(false);
      return;
    }
    let alive = true;
    api("context")
      .then((c) => {
        if (!alive) return;
        const withRelatedPages = items => items.flatMap(item => {
          if (item.route === "/staff") return []; // Older APIs still send this shortcut.
          if (item.route === "/reservations" && c.permissions?.["reservations.view"])
            return [item, { ...item, code: "STAY_MANAGEMENT", route: "/stays", title: "Stay Management", icon: "bed" }];
          if (item.route === "/dashboard" && c.permissions?.["dashboard.view"] &&
              reportTypes.some(r => c.permissions[r.permission]))
            return [item, { ...item, code: "REPORTS", route: "/reports", title: "Reports", icon: "reports" }];
          return [item];
        });
        c.menus = withRelatedPages(c.menus);
        c.management_index = withRelatedPages(c.management_index || []);
        setContext(c);
        setSwitching(false);
        const destinations = [...c.menus, ...(c.management_index || [])];
        setPage((p) =>
          destinations.some((m) => m.route === p)
            ? p
            : destinations.find((m) => m.route)?.route || "/dashboard",
        );
      })
      .catch((e) => {
        if (!alive) return;
        if (e?.name === "AuthError" || (scope?.managementToken && e.status===403)) return;
        setContext(null);
        setSwitching(false);
        setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [scope, session, api, version, contextVersion, platformView]);

  useEffect(() => {
    if (toast) {
      const id = setTimeout(() => setToast(""), 3500);
      return () => clearTimeout(id);
    }
  }, [toast]);

  const mutate = async (op, b, platform = false) => {
    if (op === "reservations") {
      // Guest registration is separate. Never send abandoned identity drafts with a booking.
      const { guest_id, room_id, arrival, departure, occupants, flexible, expected_total } = b;
      b = { guest_id, room_id, arrival, departure, occupants, flexible, expected_total };
    }
    if (op === "payment" || (op === "check-out" && b.collect_payment)) {
      // Keep the same internal reference if the cashier retries this form.
      const { generated_reference, ...payment } = b;
      if (op === "payment" && payment.expected_balance != null) {
        payment.allow_credit = Number(payment.amount) > payment.expected_balance;
      }
      b = { ...payment, reference: payment.reference?.trim() || generated_reference };
    }
    if (op === "assignment" && !b.hotel_id) throw new Error("Select a hotel or explicitly choose All hotels.");
    if (op === "assignment") {
      if (b.hotel_id === "ALL" && !b.confirmAll) throw new Error("Confirm access to all hotels.");
      b = { user_id: b.user_id, role_id: b.role_id, hotel_id: b.hotel_id === "ALL" ? "" : b.hotel_id };
    }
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
    onSaved,
  ) =>
    setModal({
      onSaved,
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


  const managementMode = !!(scope?.managementToken && session?.platform);
  const tenant = work?.tenants.find((t) => t.id === scope?.tenant);
  const businessName =
    scope?.businessName || tenant?.name || context?.info?.tenant || "";
  const hotelName =
    scope?.hotelName ||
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
  async function openPlatform() {
    if (!session?.platform || exitState==="ending") return;
    if (!scope?.managementToken) {
      setPlatformView(true);setMobile(false);setPage("/dashboard");return;
    }
    setExitState("ending");
    setModal(null);
    setContext(null);
    try {
      await platformApi("exit-workspace",{management_token:scope.managementToken});
      leaveHotel(scope.managementToken);
    } catch (e) {
      if (activeScope.current?.managementToken!==scope.managementToken) return;
      if(e.status===403) leaveHotel(scope.managementToken);
      else if(e.status!==401) setExitState("failed");
    }
  }
  const exitRef=useRef(null);
  exitRef.current=openPlatform;
  useEffect(()=>{
    if(session?.platform && platformView && scope?.managementToken && !exitState) exitRef.current();
  },[platformView,scope,session,exitState]);

  if (!session) return <Login onLogin={login} notice={error} />;
  if (exitState) return <main className="panel hotel-exit" role="status">
    {exitState==="ending" ? <h2>Closing hotel...</h2> : <>
      <h2>Exit could not be confirmed</h2>
      <p>Hotel data is hidden. Reconnect and retry.</p>
      <Button onClick={openPlatform}>Retry exit</Button>
      <Button kind="secondary" onClick={logout}>Sign out</Button>
    </>}
  </main>;
  const openHotelWorkspace = () => {
    setPlatformView(false);
    setMobile(false);
    if (!page || isPlatformPath(page)) setPage("/dashboard");
  };
  const enterManageBusiness = async ({ tenant_id, hotel_id, destination, settingsTab }) => {
    const result = await platformApi("enter-workspace", {
      tenant_id,
      hotel_id,
    });
    if(sessionRef.current!==session)return;
    channel.current?.postMessage("changed");
    const next = {
      tenant: result.tenant_id,
      hotel: result.hotel_id,
      managementToken: result.management_token,
      mode: "platform_management",
      businessName: result.tenant_name,
      hotelName: result.hotel_name,
      settingsTab,
      expiresAt: result.expires_at,
    };
    setModal(null);
    setError("");
    setContext(null);
    setSwitching(true);
    saveScope(next);
    setScope(next);
    setPlatformView(false);
    setPage(destination);
    setMobile(false);
    setToast(`Managing ${result.tenant_name} · ${result.hotel_name}`);
    setVersion((v) => v + 1);
  };
  const choose = (t, h) => {
    if (scope?.managementToken) return;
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
    <div className={platformView ? "app platform-shell" : "app"}>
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
          <div className="workspace-brand">
            <span className="brand-mark"><Icon name="hotel" size={24} /></span>
            {branding.name}
          </div>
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
        {!platformView && businessName && (
          <div className="workspace-business">{businessName}</div>
        )}
        <div className="nav-label">WORKSPACE</div>
        <nav>
          {platformView ? (
            <button className="nav-item selected" type="button" onClick={()=>{listState.current=null;resetPlatform(n=>n+1);setMobile(false);}}>
              <Icon name="hotel" /> Hotel Businesses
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
          {managementMode &&
            !platformView &&
            (context?.management_index || []).length > 0 && (
              <div className="nav-group">
                <div className="nav-parent">
                  <Icon name="shield" />
                  Management index
                </div>
                {(context.management_index || []).map((n) => (
                  <button
                    key={"mgmt-" + n.code}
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
            )}
        </nav>
        <div className="side-bottom">
          {session.platform && !managementMode && !platformView && (
            <button
              type="button"
              className="nav-item"
              onClick={() => openPlatform()}
            >
              <Icon name="refresh" />
              Return to Platform Administration
            </button>
          )}
          {session.platform &&
            !managementMode &&
            platformView &&
            work?.tenants.some((t) => t.hotels.length > 0) && (
              <button
                type="button"
                className="nav-item"
                onClick={() => openHotelWorkspace()}
              >
                <Icon name="refresh" />
                Hotel workspace
              </button>
            )}
          {!platformView && contextReady && (
            <p className="powered-by">
              {branding.sidebarCredit(context.info.country)}
            </p>
          )}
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
                ? platformSection
                : nav.find((n) => n.route === page)?.title || "Workspace"}
            </b>
            <span className="workspace-path">
              <Icon name="dashboard" size={17} />
              {platformView ? "Platform" : "Operations"}
              <Icon name="arrow" size={14} />
              <b aria-current="page">
                {platformView ? platformSection : nav.find((n) => n.route === page)?.title || "Workspace"}
              </b>
            </span>
          </div>
          <div className="top-actions">
            {!platformView && !managementMode &&
              work?.tenants.filter((t) => t.hotels.length).length > 1 && (
                <select
                  aria-label="Tenant"
                  value={scope?.tenant || ""}
                  onChange={(e) => {
                    const t = work.tenants.find((t) => t.id === e.target.value);
                    choose(t.id, defaultHotel(t).id);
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
            {!platformView && !managementMode && tenant && (
              <div className="hotel-switch" title={hotelName}>
                <span className="hotel-emblem" aria-hidden="true"><Icon name="hotel" size={19} /></span>
                <span className="hotel-name" aria-hidden={tenant.hotels.length > 1}>{hotelName}</span>
                {tenant.hotels.length > 1 && <>
                  <Icon name="arrow" size={15} />
                  <select
                    aria-label="Hotel"
                    title={`Switch hotel · ${hotelName}`}
                    value={scope.hotel}
                    onChange={(e) => choose(scope.tenant, e.target.value)}
                  >
                    {tenant.hotels.map((h) => (
                      <option key={h.id} value={h.id}>{h.name}</option>
                    ))}
                  </select>
                </>}
              </div>
            )}
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                setError("");
                refresh();
              }}
              aria-label="Refresh"
              title="Refresh page data"
            >
              <Icon name="refresh" size={17} />
              <span>Refresh</span>
            </button>
            <AccountMenu session={session} logout={logout}
              workspace={platformView ? "Platform" : hotelName} />
          </div>
        </header>
        <div className="content">
          {managementMode && !platformView && <ManagementBar scope={scope} exit={openPlatform}
            go={go} context={contextReady ? context : null} />}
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
            <Platform listState={listState} key={platformHome} onSection={setPlatformSection}
              api={platformApi}
              version={version}
              open={open}
              action={action}
              ask={ask}
              refresh={refresh}
              onManageBusiness={enterManageBusiness}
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
            <Workspace initialTab={scope.settingsTab}
              key={scope.tenant + ":" + scope.hotel}
              dismissForm={() => setModal(null)}
              {...{
                api,
                version,
                open,
                action,
                mutate,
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
              onSubmit={async (b) => {
                await mutate(modal.op, b, modal.platform);
                modal.onSaved?.(b);
              }}
              children={modal.children}
            />
          )}
        </Modal>
      )}
    </div>
  );
}
