import React, { useState } from "react";
import { previewSections, previewResult } from "./accessPreview.js";
import { permissionLabel } from "./permissionCatalog";
import "./access-preview.css";

const examples = {
  "Outstanding balance": "Payment is available on an open account when the guest owes money.",
  "Paid in full": "A checked-in guest can still pay in advance on an open account.",
  "Before check-in": "You can add charges after check-in.",
  "Guest credit": "New charges use guest credit automatically. Further payments are allowed during the stay. Refunds require separate access.",
  "Closed account": "This guest account is closed. Only the details are available.",
};

export function AccessPreview({ detail, hotelName, dirty }) {
  const [section, choose] = useState("Guest accounts");
  const [example, setExample] = useState("Paid in full");
  const [only, filter] = useState(false);
  if (!detail.finance) return null;
  const sections = previewSections(detail);
  const labels = Object.fromEntries(
    Object.values(sections)
      .flat()
      .flatMap((row) => row[1])
      .map((code) => [code, permissionLabel(code)]),
  );
  const rows = sections[section].map((row) => ({ row, ...previewResult(detail, row, labels) }));
  const menu = detail.preview_menus.find(
    (m) =>
      m.route ===
      { "Guest accounts": "/folios", Expenses: "/expenses", Reports: "/dashboard" }[section],
  );
  const roles = detail.assignments.filter(
    (a) => !a.hotel_id || a.hotel_id === detail.scope_hotel_id,
  );
  return (
    <section className="ap-view" aria-label="Access preview">
      <header>
        <div>
          <h3>Access preview</h3>
          <small>{hotelName} · Saved access only</small>
        </div>
        <span>
          {rows.filter((r) => r.allowed).length} of {rows.length} allowed
        </span>
      </header>
      <div className="ap-roles">
        {roles.map((r) => (
          <span key={r.id}>
            {r.role} · {r.hotel_id ? "This branch" : "All branches"}
          </span>
        ))}
        {!roles.length && "No role at this branch"}
      </div>
      {dirty && <p>Save your role changes to refresh the preview.</p>}
      <div className="ap-tabs" role="group" aria-label="Check access by task">
        {Object.keys(sections).map((name) => (
          <button
            type="button"
            aria-pressed={section === name}
            key={name}
            onClick={() => choose(name)}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="ap-tools">
        <small>
          {section === "Reports" ? "Overview" : section} menu ·{" "}
          {menu?.status === "visible" ? "Visible" : menu?.reason || "Not shown"}
        </small>
        <label>
          <input type="checkbox" checked={only} onChange={(e) => filter(e.target.checked)} />
          Blocked only
        </label>
      </div>
      {menu?.status === "hidden" && <p>Navigation is hidden. The permissions below still apply.</p>}
      {rows
        .filter((item) => !only || !item.allowed)
        .map(({ row: [title, required], allowed, reason }) => (
          <details key={title} className="ap-action">
            <summary>
              <b>{title}</b>
              <span data-allowed={allowed}>{allowed ? "Allowed" : "Blocked"}</span>
            </summary>
            <p>{reason}</p>
            {required.map((code) => {
              const sources = detail.effective[code] || [];
              return (
                <div className="ap-source" key={code}>
                  <strong>{labels[code]}</strong>
                  <div>
                    {sources.length
                      ? sources.map((s, i) => (
                          <div key={i}>
                            {s.kind === "grant"
                              ? s.detail.replace(/^Additional/, "Direct grant")
                              : s.detail}
                          </div>
                        ))
                      : "Not assigned"}
                    {sources.length > 1 && allowed && (
                      <small>More than one source grants this permission.</small>
                    )}
                  </div>
                </div>
              );
            })}
          </details>
        ))}
      {only && rows.every((item) => item.allowed) && <p>All listed actions are allowed.</p>}
      <small>Expand an action to see why. An allowed action can still depend on the record.</small>
      {section === "Guest accounts" && (
        <details className="ap-examples">
          <summary>Why is a button missing?</summary>
          <label>
            Example account state
            <select value={example} onChange={(e) => setExample(e.target.value)}>
              {Object.keys(examples).map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <p>{examples[example]} These examples assume the required permissions.</p>
        </details>
      )}
    </section>
  );
}
