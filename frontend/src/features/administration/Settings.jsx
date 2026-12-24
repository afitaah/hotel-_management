import React, { useState } from "react";
import {
  Button,
  Icon,
  PageHead,
  Panel,
  Pill,
  Table,
  fields,
} from "../../shared/ui";
import { AccountSecurity } from "../auth/AccountSecurity";
import { PermissionEditor, RoleSummary } from "./RoleTools";
import { UserAccess } from "./UserAccess";

function MenuTranslations({ entries, onChange }) {
  const change = (index, key, value) =>
    onChange(entries.map((entry, i) => (i === index ? { ...entry, [key]: value } : entry)));
  return (
    <div className="wide form-grid">
      <h3 className="wide">Translated menu titles</h3>
      {entries.map((entry, index) => (
        <React.Fragment key={index}>
          <label className="field">
            <span>Language tag</span>
            <input required placeholder="Language code" value={entry.locale} onChange={(e) => change(index, "locale", e.target.value)} />
          </label>
          <label className="field">
            <span>Translated title</span>
            <input required value={entry.title} onChange={(e) => change(index, "title", e.target.value)} />
          </label>
          <div className="wide">
            <Button kind="secondary" onClick={() => onChange(entries.filter((_, i) => i !== index))}>
              Remove translation
            </Button>
          </div>
        </React.Fragment>
      ))}
      <div className="wide">
        <Button kind="secondary" onClick={() => onChange([...entries, { locale: "", title: "" }])}>
          Add translation
        </Button>
      </div>
    </div>
  );
}

export function settingsTabs(has) {
  const sections = {
    Team: ["members.view", "members.create", "roles.assign", "roles.revoke"],
    Roles: ["roles.view", "roles.create", "roles.update"],
    Hotels: ["hotels.view", "hotels.create", "hotels.update"],
    Modules: ["modules.view", "modules.manage"],
    Menus: ["menus.view", "menus.manage"],
    Security: [],
  };
  return Object.keys(sections).filter(name =>
    name === "Security" || has("admin.manage") || sections[name].some(code => has(code)));
}

