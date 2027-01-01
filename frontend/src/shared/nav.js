const SCOPE_KEY = "haven-scope";

export const APP_PATHS = new Set([
  "/dashboard",
  "/reports",
  "/expenses",
  "/rooms",
  "/rates",
  "/reservations",
  "/stays",
  "/guests",
  "/folios",
  "/housekeeping",
  "/laundry",
  "/night-audit",
  "/settings",
  "/audit",
  "/platform",
]);

export function normalizePath(pathname = window.location.pathname) {
  const path = String(pathname || "/").replace(/\/+$/, "") || "/";
  if (path === "/staff") return "/settings";
  if (path === "/") return "/dashboard";
  return APP_PATHS.has(path) ? path : "/dashboard";
}

export function isPlatformPath(path) {
  return path === "/platform";
}

export function syncUrl(path, replace = false) {
  const next = normalizePath(path);
  if (window.location.pathname === next) return next;
  const method = replace ? "replaceState" : "pushState";
  window.history[method]({}, "", next);
  return next;
}

export function loadScope() {
  try {
    const raw = sessionStorage.getItem(SCOPE_KEY);
    if (!raw) return null;
    const scope = JSON.parse(raw);
    if (scope?.tenant && scope?.hotel) return scope;
  } catch {}
  return null;
}

export function saveScope(scope) {
  try {
    if (scope?.tenant && scope?.hotel) {
      sessionStorage.setItem(SCOPE_KEY, JSON.stringify(scope));
    } else {
      sessionStorage.removeItem(SCOPE_KEY);
    }
  } catch {}
}

export function clearScope() {
  try {
    sessionStorage.removeItem(SCOPE_KEY);
  } catch {}
}
