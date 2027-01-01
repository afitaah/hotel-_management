import React from "react";
import { SearchPicker } from "../../shared/SearchPicker";

export function permissionCount(count) {
  return count === 1 ? "1 permission" : count + " permissions";
}

export function RoleSummary({role, permissions}) {
  return <details className="role-summary">
    <summary>{permissionCount(role.permissions.length)}</summary>
    <ul>{role.permissions.map(code =>
      <li key={code}>{permissions.find(p => p.code === code)?.title || code}</li>)}</ul>
  </details>;
}

export function assignmentProblem(data, assigned) {
  if (!data.role_id || !data.hotel_id) return "Choose a role and a hotel.";
  if (assigned.some(a => a.role_id === data.role_id && (!a.hotel_id || a.hotel_id === data.hotel_id)))
    return "This person already has this role for the selected hotel or all hotels.";
  if (data.hotel_id === "ALL" && !data.confirmAll) return "Confirm access to all hotels.";
  return "";
}

export function RoleAssignment({data, update, member, roles, hotels, assigned, permissions}) {
  const role = roles.find(r=>r.id === data.role_id);
  const hotel = hotels.find(h=>h.value === data.hotel_id);
  function change(key, value) {
    const next = {...data,[key]:value};
    if (key !== "confirmAll") {
      next.confirmAll = false;
      update("confirmAll",false);
    }
    update(key,value);
    update("_block_submit",Boolean(assignmentProblem(next,assigned)));
  }
  const problem = assignmentProblem(data,assigned);
  return <div className="wide role-assignment">
    <SearchPicker label="Role" name="role_id" placeholder="Search roles" value={data.role_id}
      options={roles.map(r=>({value:r.id,label:r.title}))} onChange={change} />
    <SearchPicker label="Hotel" name="hotel_id" placeholder="Search hotels" value={data.hotel_id}
      options={hotels} onChange={change} />
    {role && hotel && <div className="notice">
      <b>{member.name}</b> will have the <b>{role.title}</b> role at <b>{hotel.label}</b>.
      <RoleSummary role={role} permissions={permissions} />
    </div>}
    {data.hotel_id === "ALL" && <label><input type="checkbox" checked={!!data.confirmAll}
      onChange={e=>change("confirmAll",e.target.checked)} /> I confirm access to every hotel in this company.</label>}
    {problem && <small role="status">{problem}</small>}
  </div>;
}
