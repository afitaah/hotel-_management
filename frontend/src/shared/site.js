// Determine the mount once at page load. Never change a session's API by switching tabs in the app.
export function mountFor(path) {
  return path === "/so" || path.startsWith("/so/") ? "/so" : "";
}
export const mount = mountFor(globalThis.location?.pathname ?? "/");
export const storagePrefix = mount ? "so-haven-" : "haven-";
