import React, { useEffect, useMemo, useState } from "react";
import { Button, Panel, Pill, Table, fields, opts } from "../../shared/ui";

export const isOwnerRole = (role) =>
  role.system_role &&
  (role.code === "HOTEL_OWNER" || role.template_code === "HOTEL_OWNER");

export function UserAccess({
  members,
  roles,
  hotels,
  permissions,
  assignments,
  has,
  open,
  action,
  ask,
  api,
  contextHotel,
  version,
}) {
  const [selected, setSelected] = useState("");
  const [detail, setDetail] = useState(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const canAssign = has("roles.assign");
  const canView =
    has("members.view") ||
    has("roles.view") ||
    has("roles.assign") ||
    has("roles.revoke") ||
    has("admin.manage");

  const memberRows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (members || [])
      .filter(
        (m) =>
          !needle ||
          m.name?.toLowerCase().includes(needle) ||
          m.email?.toLowerCase().includes(needle),
      )
      .map((m) => {
        const asg = (assignments || []).filter((a) => a.user_id === m.id);
        return {
          ...m,
          role_labels: asg.map((a) => a.role).join(", ") || "—",
          scope_labels: [
            ...new Set(asg.map((a) => a.hotel || "All hotels")),
          ].join(", ") || "—",
        };
      });
  }, [members, assignments, q]);

  useEffect(() => {
    if (!selected || !api || !canView) return;
    let current = true;
    setErr("");
    api("user-access?user_id=" + encodeURIComponent(selected))
      .then((data) => {
        if (current) setDetail(data);
      })
      .catch((error) => {
        if (current) {
          setDetail(null);
          setErr(error.message);
        }
      });
    return () => {
      current = false;
    };
  }, [api, canView, selected, version]);

  if (!canView) {
    return (
      <Panel title="User access">
        <div className="empty">You do not have permission to view user access.</div>
      </Panel>
    );
  }

  const effectiveCodes = detail?.effective_codes || [];
  const effective = detail?.effective || {};
  const canManageDelegation = detail?.can_manage_delegation === true;
  const assignableRoles = (roles || []).filter(
    (role) => !role.system_role || (canManageDelegation && isOwnerRole(role)),
  );
  const allowed = detail?.allowed_delegations || [];
  const delegations = canManageDelegation ? detail?.delegations || [] : allowed;
  const grants = detail?.grants || [];
  const canRevokeGrant = (grant) =>
    has("roles.revoke") &&
    (canManageDelegation || allowed.some((rule) =>
      rule.action === "revoke" &&
      rule.permission_code === grant.permission_code &&
      (rule.hotel_id || "") === (grant.hotel_id || ""),
    ));
  const resetGroups = [
    grants.filter((grant) => grant.hotel_id),
    grants.filter((grant) => !grant.hotel_id),
  ].filter((group) => group.length > 0 && group.every(canRevokeGrant));
  const hotelScopes = [
    { value: "ALL", label: "All hotels" },
    ...opts((hotels || []).filter((hotel) => hotel.active)),
  ];
  const permissionOptions = (permissions || [])
    .filter((permission) => !permission.code.startsWith("platform."))
    .map((p) => ({ value: p.code, label: `${p.title} (${p.code})` }));
  const openGrant = (rule) => {
    const grantFields = rule
      ? fields(["reason", "Reason"])
      : fields(
          ["permission_code", "Permission", "text", permissionOptions],
          ["hotel_id", "Hotel scope", "text", hotelScopes],
          ["reason", "Reason"],
        );
    open(
      "Grant permission",
      rule
        ? `Grant ${rule.permission_code} at ${rule.hotel} to ${detail.member.name}.`
        : `Grant a supplemental permission to ${detail.member.name}.`,
      grantFields,
      {
        user_id: detail.member.id,
        hotel_id: rule ? rule.hotel_id || "ALL" : contextHotel || "ALL",
        permission_code: rule?.permission_code || "",
      },
      "user-grant",
      "Grant permission",
    );
  };
  const openDelegation = () =>
    open(
      "Allow delegation",
      `Choose the access ${detail.member.name} can grant or revoke for one recipient, including through roles.`,
      fields(
        [
          "recipient_user_id",
          "Recipient",
          "text",
          opts((members || []).filter((member) => member.active && member.id !== detail.member.id)),
        ],
        ["permission_code", "Permission", "text", permissionOptions],
        ["hotel_id", "Hotel scope", "text", hotelScopes],
        ["action", "Allowed action", "text", [
          { value: "grant", label: "Grant" },
          { value: "revoke", label: "Revoke" },
        ]],
        ["reason", "Reason"],
      ),
      { delegate_user_id: detail.member.id, hotel_id: contextHotel || "ALL", action: "grant" },
      "user-delegation",
      "Save delegation",
    );
  const openGrantReset = (group) => {
    const { hotel_id: hotelID, hotel } = group[0];
    const scope = hotelID ? `at ${hotel}` : "at business scope";
    open(
      "Reset supplemental grants",
      `Review the supplemental grants to revoke for ${detail.member.name} ${scope}.`,
      fields(["reason", "Reason"]),
      {
        user_id: detail.member.id,
        hotel_id: hotelID || "ALL",
        expected_versions: Object.fromEntries(group.map((grant) => [grant.id, grant.version])),
      },
      "user-grant-reset",
      "Reset grants",
      false,
      () => (
        <ul className="wide">
          {group.map((grant) => (
            <li key={grant.id}>
              {permissions?.find((permission) => permission.code === grant.permission_code)?.title || grant.permission_code}
            </li>
          ))}
        </ul>
      ),
    );
  };

  return (
    <div className="user-access-layout">
      <Panel
        title="Users"
        subtitle="Select a member to review roles, grants and effective access."
        action={
          <input
            className="search"
            placeholder="Search name or email"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        }
      >
        <Table
          rows={memberRows}
          columns={[
            [
              "Member",
              (r) => (
                <button
                  className="text-btn"
                  onClick={() => {
                    if (r.id !== selected) {
                      setDetail(null);
                      setSelected(r.id);
                    }
                  }}
                >
                  <b>{r.name}</b>
                  <div>
                    <small>{r.email}</small>
                  </div>
                </button>
              ),
            ],
            ["Roles", "role_labels"],
            ["Scope", "scope_labels"],
            [
              "Status",
              (r) => <Pill value={r.active ? "ACTIVE" : "INACTIVE"} />,
            ],
          ]}
        />
      </Panel>
      <Panel
        title={detail?.member?.name || "Access detail"}
        subtitle={
          detail?.member
            ? `${detail.member.email} · Effective at current hotel context`
            : "Choose a user from the list."
        }
        action={
          detail?.member && (canAssign || canManageDelegation) && (
            <div className="row-actions">
              {canAssign && assignableRoles.length > 0 && (
                <Button
                  kind="secondary"
                  onClick={() =>
                    open(
                      "Assign role",
                      `Assign a role to ${detail.member.name}.`,
                      fields(
                        ["role_id", "Role", "text", opts(assignableRoles, "title")],
                        ["hotel_id", "Hotel scope", "text", hotelScopes],
                      ),
                      { user_id: detail.member.id, hotel_id: contextHotel || "ALL" },
                      "assignment",
                      "Assign role",
                    )
                  }
                >
                  Assign role
                </Button>
              )}
              {canManageDelegation && (
                <>
                  <Button onClick={() => openGrant()}>Grant permission</Button>
                  <Button kind="secondary" onClick={openDelegation}>Allow delegation</Button>
                </>
              )}
            </div>
          )
        }
      >
        {err && <div className="error">{err}</div>}
        {!detail?.member && !err && (
          <div className="empty">{selected ? "Loading access…" : "No member selected."}</div>
        )}
        {detail?.member && (
          <>
            <h3 className="section-title">Role assignments</h3>
            <Table
              rows={detail.assignments || []}
              columns={[
                ["Role", "role"],
                ["Scope", "hotel"],
                [
                  "Type",
                  (r) => (r.system_role ? "Protected" : "Custom"),
                ],
                [
                  "Action",
                  (r) =>
                    has("roles.revoke") &&
                    (!r.system_role || (canManageDelegation && isOwnerRole(r))) && (
                      <button
                        className="text-btn"
                        onClick={async () => {
                          const ok = ask
                            ? await ask(
                                "Revoke assignment",
                                `Revoke ${r.role} (${r.hotel}) from ${detail.member.name}?`,
                              )
                            : window.confirm("Revoke this assignment?");
                          if (ok) await action("revoke", { id: r.id });
                        }}
                      >
                        Revoke
                      </button>
                    ),
                ],
              ]}
            />
            <div className="row-actions">
              <h3 className="section-title">Additional grants</h3>
              {resetGroups.map((group) => (
                <Button
                  key={group[0].hotel_id || "ALL"}
                  kind="secondary"
                  onClick={() => openGrantReset(group)}
                >
                  {group[0].hotel_id ? "Reset hotel grants" : "Reset business-wide grants"}
                </Button>
              ))}
            </div>
            <Table
              rows={grants}
              columns={[
                ["Permission", "permission_code"],
                ["Scope", "hotel"],
                ["Granted by", "granted_by"],
                ["Reason", "reason"],
                [
                  "Action",
                  (r) =>
                    canRevokeGrant(r) && (
                      <button
                        className="text-btn"
                        onClick={() =>
                          open(
                            "Revoke grant",
                            `Revoke ${r.permission_code} at ${r.hotel}?`,
                            fields(["reason", "Reason"]),
                            { id: r.id, expected_version: r.version },
                            "user-grant-revoke",
                            "Revoke grant",
                          )
                        }
                      >
                        Revoke
                      </button>
                    ),
                ],
              ]}
            />
            {(canManageDelegation || delegations.length > 0) && (
              <>
                <h3 className="section-title">Access delegation</h3>
                <Table
                  rows={delegations}
                  columns={[
                    ["Recipient", "recipient"],
                    ["Permission", "permission_code"],
                    ["Scope", "hotel"],
                    ["Allowed action", "action"],
                    [
                      "Action",
                      (rule) => canManageDelegation ? (
                        <button
                          className="text-btn"
                          onClick={() =>
                            open(
                              "Remove delegation",
                              `Remove this ${rule.action} authority for ${rule.permission_code}?`,
                              fields(["reason", "Reason"]),
                              { id: rule.id },
                              "user-delegation",
                              "Remove delegation",
                            )
                          }
                        >
                          Remove
                        </button>
                      ) : rule.action === "grant" && (
                        <button className="text-btn" onClick={() => openGrant(rule)}>
                          Grant
                        </button>
                      ),
                    ],
                  ]}
                />
              </>
            )}
            <h3 className="section-title">Effective access</h3>
            {!effectiveCodes.length ? (
              <div className="empty">{detail.workspace_block || "No effective permissions at this scope."}</div>
            ) : (
              <Table
                rows={[...effectiveCodes].sort().map((code) => ({
                  code,
                  sources: (effective[code] || [])
                    .map((s) => `${s.kind}: ${s.detail}`)
                    .join(" · "),
                }))}
                columns={[
                  ["Permission", "code"],
                  ["Sources", "sources"],
                ]}
              />
            )}
            <h3 className="section-title">Preview access (read only)</h3>
            <p className="muted">
              Navigation and operation capability for this member. Preview does
              not sign in as them and cannot run their actions.
            </p>
            <Table
              rows={detail.preview_menus || []}
              columns={[
                ["Menu", "title"],
                ["Route", (r) => r.route || "—"],
                ["Status", "status"],
                ["Reason", "reason"],
              ]}
            />
            <Table
              rows={detail.preview_ops || []}
              columns={[
                ["Operation", "operation"],
                ["Permission", "permission"],
                [
                  "Result",
                  (r) => (r.allowed ? "Allowed" : "Denied"),
                ],
                ["Reason", "reason"],
              ]}
            />
          </>
        )}
      </Panel>
    </div>
  );
}
