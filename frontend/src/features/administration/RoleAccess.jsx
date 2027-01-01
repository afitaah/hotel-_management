import React, { useState } from "react";
import { Button, Modal, Panel } from "../../shared/ui";
import { RoleSummary, permissionCount } from "./RoleTools";
import { isOwnerRole } from "./UserAccess";
import "./role-access.css";

const pageNames = {
  "dashboard.view": "Overview & reports",
  "expenses.view": "Expenses",
  "rooms.view": "Room board",
  "rates.view": "Special pricing",
  "guests.view": "Guests",
  "reservations.view": "Reservations & stay management",
  "folios.view": "Guest accounts",
  "housekeeping.view": "Housekeeping",
  "night_audit.view": "Night audit",
  "laundry.view": "Laundry",
};
const size = 8;
const difference = (left, right) => [...left].filter((id) => !right.has(id));
const search = (value, query) => value.toLowerCase().includes(query.trim().toLowerCase());

export function branchIndex(assignments, hotel) {
  const byRole = new Map(),
    byMember = new Map();
  for (const a of assignments) {
    if (a.hotel_id && a.hotel_id !== hotel) continue;
    if (!byRole.has(a.role_id)) byRole.set(a.role_id, new Map());
    if (!byMember.has(a.user_id)) byMember.set(a.user_id, []);
    // A local assignment cannot cancel a company-wide assignment, even if
    // the two records arrive in the other order.
    const roster = byRole.get(a.role_id);
    if (!roster.has(a.user_id) || !a.hotel_id) roster.set(a.user_id, a);
    byMember.get(a.user_id).push(a);
  }
  return { byRole, byMember };
}

export function roleSummary(config) {
  const members = new Map((config.members || []).map((m) => [m.id, m]));
  const groups = new Map();
  for (const a of config.assignments || []) {
    if (!groups.has(a.role_id)) groups.set(a.role_id, { users: new Set(), sites: new Set() });
    const g = groups.get(a.role_id);
    g.users.add(a.user_id);
    g.sites.add(a.hotel_id || "");
  }
  return new Map(
    (config.roles || []).map((r) => {
      const { users, sites } = groups.get(r.id) || { users: new Set(), sites: new Set() };
      const active = [...users].filter(
        (id) => members.get(id)?.active && members.get(id)?.account_active !== false,
      ).length;
      const complete = config.all_branch_assignments && config.can_view_assignments;
      const source = r.system_role
        ? "Protected"
        : r.code?.startsWith("STAFF_CUSTOM_") || !r.code
          ? "Custom role"
          : r.code.startsWith("STAFF_")
            ? "Staff role"
            : "Standard role";
      const visibility = complete ? "" : " Other branches may also use this role.";
      const status =
        users.size && [...users].every((id) => members.has(id)) ? " (" + active + " active)" : "";
      const coverage = sites.has("")
        ? "All branches"
        : sites.size + " " + (sites.size === 1 ? "branch" : "branches");
      const message = !config.can_view_assignments
        ? "Staff counts are unavailable."
        : users.size
          ? users.size + " assigned" + status + " · " + coverage + "." + visibility
          : complete
            ? "No staff are assigned to this role."
            : "No assignments visible here." + visibility;
      return [r.id, { source, message }];
    }),
  );
}

