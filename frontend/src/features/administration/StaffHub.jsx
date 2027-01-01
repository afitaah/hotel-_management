import React, { useState } from "react";
import { permissionLabel } from "./permissionCatalog";
import { Button, Panel } from "../../shared/ui";
import { StaffDirectory } from "./StaffDirectory";
import { UserAccess } from "./UserAccess";
import { RoleAccess } from "./RoleAccess";
import "./staff-hub.css";

export function staffSections(has, platform = false) {
  if (!platform) return has("staff.manage") ? ["Directory", "Access history"] : [];
  return [
    has("members.view") && "Team",
    has("roles.view") && "Roles",
    has("audit.view") && "Access history",
  ].filter(Boolean);
}

const events = {
  role: "Role saved",
  "role-access": "Role access updated",
  member: "Staff account saved",
  assignment: "Role assigned",
  revoke: "Role removed",
  "team-roles": "Branch roles updated",
  "user-grant": "Permission granted",
  "user-grant-revoke": "Permission revoked",
  "user-grant-reset": "Extra permissions reset",
  "user-delegation": "Delegation updated",
  "staff-member": "Staff details updated",
  "staff-role": "Staff role created",
};

function RoleChanges({ row }) {
  const before = row.previous_permissions || [];
  const after = row.saved_permissions;
  if (!Array.isArray(after) || !Array.isArray(before)) return null;
  const added = after.filter((code) => !before.includes(code));
  const removed = before.filter((code) => !after.includes(code));
  if (!added.length && !removed.length) return null;
  return (
    <details>
      <summary>
        {added.length} added · {removed.length} removed
      </summary>
      {added.length > 0 && <p>Added — {added.map(permissionLabel).join(", ")}</p>}
      {removed.length > 0 && <p>Removed — {removed.map(permissionLabel).join(", ")}</p>}
    </details>
  );
}

function History({ config }) {
  const rows = config.access_history ?? config.staff_directory?.history ?? [];
  return (
    <Panel
      title="Access history"
      subtitle={
        config.access_history
          ? "Up to 100 recent changes within your audit access."
          : "Recent changes made in the staff directory."
      }
    >
      <div className="access-events">
        {!rows.length && <p>No access changes to show.</p>}
        {rows.map((row, i) => (
          <div key={i}>
            <div>
              <strong>
                {row.summary || events[row.action] || row.action}
                {row.role_title && " · " + row.role_title}
              </strong>
              <RoleChanges row={row} />
              <small>
                {[row.actor, row.hotel, row.result && row.result !== "success" ? row.result : ""]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            </div>
            <time dateTime={row.created_at}>{new Date(row.created_at).toLocaleString()}</time>
          </div>
        ))}
      </div>
    </Panel>
  );
}

export function StaffHub(props) {
  const { config, hotel, hotelName, has, initialTab, dirty, setDirty, loading, mutate } = props;
  const sections = staffSections(has, props.platform);
  const [location, setLocation] = useState({ page: initialTab });
  const current = sections.includes(location.page) ? location.page : sections[0];
  const directory = sections.includes("Directory");
  const staffTab = directory ? "Directory" : "Team";
  const tab = current === "Team" ? staffTab : current;
  function go(page, id = "") {
    if (!sections.includes(page) || (dirty && !window.confirm("Discard unsaved changes?"))) return;
    setDirty(false);
    setLocation({ page, id });
  }
  const roleLink = sections.includes("Roles") ? (id) => go("Roles", id) : null;
  const choices = sections.filter((t) => t !== "Team" || !directory);
  const roles = config.roles || [];
  return (
    <section className="staff-hub">
      <div className="hub-nav">
        <div className="hub-tabs" role="group" aria-label="Staff and permissions">
          {choices.map((t) => (
            <button key={t} aria-pressed={tab === t} onClick={() => go(t)}>
              {t === staffTab ? "Staff" : t}
            </button>
          ))}
        </div>
      </div>
      {current === "Access history" ? (
        <History config={config} />
      ) : current === "Team" ? (
        <UserAccess
          {...props}
          initialUser={location.id}
          contextHotel={hotel}
          members={config.members || []}
          roles={roles}
          assignments={config.assignments || []}
          permissions={config.permissions || []}
          hotels={config.hotels || []}
          onRole={roleLink}
        />
      ) : current === "Roles" && props.platform ? (
        <>
          {config.staff_choices && (
            <div className="staff-tools">
              <Button
                kind="secondary"
                disabled={dirty}
                onClick={() => props.editRole(null, "", true)}
              >
                Create approved staff role
              </Button>
              <small>
                Owners can assign these roles to staff. Only platform administrators can change
                their permissions.
              </small>
            </div>
          )}
          <RoleAccess {...props} initialRole={location.id} key={location.id || "list"} />
        </>
      ) : config.staff_directory ? (
        <StaffDirectory
          {...{ hotel, loading, mutate }}
          api={props.api}
          data={config.staff_directory}
        />
      ) : (
        <p role="status">
          {loading ? "Loading staff..." : "Staff details are unavailable at this branch."}
        </p>
      )}
    </section>
  );
}
