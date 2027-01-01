import { mount } from "./site.js";
// Keep the bearer token off the event bus, including for delayed responses.
const sessionEvents = new WeakMap();
function notifySession(type, session) {
  const event = new Event(type);
  sessionEvents.set(event, session);
  window.dispatchEvent(event);
}
export function belongsToSession(event, session) {
  return !!session && sessionEvents.get(event) === session;
}

export class AuthError extends Error {
  constructor(message = "Session expired. Sign in again.") {
    super(message);
    this.name = "AuthError";
    this.status = 401;
  }
}

export async function request(path, session, scope, body) {
  const headers = { "Content-Type": "application/json" };
  if (session) headers.Authorization = `Bearer ${session.token}`;
  if (scope) {
    headers["X-Tenant"] = scope.tenant;
    headers["X-Hotel"] = scope.hotel;
    if (scope.managementToken) {
      headers["X-Management-Session"] = scope.managementToken;
    }
  }
  const r = await fetch(mount + "/api/" + path, {
    method: body === undefined ? "GET" : "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({ error: "Server unavailable." }));
  if (r.status === 401) {
    // A rejected login or OTP has no authenticated session to expire.
    if (session?.token) {
      notifySession("haven:unauthorized", session);
    }
    throw new AuthError(data.error || "Session expired. Sign in again.");
  }
  if (!r.ok) {
    const error = new Error(data.error || `Request failed (${r.status})`);
    error.status = r.status;
    throw error;
  }
  if (session?.token) {
    notifySession("haven:activity", session);
  }
  return data;
}
