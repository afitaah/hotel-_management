import React, { useSyncExternalStore } from "react";

const choices = {
  System: "M3 4h18v13H3z M12 17v4 M8 21h8",
  Light: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0 M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1.5 1.5 M17.5 17.5L19 19 M5 19l1.5-1.5 M17.5 6.5L19 5",
  Dark: "M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z",
};
const key = "hotelhub.appearance";
const subscribers = new Set();
let mode = "system";
function apply() {
  const dark = mode === "dark" || (mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  subscribers.forEach(update => update());
}

export function initializeAppearance() {
  function read() {
    try { mode = localStorage.getItem(key); } catch { mode = "system"; }
    if (!["dark", "light"].includes(mode)) mode = "system";
    apply();
  }
  read();
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", apply);
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) read();
  });
}

function subscribe(update) {
  subscribers.add(update);
  return () => subscribers.delete(update);
}

export function Appearance() {
  const current = useSyncExternalStore(subscribe, () => mode, () => "system");
  function select(value) {
    mode = value;
    try { localStorage.setItem(key, mode); } catch { /* Use this tab until reload. */ }
    apply();
  }
  return <div className="appearance" role="group" aria-label="Appearance">
    {Object.entries(choices).map(([label, path]) =>
      <button key={label} type="button" aria-pressed={current === label.toLowerCase()}
        onClick={() => select(label.toLowerCase())}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>
        {label}
      </button>)}
  </div>;
}
