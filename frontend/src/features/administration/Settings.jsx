import React, { useState } from "react";
import { Button, PageHead, Panel, Pill, Table, fields } from "../../shared/ui";
import { AccountSecurity } from "../auth/AccountSecurity";
import { PermissionEditor } from "./PermissionEditor";
import { StaffHub, staffSections } from "./StaffHub";
import { SidebarEditor } from "./SidebarEditor";
import { BusinessModules } from "./BusinessModules";

export function settingsTabs(has, platform = false) {
  const sections = {
    Hotels: ["hotels.view", "hotels.update"],
    Modules: ["modules.view", "modules.manage"],
    Menus: ["menus.view", "menus.manage"],
    Security: [],
  };
  const tabs = Object.keys(sections).filter(
    (name) =>
      name === "Security" ||
      ((platform || name === "Hotels") &&
        (has("admin.manage") || sections[name].some((code) => has(code)))),
  );
  return staffSections(has, platform).length ? ["Staff & permissions", ...tabs] : tabs;
}

export function Settings({
  initialTab,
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
  const platform = context.mode === "platform_management";
  const tabs = settingsTabs(has, platform);
  const [dirty, setDirty] = useState(false);
  const [selectedTab, setTab] = useState(initialTab || "");
  const tab = tabs.includes(selectedTab) ? selectedTab : tabs[0];
  const d = config || {};
  const staffScope = d.staff_directory?.level;
  const hotels = d.hotels || [],
    permissions = d.permissions || [];
  const managedHotel = context?.mode === "platform_management" ? context.info?.hotel_id : null;
  const [editor, setEditor] = useState(null);
  const editRole = (role, impact, staff = false) => {
    if (!platform || !d.can_edit_roles) return;
    setEditor({ role, impact, staff, hotel: context.info.hotel_id });
  };
  return (
    <>
      {editor && platform && d.can_edit_roles && editor.hotel === context.info.hotel_id && (
        <PermissionEditor
          {...editor}
          split={context.finance?.split}
          mutate={mutate}
          loading={loading}
          close={() => setEditor(null)}
          hotelName={context.info.hotel}
          modules={d.modules}
          canBulk={(code) =>
            editor.staff ||
            context.mode === "platform_management" ||
            (!editor.role?.shared && has(code))
          }
          permissions={editor.staff ? d.staff_choices || [] : permissions}
          assignments={
            editor.role ? (d.assignments || []).filter((a) => a.role_id === editor.role.id) : []
          }
        />
      )}
      <PageHead
        eyebrow={
          staffScope === "owner"
            ? "MANAGING OWNER"
            : staffScope === "manager"
              ? "HOTEL MANAGER"
              : "HOTEL SETTINGS"
        }
        title="Administration"
        description={context.info.hotel}
      />
      <div className="tabs settings-tabs">
        {tabs.map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            onClick={() => {
              if (t === tab || (dirty && !window.confirm("Discard unsaved changes?"))) return;
              setDirty(false);
              setTab(t);
            }}
            className={tab === t ? "active" : ""}
          >
            {t === "Staff & permissions"
              ? platform
                ? "Access management"
                : "Staff management"
              : t}
          </button>
        ))}
      </div>
      {tab === "Staff & permissions" && (
        <StaffHub
          platform={platform}
          key={context.info.hotel_id}
          config={d}
          hotel={context.info.hotel_id}
          hotelName={context.info.hotel}
          {...{
            has,
            initialTab,
            open,
            action,
            ask,
            api,
            version,
            mutate,
            editRole,
            loading,
            dirty,
            setDirty,
          }}
        />
      )}
      {tab === "Modules" && (
        <BusinessModules
          modules={d.modules || []}
          manage={d.can_manage_modules}
          key={context.info.hotel_id}
          hotel={context.info}
          business={context.info.tenant}
          {...{ loading, mutate, ask }}
        />
      )}
      {tab === "Menus" && <SidebarEditor config={d} {...{ mutate, loading, setDirty }} />}

      {tab === "Hotels" && (
        <Panel
          title="Hotel properties"
          subtitle={`${context.info.currency} / ${context.info.timezone}. Only a platform administrator can add a hotel.`}
        >
          <Table
            compact
            rows={hotels}
            columns={[
              ["Hotel", "name"],
              ["Code", "code"],
              ["Business date", "business_date"],
              ["Tax %", (r) => r.tax_rate ?? "—"],
              ["Status", (r) => <Pill value={r.active ? "ACTIVE" : "INACTIVE"} />],
              [
                "Action",
                (r) => (
                  <div className="row-actions">
                    {(!managedHotel || managedHotel === r.id) &&
                      (has("hotels.update") || has("admin.manage")) && (
                        <Button
                          kind="secondary"
                          onClick={() =>
                            open(
                              "Edit hotel",
                              `Update display name for ${r.code}. Hotel code stays fixed.`,
                              fields(
                                ["name", "Hotel name"],
                                [
                                  "tax_rate",
                                  "Tax rate %",
                                  "number",
                                  undefined,
                                  true,
                                  { min: 0, max: 100, step: 0.01 },
                                ],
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
                    {(!managedHotel || managedHotel === r.id) &&
                      (has("hotels.deactivate") || has("admin.manage")) && (
                        <Button
                          kind="secondary"
                          onClick={async () => {
                            const next = !r.active;
                            const ok = ask
                              ? await ask(
                                  next ? "Reactivate hotel" : "Deactivate hotel",
                                  next
                                    ? `Reactivate ${r.name}?`
                                    : `Deactivate ${r.name}? Active stays or future bookings will block this.`,
                                )
                              : window.confirm(
                                  next ? `Reactivate ${r.name}?` : `Deactivate ${r.name}?`,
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