export function Settings({
  config,
  open,
  action,
  ask,
  session,
  has,
  api,
  context,
  version,
}) {
  const tabs = settingsTabs(has);
  const [roleSearch, setRoleSearch] = useState("");
  const [selectedTab, setTab] = useState("");
  const tab = tabs.includes(selectedTab) ? selectedTab : tabs[0];
  const d = config || {};
  const roles = d.roles || [],
    hotels = d.hotels || [],
    members = d.members || [],
    permissions = d.permissions || [];
  const managedHotel = context?.mode === "platform_management" ? context.info?.hotel_id : null;
  const editRole = (r) =>
    open(
      r ? "Edit role" : "Create role",
      r ? "Changes affect everyone assigned this role. Review the selected permissions before saving." : "Name the role and select at least one permission. Assign it from Team.",
      fields(["title", "Role title"]),
      {
        id: r?.id || "",
        title: r?.title || "",
        permissions: r?.permissions || [],
        _block_submit: !r?.permissions?.length,
      },
      "role",
      "Save role",
      false,
      (data, update) => <PermissionEditor {...{data, update, permissions}} modules={d.modules || []} />,
    );
  return (
    <>
      <PageHead
        eyebrow="ADMINISTRATION"
        title="Settings"
        description={context.info.hotel}
      />
      <div className="tabs settings-tabs">
        {tabs.map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            onClick={() => setTab(t)}
            className={tab === t ? "active" : ""}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "Team" && (
        <UserAccess
          key={context.info.hotel_id}
          hotelName={context.info.hotel}
          members={members}
          roles={roles}
          hotels={hotels}
          permissions={permissions}
          assignments={d.assignments || []}
          has={has}
          open={open}
          action={action}
          ask={ask}
          api={api}
          contextHotel={context?.info?.hotel_id || context?.hotel}
          version={version}
        />
      )}
      {tab === "Modules" && (
        <Panel
          title="Modules & Services"
          subtitle="To turn on a service, check that it is ready, included in your plan and has its required services enabled."
        >
          <Table compact
            rows={d.modules || []}
            columns={[
              ["Module", (r) => <b>{r.title}</b>],
              ["Status", r => r.core ? "Always on" : !r.ready ? "Planned" : !r.entitled ? "Outside plan" : r.enabled ? "Enabled" : "Disabled"],
              ["Requires", r => r.dependencies?.map(code => d.modules.find(m => m.code === code)?.title || code).join(", ") || "None"],
              [
                "Action",
                (r) =>
                  !r.core && r.ready && r.entitled && (
                    d.can_manage_modules && (
                      <label className="toggle">
                        <input
                          type="checkbox"
                          aria-label={"Enable " + r.title}
                          checked={!!r.enabled}
                          onChange={(e) =>
                            action("module", {
                              code: r.code,
                              enabled: e.target.checked,
                            })
                          }
                        />
                        <span /> {r.enabled ? "Enabled" : "Disabled"}
                      </label>
                    )
                  ),
              ],
            ]}
          />
        </Panel>
      )}
      {tab === "Menus" && (
        <Panel
          title="Menu management"
          subtitle="Change sidebar labels, order and visibility. Use Roles to change what staff can do."
        >
          <Table compact
            rows={[...(d.menus || [])].sort(
              (a, b) =>
                (a.sort_order || 0) - (b.sort_order || 0) ||
                String(a.code).localeCompare(String(b.code)),
            )}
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
              ["Icon", (r) => <Icon name={r.icon} />],
              ["Route", (r) => r.route || "—"],
              ["Order", "sort_order"],
              ["Visibility", (r) => (r.visible ? "Visible" : "Hidden")],
              [
                "Action",
                (r) =>
                  d.can_manage_menus && (
                    <div className="row-actions">
                      <Button
                        kind="secondary"
                        onClick={() =>
                          action("menu", {
                            code: r.code,
                            title: r.title,
                            sort_order: Math.max(0, (r.sort_order || 0) - 5),
                            visible: r.visible !== false,
                          })
                        }
                      >
                        Up
                      </Button>
                      <Button
                        kind="secondary"
                        onClick={() =>
                          action("menu", {
                            code: r.code,
                            title: r.title,
                            sort_order: (r.sort_order || 0) + 5,
                            visible: r.visible !== false,
                          })
                        }
                      >
                        Down
                      </Button>
                      <Button
                        kind="secondary"
                        onClick={() =>
                          open(
                            "Edit menu",
                            "Changes apply to this business navigation only.",
                            fields(
                              ["title", "Display title"],
                              ["sort_order", "Display order", "number"],
                              ...(r.route && r.code !== "ADMIN" ? [[
                                "parent_code", "Parent menu", "text", [
                                  { value: "REGISTRY_DEFAULT", label: "Registry default" },
                                  { value: "TOP_LEVEL", label: "Top level" },
                                  ...(d.menus || [])
                                    .filter((menu) => !menu.route && !menu.parent_code)
                                    .map((menu) => ({ value: menu.code, label: menu.title })),
                                ],
                              ]] : []),
                              ["icon", "Sidebar icon", "text", [
                                { value: "REGISTRY_DEFAULT", label: "Registry default" },
                                ...(d.menu_icons || []).map(({ icon }) => ({
                                  value: icon,
                                  label: icon.charAt(0).toUpperCase() + icon.slice(1),
                                })),
                              ]],
                            ),
                            {
                              ...r,
                              parent_code: r.code === "ADMIN" ? "TOP_LEVEL" : r.parent_setting,
                              icon: r.icon_override || "REGISTRY_DEFAULT",
                              translations: Object.entries(r.translations || {}).map(([locale, title]) => ({ locale, title })),
                              visible: r.visible !== false,
                            },
                            "menu",
                            "Save menu",
                            false,
                            (data, update) => (
                              <>
                                {r.code !== "ADMIN" && (
                                  <label className="wide check-label">
                                    <input
                                      type="checkbox"
                                      checked={data.visible}
                                      onChange={(e) => update("visible", e.target.checked)}
                                    />{" "}
                                    Visible in sidebar
                                  </label>
                                )}
                                <MenuTranslations entries={data.translations} onChange={(entries) => update("translations", entries)} />
                              </>
                            ),
                          )
                        }
                      >
                        Edit
                      </Button>
                    </div>
                  ),
              ],
            ]}
          />
        </Panel>
      )}
      {tab === "Roles" && (
        <Panel
          title="Role definitions"
          subtitle="A role groups permissions for a job. Choose a person in Team to assign one."
          action={
            has("roles.create") && (
              <Button icon="plus" onClick={() => editRole(null)}>
                Create role
              </Button>
            )
          }
        >
          <div className="team-tools">
            <input type="search" aria-label="Search roles" placeholder="Search roles" value={roleSearch}
              onChange={e=>setRoleSearch(e.target.value)} />
          </div>
          <Table compact
            rows={roles.filter(r=>r.title.toLowerCase().includes(roleSearch.trim().toLowerCase()))}
            columns={[
              ["Role", (r) => <b>{r.title}</b>],
              ["Permissions", (r) => <RoleSummary role={r} permissions={permissions} />],
              ["Type", (r) => (r.system_role ? "Protected" : "Custom")],
              [
                "Action",
                (r) =>
                  !r.system_role ? (
                    has("roles.update") && (
                      <Button kind="secondary" onClick={() => editRole(r)}>
                        Edit
                      </Button>
                    )
                  ) : (
                    "Protected"
                  ),
              ],
            ]}
          />
        </Panel>
      )}
      {tab === "Hotels" && (
        <Panel
          title="Hotel properties"
          subtitle={`${context.info.currency} / ${context.info.timezone}. Each hotel has its own rooms, reservations, tax rate and business date.`}
          action={
            (has("hotels.create") || has("admin.manage")) && (
              <Button
                icon="plus"
                onClick={() =>
                  open(
                    "Add hotel",
                    `Billing currency ${context.info.currency} / Local time ${context.info.timezone}. Its code cannot be changed later.`,
                    fields(["name", "Hotel name"], ["code", "Hotel code"],
                      ["tax_rate","Tax rate %","number",undefined,true,{min:0,max:100,step:0.01,placeholder:"Enter 0 if no tax applies"}]),
                    {},
                    "hotel",
                    "Create hotel",
                  )
                }
              >
                Add hotel
              </Button>
            )
          }
        >
          <Table compact
            rows={hotels}
            columns={[
              ["Hotel", "name"],
              ["Code", "code"],
              ["Business date", "business_date"],
              ["Tax %", (r) => r.tax_rate ?? "—"],
              [
                "Status",
                (r) => <Pill value={r.active ? "ACTIVE" : "INACTIVE"} />,
              ],
              [
                "Action",
                (r) => (
                  <div className="row-actions">
                    {(!managedHotel || managedHotel === r.id) && (has("hotels.update") || has("admin.manage")) && (
                      <Button
                        kind="secondary"
                        onClick={() =>
                          open(
                            "Edit hotel",
                            `Update display name for ${r.code}. Hotel code stays fixed.`,
                            fields(
                              ["name", "Hotel name"],
                              ["tax_rate", "Tax rate %", "number", undefined, true, {min:0, max:100, step:0.01}],
                            ),
                            {
                              id: r.id,
                              name: r.name,
                              tax_rate: r.tax_rate ?? 0,
                            },
                            "hotel",
                            "Save hotel",
                          )
                        }
                      >
                        Edit
                      </Button>
                    )}
                    {(!managedHotel || managedHotel === r.id) && (has("hotels.deactivate") || has("admin.manage")) && (
                      <Button
                        kind="secondary"
                        onClick={async () => {
                          const next = !r.active;
                          const ok = ask
                            ? await ask(
                                next
                                  ? "Reactivate hotel"
                                  : "Deactivate hotel",
                                next
                                  ? `Reactivate ${r.name}?`
                                  : `Deactivate ${r.name}? Active stays or future bookings will block this.`,
                              )
                            : window.confirm(
                                next
                                  ? `Reactivate ${r.name}?`
                                  : `Deactivate ${r.name}?`,
                              );
                          if (ok) action("hotel", { id: r.id, active: next });
                        }}
                      >
                        {r.active ? "Deactivate" : "Reactivate"}
                      </Button>
                    )}
                  </div>
                ),
              ],
            ]}
          />
        </Panel>
      )}
      {tab === "Security" && (
        <Panel
          title="Account security"
          subtitle="Change your password or enroll an authenticator app (TOTP) for sign-in."
        >
          <AccountSecurity session={session} />
        </Panel>
      )}
    </>
  );
}
