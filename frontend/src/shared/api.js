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
  if (!r.ok) throw new Error(data.error || `Request failed (${r.status})`);
  return data;
}