export function RoleAccess({
  initialRole = "",
  config,
  hotel,
  hotelName,
  has,
  mutate,
  editRole,
  loading,
  dirty,
  setDirty,
}) {
  const [query, find] = useState("");
  const [id, select] = useState(initialRole);
  const [expanded, expand] = useState(false);
  const roles = [...(config.roles || [])].sort(
    (a, b) => Number(!!isOwnerRole(b)) - Number(!!isOwnerRole(a)),
  );
  const index = branchIndex(config.assignments || [], hotel);
  const role = id
    ? roles.find((r) => r.id === id)
    : roles.find((r) => !r.system_role && index.byRole.has(r.id)) ||
      roles.find((r) => !r.system_role) ||
      roles[0];
  const matches = roles.filter((r) => search(r.title, query));
  const canView = config.can_view_assignments;
  const counts = roleSummary(config);
  const impact = role ? counts.get(role.id) : null;
  const create = has("roles.create") && (
    <Button icon="plus" disabled={dirty} onClick={() => editRole(null)}>
      Create role
    </Button>
  );
  function choose(r) {
    if (
      r.id !== role?.id &&
      dirty &&
      !window.confirm("Discard pending changes to " + (role?.title || "this role") + "?")
    )
      return;
    if (r.id !== role?.id) setDirty(false);
    select(r.id);
    expand(false);
  }
  return (
    <div className="role-board">
      <div className="rb-mobile">
        <Button kind="secondary" onClick={() => expand(!expanded)}>
          {expanded ? "Close roles" : "Find role"}
        </Button>
        {create}
      </div>
      <aside className={expanded ? "rb-open" : ""}>
        <strong>Roles · {roles.length}</strong>
        {canView && <small>Counts show staff at this branch.</small>}
        <input
          type="search"
          aria-label="Search roles"
          placeholder="Search roles"
          value={query}
          onChange={(e) => find(e.target.value)}
        />
        <div className="rb-list">
          {matches.map((r) => (
            <button key={r.id} aria-pressed={r.id === role?.id} onClick={() => choose(r)}>
              <span>
                <span>{r.title}</span>
                <small>
                  {counts.get(r.id).source} · {permissionCount(r.permissions.length)}
                </small>
              </span>
              {canView && (
                <span className="hub-count" title="Assigned at this branch">
                  {index.byRole.get(r.id)?.size || 0}
                </span>
              )}
            </button>
          ))}
          {!matches.length && <p>No matching roles.</p>}
        </div>
        <div className="rb-create">{create}</div>
      </aside>
      {role ? (
        <RoleEditor
          key={role.id}
          {...{
            config,
            role,
            hotel,
            hotelName,
            has,
            mutate,
            editRole,
            index,
            loading,
            dirty,
            setDirty,
            impact,
          }}
        />
      ) : (
        <p>
          {loading
            ? "Loading roles…"
            : id
              ? "This role is no longer available. Choose a role from the list."
              : "Create a role to get started."}
        </p>
      )}
    </div>
  );
}

