import React, { useState } from "react";
import { permissionLabel } from "./permissionCatalog";
import { Panel } from "../../shared/ui";
import { StaffDirectory } from "./StaffDirectory";
import { UserAccess } from "./UserAccess";
import { RoleAccess } from "./RoleAccess";
import "./staff-hub.css";

export function staffSections(has) {
  const simple = has("staff.manage");
  const admin = has("admin.manage");
  const advanced = !simple || admin || has("roles.create") || has("roles.update");
  const roles =
    advanced && (admin || has("roles.view") || has("roles.create") || has("roles.update"));
  const team =
    advanced &&
    (admin || ["members.view", "members.create", "roles.assign", "roles.revoke"].some(has));
  if (!simple && !roles && !team) return [];
  return [
    simple && "Directory",
    team && "Team",
    (roles || simple) && "Roles",
    (simple || has("audit.view")) && "Access history",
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

function RoleChanges({row}) {
  const before = row.previous_permissions || [];
  const after = row.saved_permissions;
  if (!Array.isArray(after) || !Array.isArray(before)) return null;
  const added=after.filter(code=>!before.includes(code));
  const removed=before.filter(code=>!after.includes(code));
  if (!added.length && !removed.length) return null;
  return <details>
    <summary>{added.length} added · {removed.length} removed</summary>
    {added.length>0 && <p>Added — {added.map(permissionLabel).join(", ")}</p>}
    {removed.length>0 && <p>Removed — {removed.map(permissionLabel).join(", ")}</p>}
  </details>;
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
              <strong>{row.summary || events[row.action] || row.action}{row.role_title && " · "+row.role_title}</strong>
              <RoleChanges row={row}/>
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
  const sections = staffSections(has);
  const [location, setLocation] = useState({ page: initialTab });
  const current = sections.includes(location.page) ? location.page : sections[0];
  const directory = sections.includes("Directory");
  const advancedRoles =
    !directory || has("admin.manage") || has("roles.create") || has("roles.update");
  const staffTab = directory ? "Directory" : "Team";
  const tab = current === "Team" ? staffTab : current;
  function go(page, id = "") {
    if (!sections.includes(page) || (dirty && !window.confirm("Discard unsaved changes?"))) return;
    setDirty(false);
    setLocation({ page, id });
  }
  const roleLink = sections.includes("Roles") ? (id) => go("Roles", id) : null;
  const teamLink = sections.includes("Team") ? (id) => go("Team", id) : null;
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
        {directory && teamLink && tab === staffTab && (
          <button
            className="text-btn"
            onClick={() => go(current === "Team" ? "Directory" : "Team")}
          >
            {current === "Team" ? "Back to staff" : "Manage assignments"}
          </button>
        )}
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
      ) : current === "Roles" && advancedRoles ? (
        <>
          <RoleAccess {...props} initialRole={location.id} key={location.id || "list"} />
          {directory && config.staff_directory && (
            <details className="hub-templates">
              <summary>Staff templates and custom roles</summary>
              <StaffDirectory
                {...{ hotel, mutate, loading }} onCreateRole={()=>props.editRole(null,"",true)}
                data={config.staff_directory}
                templatesOnly
              />
            </details>
          )}
        </>
      ) : config.staff_directory ? (
        <StaffDirectory
          {...{ hotel, loading, mutate }} onCreateRole={()=>props.editRole(null,"",true)}
          data={config.staff_directory}
          onRole={roleLink}
          onTeam={teamLink}
          onStaff={(id) => go("Directory", id)}
          roleFilter={current === "Directory" ? location.id : ""}
          key={current + ":" + location.id}
          roleId={current === "Roles" ? location.id : ""}
          showRoles={current === "Roles"}
        />
      ) : (
        <p role="status">
          {loading ? "Loading staff…" : "Staff details are unavailable at this branch."}
        </p>
      )}
    </section>
  );
}
