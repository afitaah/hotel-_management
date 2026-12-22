# Phase 05 — Universal User Access Management

**Status: IMPLEMENTATION COMPLETE**  
**Branch:** `feature/tenant-administration-access`  
**Depends on:** Phase 03/04 RBAC and management setup

## Goal

Manage multiple Owners and managers, custom roles, users with several roles, and supplemental grants from User access. The page explains which role or grant provides each effective permission.

## Design choice

Roles are shared templates. Individual exceptions use `user_permission_grants` and record the grantor, scope, reason, version and revocation history.

## Implemented

### Database
- Apply `db/15-phase05-access-hardening.sql` to existing databases after the earlier migrations. `db/01-schema.sql` includes the same changes for fresh installations.
- One grant can be active for a member, permission and scope, including all hotels. The upgrade keeps the oldest active grant and records the duplicate rows as revoked with an upgrade reason.

### Backend
- A platform administrator with access-delegation authority configures the delegate, recipient, permission, scope and allowed action. A tenant delegate must hold the relevant capability and permission in the destination scope.
- Role assignments and revocations check every affected permission. A role edit checks each addition and removal for every assigned member and hotel.
- Hotel-scoped readers see current-hotel and all-hotel assignments. The access preview applies the workspace entry check and shows why stored grants are unavailable at the selected hotel.
- Grant revocation requires the current grant version and a reason. The record and audit log capture the change in the same transaction.
- The reset revokes the reviewed supplemental grants for one member at one exact scope. It checks permission to revoke each grant and records the actor, scope, reason, and before and after versions.
- Grant, revoke, and reset share a tenant lock. A change committed before the reset invalidates its reviewed grant list. A write that acquires the lock after the reset uses the resulting grant state.
- Membership activation and deactivation require business-wide authority. Platform access administrators can reactivate members who hold a protected Owner role.
- Membership status, Owner role changes, and hotel deactivation share a tenant lock. The safeguard requires a remaining Owner who can enter an active hotel.
- Assignment and revocation audit records use the affected assignment's scope. An all-hotel assignment is recorded at business scope.
- Delegation writers hold the rule through commit. A rule removal waits for writers already using the rule. Effective permissions are resolved again on the next authorized API request.

### Frontend
- Settings → **User access** shows members, scoped role assignments, supplemental grants and effective permissions. Platform access administrators can add and remove delegation rules here.
- The grant revocation dialog asks for a reason and submits the displayed version. The role picker offers Owner to platform access administrators.
- The Additional grants section offers reset actions for hotel and business-wide grants. The confirmation lists the affected permissions and requires a reason.
- Team & access displays membership controls according to business-wide and protected Owner access rules.
- Reloading Settings in an active platform management session restores that workspace.

### Access regression coverage
- Scoped rate grants, a multi-role Finance and Supervisor user, and a second Owner assignment.
- Missing delegation and wrong scope, recipient or action. Role edits check every existing recipient.
- Duplicate all-hotel grants, stale revocations, and two concurrent revocations with one successful change.
- Sibling-hotel assignment visibility, attributed audit records, and the last active Owner safeguard.
- Membership status authorization, Owner access when a hotel closes, blocked workspace previews, and audit scope for business-wide and hotel-specific role changes.
- Scoped reset authorization, a stale grant list, concurrent resets, retained role access, and reset audit history.

## Test evidence

| Test / command | Result |
|---|---|
| `go test ./...` | PASS |
| `npm run build` | PASS |
| `python tests/regression.py access` | PASS against disposable PostgreSQL |
| `python tests/regression.py management` and `modules` | PASS against disposable PostgreSQL |
| Apply `db/15-phase05-access-hardening.sql` twice to legacy duplicate grants | PASS |
| Open Settings and submit the delegation and revocation dialogs in a browser | PASS with simulated API responses |
| Review and submit the hotel and business-wide reset dialogs in a browser | PASS with simulated API responses |

