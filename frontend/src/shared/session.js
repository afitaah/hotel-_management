import { storagePrefix } from "./site.js";
const SESSION_KEY = storagePrefix + "session";
const ACTIVITY_KEY = storagePrefix + "activity";

/** Match backend absolute session lifetime (8 hours). */
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
/** Match backend idle window; server also rejects tokens idle beyond this. */
export const IDLE_TTL_MS = 30 * 60 * 1000;

export function clearSession() {
  sessionStorage.removeItem(SESSION_KEY);
  sessionStorage.removeItem(ACTIVITY_KEY);
  for (let i = sessionStorage.length - 1; i >= 0; i--) {
    const key = sessionStorage.key(i);
    if (key && key.startsWith(storagePrefix)) sessionStorage.removeItem(key);
  }
}

export function touchActivity(at = Date.now()) {
  sessionStorage.setItem(ACTIVITY_KEY, String(at));
}

export function saveSession(session) {
  const now = Date.now();
  const payload = {
    ...session,
    issuedAt: session.issuedAt || now,
    expiresAt: session.expiresAt || now + SESSION_TTL_MS,
  };
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(payload));
  touchActivity(now);
  return payload;
}

export function loadSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw);
    if (!session?.token) {
      clearSession();
      return null;
    }
    if (!isSessionFresh(session)) {
      clearSession();
      return null;
    }
    return session;
  } catch {
    clearSession();
    return null;
  }
}

export function isSessionFresh(session = null) {
  const s = session || loadSession();
  if (!s?.token) return false;
  const now = Date.now();
  const expiresAt = Number(s.expiresAt) || 0;
  if (expiresAt && now > expiresAt) return false;
  const last = Number(sessionStorage.getItem(ACTIVITY_KEY) || 0);
  if (last && now - last > IDLE_TTL_MS) return false;
  return true;
}
