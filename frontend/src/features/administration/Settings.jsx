import React, { useState } from "react";
import {
  Button,
  PageHead,
  Panel,
  Pill,
  Table,
  fields,
} from "../../shared/ui";
import { AccountSecurity } from "../auth/AccountSecurity";
import { PermissionEditor } from "./RoleTools";
import { RoleAccess } from "./RoleAccess";
import { UserAccess } from "./UserAccess";
import { SidebarEditor } from "./SidebarEditor";
import { BusinessModules } from "./BusinessModules";

export function settingsTabs(has) {
  const sections = {
    Roles: ["roles.view", "roles.create", "roles.update"],
    Team: ["members.view", "members.create", "roles.assign", "roles.revoke"],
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
  mutate,
  loading,
  ask,
  session,
  has,
  api,
  context,
  version,
}) {
  const tabs = settingsTabs(has);
  const [dirty,setDirty]=useState(false);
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
      r ? "Changes affect everyone assigned this role across all branches. Review the selected permissions before saving." : "Name the role and select its permissions. Use Add people to assign it.",
      fields(["title", "Role title"]),
      {
        id: r?.id || "",
        title: r?.title || "",
        permissions: r?.permissions || [],
        ...(r && {expected_title:r.title,expected_permissions:r.permissions}),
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
            onClick={() => {
              if(t===tab || (dirty && !window.confirm("Discard unsaved changes?")))return;
              setDirty(false);
              setTab(t);
            }}
            className={tab === t ? "active" : ""}
          >
            {t==="Roles"?"Roles & access":t}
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
      {tab === "Modules" && <BusinessModules modules={d.modules||[]} manage={d.can_manage_modules}
        key={context.info.hotel_id} hotel={context.info} business={context.info.tenant} {...{loading,mutate,ask}}/>}
      {tab === "Menus" && <SidebarEditor config={d} {...{mutate,loading,setDirty}}/>}
      {tab === "Roles" && <RoleAccess config={d} hotel={context.info.hotel_id} hotelName={context.info.hotel}
        {...{has,mutate,editRole,loading,dirty,setDirty}}/>}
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
