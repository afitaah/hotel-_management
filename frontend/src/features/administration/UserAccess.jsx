import { permissionLabel } from "./permissionCatalog";
import { AccessPreview } from "./AccessPreview.jsx";
import { TeamRoles } from "./TeamRoles";
import React, { useEffect, useMemo, useState } from "react";
import { RoleAssignment } from "./RoleTools";
import { Button, Panel, Pill, Table, fields, opts } from "../../shared/ui";

export const isOwnerRole = (role) =>
  role.system_role &&
  (role.code === "HOTEL_OWNER" || role.template_code === "HOTEL_OWNER");

export function UserAccess({
  initialUser = "", onRole,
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
  contextHotel: currentHotel,
  hotelName: currentName,
  mutate,dirty,setDirty,loading,
  version,
}) {
  const [createdEmail, setCreatedEmail] = useState("");
  const [filter, setFilter] = useState("Everyone");
  const [selected, setSelected] = useState(initialUser);
  const [detail, setDetail] = useState(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [hotelFilter,filterHotel]=useState("");
  const [roleFilter,filterRole]=useState("");
  const [branch,choose]=useState("");
  const [page,move]=useState(0);
  const [size,resize]=useState(25);
  const [revision,retry]=useState(0);
  const contextHotel=branch||currentHotel;
  const branches=hotels.filter(h=>h.active);
  if(!branches.some(h=>h.id===currentHotel))branches.unshift({id:currentHotel,name:currentName});
  const hotelName=branches.find(h=>h.id===contextHotel)?.name||currentName;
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
    filterHotel("");filterRole("");choose(currentHotel);move(0);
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
    return members.map(m=>{
      const links=byMember.get(m.id)||[];
      const status=!m.active||m.account_active===false?"Inactive":links.length?"Active":"No role";
      const candidates=links.filter(a=>(!roleFilter||a.role_id===roleFilter)&&(!hotelFilter||!a.hotel_id||hotelFilter===a.hotel_id));
      const byName=[m.name,m.email].some(v=>v?.toLowerCase().includes(needle));
      const matchingHotels=branches.filter(h=>candidates.some(a=>(!a.hotel_id||a.hotel_id===h.id)&&
        (byName||h.name.toLowerCase().includes(needle)||a.role.toLowerCase().includes(needle))));
      const match=byName||matchingHotels.length||candidates.some(a=>a.hotel?.toLowerCase().includes(needle));
      const destination=hotelFilter||(matchingHotels.length===1?matchingHotels[0].id:currentHotel);
      return {...m,status,links,destination,visible:match&&(!(hotelFilter||roleFilter)||candidates.length)};
    }).filter(m=>m.visible&&(filter==="Everyone"||filter===m.status));
  }, [members,assignments,q,filter,hotelFilter,roleFilter,hotels,currentHotel,currentName]);
  const lastPage=Math.max(0,Math.ceil(memberRows.length/size)-1);
  const start=Math.min(page,lastPage)*size;
  const reload=()=>retry(n=>n+1);

  useEffect(() => {
    if (!selected || !api || !canView) return;
    let current = true;
    setErr("");
    api("user-access?user_id=" + encodeURIComponent(selected)+"&hotel_id="+encodeURIComponent(contextHotel))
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
  }, [api, canView, selected, version, contextHotel,revision]);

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

  const add = () => open("Add team member", "Use a temporary password with at least 8 characters (maximum 72 bytes). After saving, choose a role and hotel.",
    fields(["name","Full name"],["email","Email","email"],["password","Temporary password","password"]),
    {}, "member","Create member",false,undefined, data => setCreatedEmail(data.email.trim().toLowerCase()));
  const account = members.find(m => m.id === selected);
  const expected=r=>({expected_name:r.name,expected_active:r.active});
  const manageAccount = r => <>
    {has("members.update") && r.active && <Button kind="secondary" onClick={() => open(
      "Edit member",r.email,fields(["name","Full name"]),{id:r.id,name:r.name,...expected(r)},"member","Save member")}>Edit name</Button>}
    {r.can_change_status && <Button kind="secondary" onClick={async () => {
      const next = !r.active;
      const msg = next ? "Reactivate " + r.name + " and restore their existing assignments?"
        : "Deactivate " + r.name + " across this company? Access stops but assignments remain.";
      if (ask ? await ask(next ? "Reactivate member" : "Deactivate member",msg) : window.confirm(msg))
        action("member",{id:r.id,active:next,...expected(r)});
    }}>{r.active ? "Deactivate" : "Reactivate"}</Button>}
  </>;
  const directory=<Panel title="Staff access" subtitle="Choose a person to manage their roles and hotel access."
    action={!selected&&(has("members.create") || has("admin.manage")) && <Button icon="plus" onClick={add}>Add member</Button>}>
    <div className="team-tools team-directory">
      <input type="search" aria-label="Search team" placeholder="Search name, email, role or hotel" value={q} onChange={e=>{setQ(e.target.value);move(0)}} />
      <select aria-label="Filter by hotel" value={hotelFilter} onChange={e=>{filterHotel(e.target.value);move(0)}}>
        <option value="">All hotels</option>{branches.map(h=><option key={h.id} value={h.id}>{h.name}</option>)}
      </select>
      <select aria-label="Filter by role" value={roleFilter} onChange={e=>{filterRole(e.target.value);move(0)}}>
        <option value="">All roles</option>{[...new Map([...roles.map(r=>[r.id,r.title]),...assignments.map(a=>[a.role_id,a.role])])].map(([id,title])=><option key={id} value={id}>{title}</option>)}
      </select>
      <div className="tabs">{["Everyone","Active","No role","Inactive"].map(f =>
        <button key={f} aria-pressed={filter===f} className={filter===f?"active":""} onClick={()=>{setFilter(f);move(0)}}>{f}</button>)}</div>
    </div>
    {!memberRows.length && <div className="empty">No members match. <button className="text-btn" onClick={()=>{filterHotel("");filterRole("");setFilter("Everyone");setQ("");move(0)}}>Clear filters</button></div>}
    {memberRows.slice(start,start+size).map(m => <article className="team-person" aria-current={m.id===selected?"true":undefined} key={m.id}>
      <div><b>{m.name}</b> <Pill value={m.status.toUpperCase()} /><small>{m.email}</small></div>
      <div>{m.links.length ? [...new Set(m.links.map(a=>a.hotel_id))].map(id=>
        <div key={id||"all"}><small>{m.links.find(a=>a.hotel_id===id).hotel||"All hotels"}</small>
        {m.links.filter(a=>a.hotel_id===id).map(a=>onRole && roles.some(r=>r.id===a.role_id)
         ? <button type="button" className="staff-link" key={a.id} onClick={()=>onRole(a.role_id)}>{a.role}</button>
         : <strong key={a.id}>{a.role} </strong>)}</div>) :
        <small>No visible role</small>}</div>
      {canView ? <Button kind="secondary" onClick={()=>{
        if(dirty&&!window.confirm("Discard unsaved roles?"))return;
        setDirty(false);choose(m.destination);setDetail(null);setSelected(m.id);reload()
      }}>Manage access</Button> : manageAccount(m)}
    </article>)}
    <div className="team-tools team-directory">
      <small>{memberRows.length?start+1:0} - {Math.min(start+size,memberRows.length)} of {memberRows.length}</small>
      <select aria-label="Members per page" value={size} onChange={e=>{resize(+e.target.value);move(0)}}>
        {[25,50,100].map(n=><option key={n} value={n}>{n} per page</option>)}
      </select>
      <div className="row-actions"><Button kind="secondary" disabled={!start} onClick={()=>move(start/size-1)}>Previous</Button>
      <Button kind="secondary" disabled={page>=lastPage} onClick={()=>move(page+1)}>Next</Button></div>
    </div>
  </Panel>;
  if(!selected)return directory;
  const assign = (owner) => {
    const scopes = owner ? hotelScopes : hotelScopes.slice(0,1);
    const choices = assignableRoles.filter(r=>owner?isOwnerRole(r):!r.system_role);
    const title = owner?"Assign owner":"Assign across all hotels";
    open(title,detail.member.name + " - " + detail.member.email,[],
      {user_id:selected,hotel_id:owner?contextHotel:"ALL",role_id:"",_block_submit:true},
      "assignment",title,false,(data,update)=>
        <RoleAssignment {...{data,update,permissions}} roles={choices} hotels={scopes}
          assigned={detail.assignments || []} member={detail.member} />);
  };
  return (
    <div className="team-split">
    <aside className="team-roster">{directory}</aside>
    <div className="team-detail">
      <button className="text-btn" onClick={()=>{if(!dirty||window.confirm("Discard unsaved roles?")){setDirty(false);setSelected("")}}}>Back to team</button>
      <Panel title={account?.name || "Member access"} subtitle={account?.email}>
        <div className="team-tools team-directory">
          {detail&&<Pill value={detail.member.active?"ACTIVE":"INACTIVE"}/>}
          {branches.length>1&&<label>Hotel <select aria-label="Edit hotel access" disabled={dirty} value={contextHotel} onChange={e=>{setDetail(null);choose(e.target.value)}}>
          {branches.map(h=><option key={h.id} value={h.id}>{h.name}</option>)}</select></label>}
        </div>
        {err && <div className="error">{err} <button className="text-btn" onClick={reload}>Retry</button></div>}
        {!detail?.member && !err && (
          <div className="empty">{selected ? "Loading access…" : "No member selected."}</div>
        )}
        {detail?.member && (
          <>
            <AccessPreview key={detail.member.id+contextHotel} {...{detail,hotelName,dirty}}/>
            <TeamRoles key={contextHotel} {...{detail,roles,hotelName,mutate,setDirty,loading,reload}}/>
            {dirty&&<p className="team-hint">Save or discard role edits before switching hotels or changing the account.</p>}
            {!dirty&&account&&<details className="team-more" open={!detail.member.active}><summary>Account settings</summary>
              <p>Account status applies to every hotel. Deactivation preserves role assignments.</p>
              <div className="row-actions">{manageAccount(account)}</div>
            </details>}
            {detail.team_history&&<details className="team-more"><summary>Team role changes at {hotelName}</summary>
              <Table compact rows={detail.team_history} empty="No Team edits recorded here." columns={[
                ["Date",r=>new Date(r.created_at).toLocaleString()],["Changed by","actor"],["Added",r=>r.added.join(", ")],["Removed",r=>r.removed.join(", ")]
              ]}/></details>}
            {detail.workspace_block && <p className="team-hint">{detail.workspace_block}</p>}
            {!dirty&&<details className="team-more">
              <summary>Advanced assignments and ownership</summary>
              {detail.member.active&&canAssign&&<div className="row-actions">
                {detail.can_assign_all&&assignableRoles.some(r=>!r.system_role)&&
                  <Button kind="secondary" onClick={()=>assign(false)}>Assign across all hotels</Button>}
                {canManageDelegation&&assignableRoles.some(isOwnerRole)&&
                  <Button kind="secondary" onClick={()=>assign(true)}>Assign owner</Button>}
              </div>}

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
                    has("roles.revoke") && (r.hotel_id ? r.system_role : detail.can_revoke_all) &&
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
            </details>}
            {!dirty&&<details className="team-more">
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
            </details>}
            <details className="team-more"><summary>What this person can do at {hotelName} ({effectiveCodes.length})</summary>
            {dirty&&<p>Current access. Save your changes to refresh this list.</p>}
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
                  ["Permission", r=> permissionLabel(r.code)===r.code ? permissions.find(p=>p.code===r.code)?.title || r.code : permissionLabel(r.code)],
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
    </div></div>
  );
}
