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
  }
  const r = await fetch("/api/" + path, {
    method: body === undefined ? "GET" : "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({ error: "Server unavailable." }));
  if (r.status === 401) {
    window.dispatchEvent(
      new CustomEvent("haven:unauthorized", {
        detail: data.error || "Session expired. Sign in again.",
      }),
    );
    throw new AuthError(data.error || "Session expired. Sign in again.");
  }
  if (!r.ok) throw new Error(data.error || `Request failed (${r.status})`);
  if (session?.token) {
    window.dispatchEvent(new CustomEvent("haven:activity"));
  }
  return data;
}
