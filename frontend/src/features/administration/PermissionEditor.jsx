import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "../../shared/ui";
import { permissionCount } from "./RoleTools";
import {
  permissionGroups,
  visiblePermissions,
  selectionPlan,
  applySelection,
  requiredAccess,
} from "./permissionCatalog";
import "./permission-editor.css";

function SectionCheck({ rows, selected, plan, title }) {
  const ref = useRef(null);
  const count = rows.filter((p) => selected.has(p.code)).length;
  const canAdd = rows.some((p) => p.bulk && !selected.has(p.code));
  useLayoutEffect(() => {
    ref.current.indeterminate = count > 0 && count < rows.length;
  }, [count, rows.length]);
  const label = canAdd ? "Select section" : "Clear section";
  return (
    <input
      type="checkbox"
      ref={ref}
      checked={count === rows.length}
      disabled={!rows.some((p) => p.bulk)}
      aria-label={label + " " + title}
      onChange={() => plan(rows, canAdd, title)}
    />
  );
}

function ChangeList({ title, items }) {
  return (
    <section className="pe-changes">
      <h3>
        {title} ({items.length})
      </h3>
      {items.length ? (
        <ul>
          {items.map((p) => (
            <li key={p.code}>
              <small>{p.section}</small>
              {p.label}
            </li>
          ))}
        </ul>
      ) : (
        <p>None</p>
      )}
    </section>
  );
}

