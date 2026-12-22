# Phase 03 — Granular RBAC and monitoring owner defaults

**Status: READY FOR REVIEW** (sign-off items closed)  
**Branch:** `feature/tenant-administration-access`  
**Depends on:** Phase 02 management context

## Goal

Split broad tenant capabilities into granular permissions. Newly provisioned hotel owners receive a **monitoring-only** template. Existing Owner roles keep equivalent access (no silent downgrade). Refunds are not implied by payment collection alone.

## Implemented

### Database
- Additive migration `db/07-phase03-granular-permissions.sql`
- Follow-up `db/09-phase03-rates-menu.sql` — Tariffs menu gated by `rates.view`
- Sign-off migration `db/13-phase03-signoff.sql` — `platform_capabilities` + Manager/Cashier/Housekeeping/Night Auditor templates
- Fresh-install sync in `db/01-schema.sql` / `db/02-demo.sql`
- Legacy `rooms.manage` / `audit.close` mapped onto equivalent granular codes (roles retain write access via the mapped permissions)

### Backend
- Operation registry remapped to granular / `anyOf`
- **Per-permission hotel scope:** `ScopeByPerm` records TenantWide vs hotel IDs per code; `PermissionCoversHotel` / `PermissionTenantWide` replace session-wide TenantWide expansion
- **`admin.manage` no longer overrides** other permission codes in scope helpers or role assign/edit destination ceilings (legacy ORs remain only on intentional hotel/member create gates)
- **Revoke hotel check:** `PostRevoke` loads assignment `hotel_id` and requires `roles.revoke` coverage for that hotel (or tenant-wide revoke)
- **Legacy write gates retired:** `POST:rooms` / `POST:room-types` / `POST:rates` no longer accept `rooms.manage`; night close requires `night_audit.close` (not `audit.close`)
- Monitoring default permissions for new owners
- Role create/update ceiling (no `platform.*`; cannot grant what actor lacks)
- **Assignment ceiling:** cannot assign a role whose permissions the actor does not hold; tenant-wide assignment requires business-wide authority; hotel target must be authorized
- Settings hotels/assignments filtered when property-scoped; hotel mutations use `PermissionCoversHotel`
- **Manage Business capability split:** `tenant_config.manage` vs `tenant_operations.manage` (plus enter/tenants/delegate/audit) via `platform_capabilities`
- Staff templates seeded on tenant create and for existing tenants via migration 13

### Frontend
- Action gates use granular permissions only (no `rooms.manage` / `audit.close` write fallbacks)
- Role create/edit buttons require `roles.create` / `roles.update` only (`admin.manage` alone does not show those actions)
- Hotel/member **create** still accepts legacy `admin.manage` where the API intentionally keeps that OR; member update/deactivate stay granular-only
- `/rates` Tariffs page + nav entry for `rates.view` without `rooms.view`

### Regression (`tests/regression.py`)
RBAC and management scenarios live here — not in `tests/smoke.py` (health only).

**`access` group**
- Monitoring owner write denials
- Property-scoped `hotels.view` sees one hotel; cross-hotel tax denied
- Business-wide `dashboard.view` does **not** expand hotel-scoped `hotels.update` to sibling hotels
- Hotel-scoped `roles.revoke` cannot revoke an assignment scoped to another hotel
- Assignment of elevated role denied; narrow role allowed; tenant-wide assign denied for property-scoped assigner
- Destination assignment ceiling: role permissions checked at the destination hotel
- Hotel-scoped `roles.update` cannot edit a role assigned at another hotel
- `admin.manage` alone cannot assign a role containing permissions the actor lacks
- Hotel Owners assign/revoke without a platform-issued delegation rule; non-owner delegates still need `user-delegation`
- Royal owner workflow + refund-related grant paths

**`management` group**
- Platform management setup + booking on new business
- Staff templates present on newly provisioned businesses
- Manage Business capability split (config vs operations)

## Review follow-ups addressed

| Issue | Fix |
|---|---|
| 1. Assignment exceeds authority | `PostAssignment` checks role permission ceiling + hotel/tenant-wide scope |
| 2. Hotels leak across properties | Settings hotel/assignment queries scoped; hotel mutations require per-permission hotel coverage |
| 3. New business setup path | Phase 04 management writes; `regression.py management` books via platform on new tenant |
| 4. Rates-only menu | `RATES` menu + `/rates` screen; `GET:room-types` allows `rates.view` |
| 5. Permissions expand across hotels | Scope each permission to the assignment/grant that granted it (`ScopeByPerm`) |
| 6. Revocation lacks hotel check | `PostRevoke` enforces `PermissionCoversHotel` / tenant-wide `roles.revoke` for the target assignment |
| 7. Legacy broad write gates | Registry + UI retired `rooms.manage` / `audit.close` as write authorizers after granular mapping |
| 8. Assignment destination ceiling | Every permission in the assigned role must cover the destination hotel (or be tenant-wide for business-wide assign) |
| 9. Role update impact | `PostRole` update requires `roles.update` (and each new permission) to cover every existing assignment scope |
| 10. Concurrent edit/assign race | Both paths `SELECT … FOR UPDATE` the role row before authorization checks |
| 11. `admin.manage` overrides granular checks | Removed from `PermissionTenantWide` / `PermissionCoversHotel` and role destination ceilings |
| 12. Single Manage Business bundle | Split into config vs operations platform capabilities |
| 13. Missing staff templates | Manager, Cashier, Housekeeping, Night Auditor seeded |

## Test evidence

| Test / command | What it covers | Result |
|---|---|---|
| `go test ./internal/access ./internal/roles ./internal/server` | Unit helpers and registry | PASS |
| `python tests/smoke.py` | Read-only `/api/health` only | PASS (health) |
| `python tests/regression.py access` | Monitoring owner, hotel scope, role ceilings, owner assign without platform delegation, grants | PASS |
| `python tests/regression.py management` | Manage Business caps, staff templates, platform setup/booking | PASS |

## Known limitations

- Existing broad owners not downgraded (Phase 08 / approved pilot)
- Permission catalog still lists legacy codes (`rooms.manage`, `audit.close`) for historical roles; they no longer authorize writes in the operation registry (README + live entrypoint document granular gates; legacy `backend/main.go` removed)
- Hotel code immutable after create
- Platform capability UI for assigning config vs ops bundles is not yet built (capabilities are stored and enforced; demo platform admin has the full set)

## Next phase

Phases 04–06 already implemented; see their reports under `docs/implementation/`. Await Phase 03 re-approval before continuing the program gate.
