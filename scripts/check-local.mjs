import { setTimeout as delay } from "node:timers/promises";

const api = "http://127.0.0.1:8080";
const web = "http://127.0.0.1:5173";
const get = (url) => fetch(url, { signal: AbortSignal.timeout(2500), redirect: "error" });

async function probe(base) {
  let response;
  try {
    response = await get(base + "/api/health");
  } catch (error) {
    return error.cause?.code === "ECONNREFUSED" ? "free" : "blocked";
  }
  try {
    if (!response.ok || (await response.json()).status !== "ok") return "blocked";
    if (base === web) {
      const html = await (await get(web + "/")).text();
      return html.includes("<title>HotelHub") && html.includes("/@vite/client") ? "ready" : "blocked";
    }
    const capabilities = await (await get(api + "/api/auth/capabilities")).json();
    return capabilities.mfa === "totp" && "reset_delivery" in capabilities ? "ready" : "blocked";
  } catch {
    return "blocked";
  }
}

// Exit codes for start-local.cmd: 0 start both, 1 error, 2 start Vite, 3 already running.
if (process.argv[2] === "wait") {
  for (let attempt = 0; attempt < 40; attempt++) {
    if (await probe(api) === "ready") process.exit(0);
    await delay(250);
  }
  console.error("HotelHub API did not become ready on " + api + ". Check the Go output above.");
  process.exitCode = 1;
} else {
  const [backend, frontend] = await Promise.all([probe(api), probe(web)]);
  if (backend === "ready" && frontend === "ready") {
    console.log("HotelHub is already running. Open " + web);
    process.exitCode = 3;
  } else if (backend === "blocked" || frontend !== "free") {
    console.error("Cannot start HotelHub. Check the existing service on " +
      (backend === "blocked" ? api : web) + ". No servers were stopped.");
    process.exitCode = 1;
  } else if (backend === "ready") {
    console.log("Using the running HotelHub API on " + api);
    process.exitCode = 2;
  }
}
