import React, { useState } from "react";
import { Button, Icon, PageHead, Panel, Pill, Table, fields, opts } from "../../shared/ui";

export function Settings({ config, open, action, ask }) {
  const [tab, setTab] = useState("Modules");
  const d = config || {};
  const roles = d.roles || [],
    hotels = d.hotels || [],
    members = d.members || [],
    permissions = d.permissions || [];
  const editRole = (r) =>
    open(
      r ? "Edit role" : "Create role",
      "Permissions are enforced by the API, not only by menu visibility.",
      fields(["title", "Role title"]),
      {
        id: r?.id || "",
        title: r?.title || "",
        permissions: r?.permissions || [],
      },
      "role",
      "Save role",
      false,
      (data, update) => (
        <div className="wide permission-grid">
          {permissions.map((p) => (
            <label key={p.code}>
              <input
                type="checkbox"
                checked={(data.permissions || []).includes(p.code)}
                onChange={(e) =>
                  update(
                    "permissions",
                    e.target.checked
                      ? [...(data.permissions || []), p.code]
                      : (data.permissions || []).filter((x) => x !== p.code),
                  )
                }
              />
              <span>
                <b>{p.title}</b>
                <small>{p.code}</small>
              </span>
            </label>
          ))}
        </div>
      ),
    );
  return (
    <>
      <PageHead
        eyebrow="ADMINISTRATION"
        title="Workspace settings"
        description="Configure modules, navigation, roles and hotel-level access."
      />
      <div className="tabs settings-tabs">
        {["Modules", "Menus", "Roles", "Team & access", "Hotels"].map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={tab === t ? "active" : ""}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "Modules" && (
        <Panel
          title="Module registry"
          subtitle="Core modules are protected. Unimplemented modules cannot be enabled."
        >
          <div className="module-grid">
            {(d.modules || []).map((m) => (
              <article key={m.code} className="module-card">
                <div>
                  <span className="metric-icon">
                    <Icon name="settings" />
                  </span>
                  <span className="module-state">
                    {m.core
                      ? "Core"
                      : !m.ready
                        ? "Planned"
                        : m.enabled
                          ? "Enabled"
                          : "Disabled"}
                  </span>
                </div>
                <h3>{m.title}</h3>
                <p>{m.code}</p>
                <label className="toggle">
                  <input
                    type="checkbox"
                    checked={m.enabled}
                    disabled={m.core || !m.ready}
                    onChange={(e) =>
                      action("module", {
                        code: m.code,
                        enabled: e.target.checked,
                      })
                    }
                  />
                  <span /> {m.enabled ? "Enabled" : "Disabled"}
                </label>
              </article>
            ))}
          </div>
        </Panel>
      )}
      {tab === "Menus" && (
        <Panel
          title="Navigation configuration"
          subtitle="Rename, reorder and hide existing pages. This does not grant or revoke permissions."
        >
          <Table
            rows={d.menus || []}
            columns={[
              [
                "Menu",
                (r) => (
                  <div className="cell-stack">
                    <b>
                      {r.parent_code ? "↳ " : ""}
                      {r.title}
                    </b>
                    <small>{r.code}</small>
                  </div>
                ),
              ],
              ["Route", "route"],
              ["Order", "sort_order"],
              ["Visibility", (r) => (r.visible ? "Visible" : "Hidden")],
              [
                "Action",
                (r) => (
                  <Button
                    kind="secondary"
                    onClick={() =>
                      open(
                        "Edit menu",
                        "Changes apply to the tenant navigation.",
                        fields(
                          ["title", "Display title"],
                          ["sort_order", "Display order", "number"],
                        ),
                        { ...r },
                        "menu",
                        "Save menu",
                        false,
                        (data, update) => (
                          <label className="wide check-label">
                            <input
                              type="checkbox"
                              checked={data.visible}
                              onChange={(e) =>
                                update("visible", e.target.checked)
                              }
                            />{" "}
                            Visible in sidebar
                          </label>
                        ),
                      )
                    }
                  >
                    Edit
                  </Button>
                ),
              ],
            ]}
          />
        </Panel>
      )}
      {tab === "Roles" && (
        <Panel
          title="Role definitions"
          subtitle="Reusable tenant roles with granular permissions."
          action={
            <Button icon="plus" onClick={() => editRole(null)}>
              Create role
            </Button>
          }
        >
          <Table
            rows={roles}
            columns={[
              ["Role", (r) => <b>{r.title}</b>],
              ["Permissions", (r) => r.permissions.length],
              ["Type", (r) => (r.system_role ? "Protected" : "Custom")],
              [
                "Action",
                (r) =>
                  !r.system_role ? (
                    <Button kind="secondary" onClick={() => editRole(r)}>
                      Edit
                    </Button>
                  ) : (
                    "Protected"
                  ),
              ],
            ]}
          />
        </Panel>
      )}
      {tab === "Team & access" && (
        <>
          <Panel
            title="Team members"
            subtitle="Create an account before assigning access."
            action={
              <Button
                icon="plus"
                onClick={() =>
                  open(
                    "New member",
                    "Register a new user identity for this tenant.",
                    fields(
                      ["name", "Full name"],
                      ["email", "Email", "email"],
                      ["password", "Temporary password", "password"],
                    ),
                    {},
                    "member",
                    "Create member",
                  )
                }
              >
                Add member
              </Button>
            }
          >
            <Table
              rows={members}
              columns={[
                ["Name", "name"],
                ["Email", "email"],
              ]}
            />
          </Panel>
          <Panel
            title="Role assignments"
            subtitle="An empty hotel scope means all hotels. Administrative permission requires tenant-wide scope."
            action={
              <Button
                icon="plus"
                onClick={() =>
                  open(
                    "Assign role",
                    "Select a user, role and hotel scope.",
                    fields(
                      ["user_id", "Member", "text", opts(members)],
                      ["role_id", "Role", "text", opts(roles, "title")],
                      [
                        "hotel_id",
                        "Hotel scope",
                        "text",
                        [
                          { value: "ALL", label: "All hotels" },
                          ...opts(hotels),
                        ],
                        false,
                      ],
                    ),
                    {},
                    "assignment",
                    "Assign role",
                  )
                }
              >
                Assign role
              </Button>
            }
          >
            <Table
              rows={d.assignments || []}
              columns={[
                ["Member", "member"],
                ["Role", "role"],
                ["Scope", "hotel"],
                [
                  "Action",
                  (r) => (
                    <button
                      className="text-btn"
                      onClick={async () => {
                        const ok = ask
                          ? await ask(
                              "Revoke assignment",
                              "Revoke this assignment? Protected owner roles cannot be revoked.",
                            )
                          : window.confirm(
                              "Revoke this assignment? Protected owner roles cannot be revoked.",
                            );
                        if (ok) action("revoke", { id: r.id });
                      }}
                    >
                      Revoke
                    </button>
                  ),
                ],
              ]}
            />
          </Panel>
        </>
      )}
      {tab === "Hotels" && (
        <Panel
          title="Hotel properties"
          subtitle="Each hotel maintains its own rooms, reservations and business date."
          action={
            <Button
              icon="plus"
              onClick={() =>
                open(
                  "Add hotel",
                  "Create a new property within the tenant.",
                  fields(["name", "Hotel name"], ["code", "Hotel code"]),
                  {},
                  "hotel",
                  "Create hotel",
                )
              }
            >
              Add hotel
            </Button>
          }
        >
          <Table
            rows={hotels}
            columns={[
              ["Hotel", "name"],
              ["Code", "code"],
              ["Business date", "business_date"],
              [
                "Status",
                (r) => <Pill value={r.active ? "ACTIVE" : "INACTIVE"} />,
              ],
            ]}
          />
        </Panel>
      )}
    </>
  );
}