export function PermissionEditor({
  role,
  staff,
  split,
  impact,
  permissions,
  modules,
  mutate,
  close,
  canBulk,
  assignments,
  hotelName,
  loading,
}) {
  const modal = useRef(null),
    scroll = useRef(null),
    titleInput = useRef(null),
    back = useRef(null);
  const [title, setTitle] = useState(role?.title || "");
  const [original] = useState(() => new Set(role?.permissions || []));
  const [selected, select] = useState(() => new Set(original));
  const [query, find] = useState(""),
    [only, toggle] = useState(false),
    [section, choose] = useState("");
  const [review, show] = useState(false),
    [pending, confirm] = useState(null);
  const [busy, wait] = useState(false),
    [error, fail] = useState("");
  const dirtyRef = useRef(false),
    saving = useRef(false);
  const items = permissionGroups(permissions, original, modules, canBulk, split);
  const required = requiredAccess(items, selected);
  const dependencies = required.length > 0 && (
    <aside className="pe-required">
      <strong>Check page access</strong>
      <p>
        These permissions are outside this role. Staff may already have them through another role or
        a direct grant at this branch.
      </p>
      {required.map((p) => (
        <div key={p.code}>
          <span>
            <b>{p.label}</b> {p.hint}
          </span>
          {!review && !p.locked && (
            <button
              type="button"
              className="pe-link"
              aria-label={"Add required access: " + p.label}
              onClick={() => select(applySelection(selected, [p], true))}
            >
              Add required access
            </button>
          )}
        </div>
      ))}
    </aside>
  );
  const filtered = visiblePermissions(items, selected, query, only);
  const matches = filtered.filter((p) => !section || p.section === section);
  const groups = [...new Set(items.map((p) => p.section))];
  const added = items.filter((p) => selected.has(p.code) && !original.has(p.code));
  const removed = items.filter((p) => !selected.has(p.code) && original.has(p.code));
  const dirty = !!(added.length || removed.length || title.trim() !== (role?.title || ""));
  dirtyRef.current = dirty;
  const invalid = !title.trim() || !selected.size || !dirty || busy || loading;
  const individual = matches.filter((p) => !p.bulk).length;
  const filteredView = !!query.trim() || only || !!section;
  const staffNames = [...new Set(assignments.map((a) => a.member).filter(Boolean))];
  const branches = [...new Set(assignments.map((a) => a.hotel || "All branches"))];
  function resetView() {
    scroll.current?.scrollTo(0, 0);
    confirm(null);
    fail("");
  }
  function clearFilters() {
    find("");
    choose("");
    toggle(false);
    resetView();
  }
  function discard() {
    if (saving.current) return;
    if (!dirtyRef.current || window.confirm("Discard unsaved role changes?")) close();
  }
  useEffect(() => {
    const dialog = modal.current;
    dialog.showModal();
    if (!role) titleInput.current?.focus();
    const warn = (e) => {
      if (dirtyRef.current || saving.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    const pop = (e) => {
      if (!dirtyRef.current && !saving.current) return;
      if (!saving.current && window.confirm("Discard unsaved role changes?")) {
        close();
        return;
      }
      e.stopImmediatePropagation();
      window.history.pushState({}, "", url);
    };
    const url = window.location.href;
    window.addEventListener("beforeunload", warn);
    window.addEventListener("popstate", pop, true);
    return () => {
      dialog.close();
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("popstate", pop, true);
    };
  }, []);
  function plan(rows, add, scope) {
    const result = selectionPlan(rows, selected, add);
    if (result.changes.length) {
      confirm({ ...result, scope, add });
      fail("");
    }
  }
  function bulk(rows, scope, labels) {
    return labels.map((label, i) => (
      <button
        key={label}
        className="pe-link"
        disabled={!selectionPlan(rows, selected, !i).changes.length}
        onClick={() => plan(rows, !i, scope)}
      >
        {label}
      </button>
    ));
  }
  function changeView(next) {
    resetView();
    show(next);
    requestAnimationFrame(() => back.current?.focus());
  }
  async function save() {
    if (invalid || !review || saving.current) return;
    saving.current = true;
    wait(true);
    fail("");
    try {
      await mutate(staff ? "staff-role" : "role", {
        title: title.trim(),
        permissions: [...selected],
        ...(role && {
          id: role.id,
          expected_title: role.title,
          expected_assignment_revision: role.assignment_revision,
          expected_permissions: [...original],
        }),
      });
      dirtyRef.current = false;
      close();
    } catch (e) {
      fail(e.message || "Could not save. Your changes are still here.");
    } finally {
      saving.current = false;
      wait(false);
    }
  }
  const heading = review
    ? "Review changes"
    : role
      ? "Edit role"
      : staff
        ? "Create staff role"
        : "Create role";
  return (
    <dialog
      ref={modal}
      aria-labelledby="pe-heading"
      className="pe"
      onCancel={(e) => {
        e.preventDefault();
        if (pending) confirm(null);
        else if (review && !busy) changeView(false);
        else discard();
      }}
    >
      <div className="pe-frame">
        <header className="pe-head">
          <button
            ref={back}
            className="pe-back"
            onClick={review ? () => changeView(false) : discard}
            disabled={busy}
            aria-label={review ? "Back to editing" : "Back to roles"}
          >
            ←
          </button>
          <div>
            <small>Staff &amp; permissions · {hotelName}</small>
            <h1 id="pe-heading">{heading}</h1>
          </div>
          <span className="pe-total" aria-live="polite">
            {selected.size} of {items.length} selected
          </span>
        </header>
        <div ref={scroll} className="pe-body">
          {review ? (
            <div className="pe-review">
              <h2>{title.trim()}</h2>
              {role && title.trim() !== role.title && <p>Previous name: {role.title}</p>}
              <p>
                {role
                  ? impact + " This change applies across all branches where the role is assigned."
                  : "No staff will be assigned when you create this role."}
              </p>
              {staffNames.length > 0 && (
                <details>
                  <summary>View staff and branches</summary>
                  <p>{staffNames.join(", ")}</p>
                  <p>{branches.join(", ")}</p>
                </details>
              )}
              {dependencies}
              <div className="pe-pair">
                <ChangeList title="Added" items={added} />
                <ChangeList title="Removed" items={removed} />
              </div>
              <p>{permissionCount(selected.size - added.length)} unchanged</p>
            </div>
          ) : (
            <>
              <div className="pe-tools">
                <label>
                  Role name
                  <input
                    ref={titleInput}
                    value={title}
                    maxLength={staff ? 80 : undefined}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Front desk"
                  />
                </label>
                <label>
                  Find permissions
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => {
                      find(e.target.value);
                      choose("");
                      resetView();
                    }}
                    placeholder="Search by task, page or code"
                  />
                </label>
                <label className="pe-only">
                  <input
                    type="checkbox"
                    checked={only}
                    onChange={(e) => {
                      toggle(e.target.checked);
                      choose("");
                      resetView();
                    }}
                  />
                  Show selected only
                </label>
              </div>
              {role && (
                <p className="pe-impact">{impact} Changes apply to everyone with this role.</p>
              )}
              {dependencies}
              <div className="pe-layout">
                <div className="pe-sections" role="group" aria-label="Permission sections">
                  {["", ...groups].map((name) => {
                    const rows = filtered.filter((p) => !name || p.section === name);
                    if (name && !rows.length) return null;
                    return (
                      <button
                        key={name}
                        aria-pressed={name === section}
                        onClick={() => {
                          choose(name);
                          resetView();
                        }}
                      >
                        {name || "All permissions"}{" "}
                        <span>
                          {rows.filter((p) => selected.has(p.code)).length}/{rows.length}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="pe-groups">
                  <div className="pe-bulk">
                    {bulk(
                      matches,
                      filteredView ? "Filtered results" : "All sections",
                      filteredView
                        ? ["Select results", "Clear results"]
                        : ["Select all", "Clear all"],
                    )}
                    <span>
                      {matches.length} shown · {individual} excluded from bulk changes
                    </span>
                  </div>
                  {!matches.length && (
                    <div className="pe-empty">
                      No matching permissions.{" "}
                      <button className="pe-link" onClick={clearFilters}>
                        Reset filters
                      </button>
                    </div>
                  )}
                  {groups.map((name) => {
                    const rows = matches.filter((p) => p.section === name);
                    if (!rows.length) return null;
                    return (
                      <section key={name} className="pe-group">
                        <div className="pe-group-title">
                          <SectionCheck rows={rows} selected={selected} plan={plan} title={name} />
                          <h2>{name}</h2>
                          <small>
                            {rows.filter((p) => selected.has(p.code)).length}/{rows.length}
                          </small>
                          <div>
                            {rows.some((p) => p.bulk) ? (
                              bulk(rows, name, ["Select section", "Clear section"])
                            ) : (
                              <small>Select individually</small>
                            )}
                          </div>
                        </div>
                        {rows.map((p) => (
                          <label key={p.code} className="pe-choice">
                            <input
                              type="checkbox"
                              aria-label={p.label}
                              checked={selected.has(p.code)}
                              disabled={p.locked}
                              onChange={(e) => {
                                select(applySelection(selected, [p], e.target.checked));
                                fail("");
                              }}
                            />
                            <span>
                              {p.label}
                              {p.hint && <small>{p.hint}</small>}
                            </span>
                            {!p.bulk && (
                              <span className="pe-tag">{p.locked ? "Locked" : "Individual"}</span>
                            )}
                          </label>
                        ))}
                      </section>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>
        {error && (
          <div className="pe-error" role="alert">
            {error}
          </div>
        )}
        <footer className="pe-foot">
          <div className="pe-summary" role="status">
            {!title.trim()
              ? "Enter a role name"
              : !selected.size
                ? "Select at least one permission"
                : added.length + " added · " + removed.length + " removed"}
          </div>
          {!review && (
            <button
              className="pe-link"
              disabled={!dirty}
              onClick={() => {
                select(new Set(original));
                setTitle(role?.title || "");
                clearFilters();
              }}
            >
              Undo changes
            </button>
          )}
          <Button
            kind="secondary"
            disabled={busy}
            onClick={review ? () => changeView(false) : discard}
          >
            {review ? "Back to editing" : "Cancel"}
          </Button>
          {review ? (
            <Button disabled={invalid} onClick={save}>
              {busy ? "Saving…" : "Save role"}
            </Button>
          ) : (
            <Button disabled={invalid} onClick={() => changeView(true)}>
              Review changes
            </Button>
          )}
        </footer>
      </div>
      {pending && (
        <BulkReview
          pending={pending}
          cancel={() => confirm(null)}
          apply={() => {
            select(applySelection(selected, pending.changes, pending.add));
            confirm(null);
          }}
        />
      )}
    </dialog>
  );
}

function BulkReview({ pending, cancel, apply }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="pe-confirm"
      aria-labelledby="bulk-heading"
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        cancel();
      }}
    >
      <small>{pending.scope}</small>
      <h2 id="bulk-heading">
        {pending.add ? "Select" : "Clear"} {permissionCount(pending.changes.length)}?
      </h2>
      <p>
        Only the listed permissions will change in this draft.{" "}
        {pending.skipped > 0 && (
          <>
            {pending.skipped} excluded. Locked permissions are preserved. Sensitive actions require
            individual selection.
          </>
        )}
      </p>
      <ul>
        {pending.changes.map((p) => (
          <li key={p.code}>{p.label}</li>
        ))}
      </ul>
      <div>
        <Button kind="secondary" onClick={cancel}>
          Cancel
        </Button>
        <Button onClick={apply}>Apply to draft</Button>
      </div>
    </dialog>
  );
}