function RoleEditor({
  config,
  role,
  hotel,
  hotelName,
  has,
  mutate,
  editRole,
  index,
  loading,
  dirty,
  setDirty,
  impact,
}) {
  const [view, change] = useState(config.can_view_assignments ? "Assigned" : "Page access");
  const [query, find] = useState("");
  const [number, move] = useState(0);
  const [review, show] = useState(false);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [draft, set] = useState(null);
  const rows = index.byRole.get(role.id) || new Map();
  const local = (config.assignments || []).filter(
    (a) => a.role_id === role.id && a.hotel_id === hotel,
  );
  const snapshot = JSON.stringify([
    role.title,
    role.shared,
    [...role.permissions].sort(),
    local.map((a) => a.id).sort(),
    [...rows.values()]
      .filter((a) => !a.hotel_id)
      .map((a) => a.id)
      .sort(),
  ]);
  const stale = draft && draft.snapshot !== snapshot;
  const base = new Set(rows.keys());
  const selected = draft?.selected || base;
  const initial = new Set(role.permissions);
  const permissions = draft?.permissions || initial;
  const add = difference(selected, base),
    removed = difference(base, selected);
  const allow = difference(permissions, initial),
    deny = difference(initial, permissions);
  const touched = new Set([...add, ...removed]);
  const members = new Map((config.members || []).map((m) => [m.id, m]));
  for (const a of rows.values())
    if (!members.has(a.user_id)) members.set(a.user_id, { id: a.user_id, name: a.member });
  const active = (m) => m.active && m.account_active !== false;
  const canAdd =
    !role.system_role && has("roles.view") && has("roles.assign") && has("members.view");
  const canRemove = !role.system_role && has("roles.view") && has("roles.revoke");
  const canEdit = !role.system_role && config.can_edit_roles && has("roles.update");
  const canPages = canEdit && has("roles.view") && !role.shared && config.can_view_assignments;
  const tabs = [
    ...(config.can_view_assignments ? ["Assigned"] : []),
    ...(canAdd ? ["Add people"] : []),
    ...(canAdd || canRemove ? ["Changes"] : []),
    "Page access",
  ];
  const adding = view === "Add people";
  const filtering = view === "Changes";
  const matches = [...members.values()].filter(
    (m) =>
      (adding ? active(m) && !base.has(m.id) : filtering ? touched.has(m.id) : base.has(m.id)) &&
      search([m.name, m.email, m.id].join(" "), query),
  );
  const count = Math.max(1, Math.ceil(matches.length / size));
  const page = Math.min(number, count - 1);
  const visible = matches.slice(page * size, page * size + size);
  const enabled = (m) =>
    base.has(m.id) ? canRemove && !!rows.get(m.id).hotel_id : canAdd && active(m);
  const eligible = visible.filter(enabled);
  const remaining = eligible.filter((m) => selected.has(m.id) !== adding);
  function switchTo(tab) {
    change(tab);
    find("");
    move(0);
  }
  function update(ids, value, isPage = false) {
    const next = { snapshot, selected: new Set(selected), permissions: new Set(permissions) };
    const target = isPage ? next.permissions : next.selected;
    for (const key of ids) value ? target.add(key) : target.delete(key);
    const changed =
      difference(next.selected, base).length ||
      difference(base, next.selected).length ||
      difference(next.permissions, initial).length ||
      difference(initial, next.permissions).length;
    set(changed ? next : null);
    setDirty(Boolean(changed));
    fail("");
  }
  function reset() {
    set(null);
    setDirty(false);
    fail("");
    show(false);
    switchTo(config.can_view_assignments ? "Assigned" : "Page access");
  }
  async function save() {
    if (busy || stale || !dirty) return;
    wait(true);
    fail("");
    try {
      await mutate("role-access", {
        hotel_id: hotel,
        role_id: role.id,
        title: role.title,
        add,
        remove: removed.map((id) => rows.get(id).id),
        allow,
        deny,
        expected_assignments: local.map((a) => a.id),
        expected_permissions: role.permissions,
      });
      reset();
    } catch (err) {
      fail(err.message);
    } finally {
      wait(false);
    }
  }
  const identify = (id) => {
    const m = members.get(id);
    return m ? m.name + " · " + (m.email || id) : id;
  };
  const pages = Object.keys(pageNames).filter((code) =>
    config.permissions.some((p) => p.code === code),
  );
  const changedPages = allow.length + deny.length;
  return (
    <Panel
      title={role.title}
      subtitle={[
        hotelName,
        config.can_view_assignments && selected.size + " assigned here",
        role.system_role && "Protected",
      ]
        .filter(Boolean)
        .join(" · ")}
      action={
        canEdit && (
          <Button kind="secondary" disabled={dirty} onClick={() => editRole(role, impact.message)}>
            Edit role
          </Button>
        )
      }
    >
      <div className="rb-content">
        <div className="hub-impact">
          <strong>
            {impact.source} · {permissionCount(role.permissions.length)}
          </strong>
          <span>{impact.message}</span>
        </div>
        {!role.system_role && !config.can_edit_roles && <p className="team-hint">Only a platform administrator can change this role’s name or permissions.</p>}
        {isOwnerRole(role) && (
          <p className="notice">
            Owners monitor the business. Managers handle daily operations at assigned branches. One
            person can have both roles. Authorized administrators manage ownership under Staff.
          </p>
        )}
        <div className="tabs">
          {tabs.map((tab) => (
            <button
              key={tab}
              className={tab === view ? "active" : ""}
              aria-pressed={tab === view}
              onClick={() => switchTo(tab)}
            >
              {tab}
              {tab === "Changes" && touched.size > 0 ? " (" + touched.size + ")" : ""}
            </button>
          ))}
        </div>
        {view === "Page access" ? (
          <>
            <p>
              {role.system_role
                ? "Protected role."
                : role.shared
                  ? "Shared role. Page changes would affect other branches. Use a separate role for this branch."
                  : canPages
                    ? "These view permissions apply to everyone with this role."
                    : "View permissions for this role."}{" "}
              Enabled services and menu settings also affect visibility.
            </p>
            {pages.map((code) => (
              <label key={code}>
                <input
                  type="checkbox"
                  checked={permissions.has(code)}
                  disabled={!canPages || stale || busy}
                  onChange={(e) => update([code], e.target.checked, true)}
                />
                {pageNames[code]}
              </label>
            ))}
            <RoleSummary
              role={{ ...role, permissions: [...permissions] }}
              permissions={config.permissions}
            />
          </>
        ) : (
          <>
            <input
              type="search"
              aria-label="Search team"
              placeholder="Search name, email or user ID"
              value={query}
              onChange={(e) => {
                find(e.target.value);
                move(0);
              }}
            />
            <div className="rb-row">
              <small>
                {matches.length
                  ? 1 + page * size + "–" + (page * size + visible.length) + " of " + matches.length
                  : "0 results"}
              </small>
              {!filtering && eligible.length > 0 && (
                <button
                  className="text-btn"
                  disabled={!!stale || busy}
                  onClick={() =>
                    update(
                      eligible.map((m) => m.id),
                      remaining.length ? adding : !adding,
                    )
                  }
                >
                  {remaining.length
                    ? (adding ? "Add " : "Remove ") + remaining.length + " on this page"
                    : "Undo page"}
                </button>
              )}
            </div>
            {!matches.length && (
              <p>
                {query
                  ? "No matching team members."
                  : filtering
                    ? "No pending team changes."
                    : adding
                      ? "No other active members. Add employees in Team."
                      : "No visible assignments for this hotel."}
              </p>
            )}
            {visible.map((m) => {
              const wide = rows.has(m.id) && !rows.get(m.id).hotel_id;
              const other = (index.byMember.get(m.id) || [])
                .filter((a) => a.role_id !== role.id)
                .map((a) => a.role);
              return (
                <label key={m.id}>
                  <input
                    type="checkbox"
                    checked={selected.has(m.id)}
                    disabled={!enabled(m) || !!stale || busy}
                    onChange={(e) => update([m.id], e.target.checked)}
                  />
                  <span>
                    <b>{m.name}</b>
                    <small>
                      {[
                        m.email,
                        wide && "All hotels",
                        m.active === false || m.account_active === false ? "Inactive" : "",
                        ...new Set(other),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </span>
                  {touched.has(m.id) && (
                    <strong>{selected.has(m.id) ? "Adding" : "Removing"}</strong>
                  )}
                </label>
              );
            })}
            {count > 1 && (
              <div className="rb-row">
                <Button kind="secondary" disabled={!page} onClick={() => move(page - 1)}>
                  Previous
                </Button>
                <small>
                  {page + 1} / {count}
                </small>
                <Button
                  kind="secondary"
                  disabled={page + 1 === count}
                  onClick={() => move(page + 1)}
                >
                  Next
                </Button>
              </div>
            )}
          </>
        )}
        {stale && (
          <p role="alert">Access changed. Discard your draft and review the new assignments.</p>
        )}
        {!permissions.size && dirty && <p role="alert">A role needs at least one permission.</p>}
        {dirty && (
          <div className="rb-row rb-footer">
            <b>{touched.size + changedPages} pending</b>
            <Button kind="secondary" disabled={busy} onClick={reset}>
              Discard
            </Button>
            <Button
              disabled={!!stale || !permissions.size || loading || busy}
              onClick={() => show(true)}
            >
              Review changes
            </Button>
          </div>
        )}
      </div>
      {review && (
        <Modal
          title="Review changes"
          subtitle={role.title + " · " + hotelName}
          close={() => !busy && show(false)}
        >
          <div className="modal-body">
            {[
              [add, "Add people"],
              [removed, "Remove people"],
              [allow, "Allow pages"],
              [deny, "Remove pages"],
            ].map(
              ([ids, title]) =>
                ids.length > 0 && (
                  <section key={title}>
                    <b>
                      {title} · {ids.length}
                    </b>
                    <ul>
                      {ids.map((id) => (
                        <li key={id}>{pageNames[id] || identify(id)}</li>
                      ))}
                    </ul>
                  </section>
                ),
            )}
            {changedPages > 0 && (
              <p>Page changes apply to all {selected.size} assigned people after saving.</p>
            )}
            {removed.length > 0 && (
              <p>
                Removing someone’s last role here can prevent them from signing in to this branch.
              </p>
            )}
            <p>Other roles, additional grants and billing access stay unchanged.</p>
            {stale && <p role="alert">Access changed. Close this review and discard the draft.</p>}
            {error && (
              <div className="error" role="alert">
                {error}
              </div>
            )}
          </div>
          <div className="modal-footer">
            <Button kind="secondary" disabled={busy} onClick={() => show(false)}>
              Back
            </Button>
            <Button disabled={busy || !!stale || loading} onClick={save}>
              {busy ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </Modal>
      )}
    </Panel>
  );
}
