import React, { useEffect, useMemo, useState } from "react";
import { RoleAssignment } from "./RoleTools";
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
  hotelName,
  version,
}) {
  const [createdEmail, setCreatedEmail] = useState("");
  const [filter, setFilter] = useState("Everyone");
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

  useEffect(() => {
    if (!createdEmail) return;
    const member = members.find(m => m.email.toLowerCase() === createdEmail);
    if (!member) return;
    setFilter("Everyone");
    setQ("");
    setCreatedEmail("");
    if (canView) {
      setDetail(null);
      setSelected(member.id);
    }
  }, [members,createdEmail,canView]);

  const memberRows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const byMember = new Map();
    for (const a of assignments) {
      if (!byMember.has(a.user_id)) byMember.set(a.user_id, []);
      byMember.get(a.user_id).push(a);
    }
    return members.map(m => ({...m, links:byMember.get(m.id) || []}))
      .filter(m => (filter === "Everyone" || (filter === "Inactive" ? !m.active : m.active && !m.links.length)) &&
        [m.name,m.email,...m.links.flatMap(a=>[a.role,a.hotel])].some(v=>v?.toLowerCase().includes(needle)));
  }, [members, assignments, q, filter]);

  useEffect(() => {
    if (!selected || !api || !canView) return;
    let current = true;
    setDetail(null);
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
        hotel_id: rule ? rule.hotel_id || "ALL" : contextHotel || "",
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
      { delegate_user_id: detail.member.id, hotel_id: contextHotel || "", action: "grant" },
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

  const add = () => open("Add team member", "Use a temporary password of 12 to 72 bytes. After saving, choose a role and hotel.",
    fields(["name","Full name"],["email","Email","email"],["password","Temporary password","password"]),
    {}, "member","Create member",false,undefined, data => setCreatedEmail(data.email.trim().toLowerCase()));
  const account = members.find(m => m.id === selected);
  const manageAccount = r => <>
    {has("members.update") && r.active && <Button kind="secondary" onClick={() => open(
      "Edit member",r.email,fields(["name","Full name"]),{id:r.id,name:r.name},"member","Save member")}>Edit name</Button>}
    {r.can_change_status && <Button kind="secondary" onClick={async () => {
      const next = !r.active;
      const msg = next ? "Reactivate " + r.name + " and restore their existing assignments?"
        : "Deactivate " + r.name + " across this company? Access stops but assignments remain.";
      if (ask ? await ask(next ? "Reactivate member" : "Deactivate member",msg) : window.confirm(msg))
        action("member",{id:r.id,active:next});
    }}>{r.active ? "Deactivate" : "Reactivate"}</Button>}
  </>;
  if (!selected) return <Panel title="Team" subtitle="Choose a person to manage their roles and hotel access."
    action={(has("members.create") || has("admin.manage")) && <Button icon="plus" onClick={add}>Add member</Button>}>
    <div className="team-tools">
      <input type="search" aria-label="Search team" placeholder="Search name, email, role or hotel" value={q} onChange={e=>setQ(e.target.value)} />
      <div className="tabs">{["Everyone","No role","Inactive"].map(f =>
        <button key={f} aria-pressed={filter===f} className={filter===f?"active":""} onClick={()=>setFilter(f)}>{f}</button>)}</div>
    </div>
    {!memberRows.length && <div className="empty">No team members match this view.</div>}
    {memberRows.map(m => <article className="team-person" key={m.id}>
      <div><b>{m.name}</b> <Pill value={m.active ? "ACTIVE" : "INACTIVE"} /><small>{m.email}</small></div>
      <div>{m.links.length ? m.links.map(a=><span key={a.id}>{a.role} at {a.hotel || "All hotels"}</span>) :
        <small>No visible role</small>}</div>
      {canView ? <Button kind="secondary" onClick={()=>{setDetail(null);setSelected(m.id);}}>Manage access</Button> : manageAccount(m)}
    </article>)}
  </Panel>;
  const assign = () => {
    const scopes = [...hotelScopes.slice(1),hotelScopes[0]];
    if (contextHotel && !scopes.some(h=>h.value===contextHotel)) scopes.unshift({value:contextHotel,label:hotelName});
    open("Assign role",detail.member.name + " - " + detail.member.email,[],
      {user_id:selected,hotel_id:contextHotel || "",role_id:"",_block_submit:true},
      "assignment","Assign role",false,(data,update)=>
        <RoleAssignment {...{data,update,permissions}} roles={assignableRoles} hotels={scopes}
          assigned={detail.assignments || []} member={detail.member} />);
  };
  return (
    <div className="team-detail">
      <button className="text-btn" onClick={()=>setSelected("")}>Back to team</button>
      <Panel title={account?.name || "Member access"} subtitle={account?.email}
        action={detail?.member.active && canAssign && assignableRoles.length > 0 &&
          <Button icon="plus" onClick={assign}>Assign role</Button>}>
        {err && <div className="error">{err}</div>}
        {!detail?.member && !err && (
          <div className="empty">{selected ? "Loading access…" : "No member selected."}</div>
        )}
        {detail?.member && (
          <>
            <div className="team-tools">
              <Pill value={detail.member.active ? "ACTIVE" : "INACTIVE"} />
              {account && manageAccount(account)}
            </div>
            {canAssign && detail.member.active && !assignableRoles.length &&
              <p className="team-hint">No assignable roles are available. Ask an administrator to create a role or check your access.</p>}
            {detail.workspace_block && <p className="team-hint">{detail.workspace_block}</p>}
            <h3 className="section-title">Assigned roles</h3>
            <Table compact
              empty="No roles assigned in this view." rows={detail.assignments || []}
              columns={[
                ["Role", "role"],
                ["Hotel", "hotel"],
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
            <details className="team-more">
              <summary>Advanced permissions and delegation</summary>
              {canManageDelegation && detail.member.active && <div className="row-actions">
                <Button kind="secondary" onClick={()=>openGrant()}>Grant permission</Button>
                <Button kind="secondary" onClick={openDelegation}>Allow delegation</Button>
              </div>}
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
            <Table compact
              rows={grants}
              columns={[
                ["Permission", "permission_code"],
                ["Hotel", "hotel"],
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
                <Table compact
                  rows={delegations}
                  columns={[
                    ["Recipient", "recipient"],
                    ["Permission", "permission_code"],
                    ["Hotel", "hotel"],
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
            </details>
            <details className="team-more"><summary>What this person can do at {hotelName} ({effectiveCodes.length})</summary>
            {!effectiveCodes.length ? (
              <div className="empty">{detail.workspace_block || "No effective permissions at this scope."}</div>
            ) : (
              <Table compact
                rows={[...effectiveCodes].sort().map((code) => ({
                  code,
                  sources: (effective[code] || [])
                    .map((s) => `${s.kind}: ${s.detail}`)
                    .join(" · "),
                }))}
                columns={[
                  ["Permission", r=> permissions.find(p=>p.code===r.code)?.title || r.code],
                  ["Sources", "sources"],
                ]}
              />
            )}
            </details>
            <details className="team-more"><summary>Preview menus and actions</summary>
            <p className="muted">
              Navigation and operation capability for this member. Preview does
              not sign in as them and cannot run their actions.
            </p>
            <Table compact
              rows={detail.preview_menus || []}
              columns={[
                ["Menu", "title"],
                ["Route", (r) => r.route || "—"],
                ["Status", "status"],
                ["Reason", "reason"],
              ]}
            />
            <Table compact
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
            </details>
          </>
        )}
      </Panel>
    </div>
  );
}
