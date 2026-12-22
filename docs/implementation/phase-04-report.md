# Phase 04 — Complete Business Management

**Status: READY FOR REVIEW** (four review blockers closed)  
**Branch:** `feature/tenant-administration-access`  
**Depends on:** Phase 03 granular RBAC

## Goal

Platform Administrators can configure and operate a selected business through the same frontend screens, acting as themselves via management session. No owner impersonation. Monitoring owners remain write-blocked by default.

## Implemented

### Database
- Additive migration `db/08-phase04-lifecycle.sql`: `room_types.active`, grants
- Follow-up `db/12-phase04-followups.sql`: `guests.hotel_id`, `memberships.display_name`, audit `hotel_id` / `mode` / `detail`
- Fresh-install sync in `db/01-schema.sql` / `db/02-demo.sql`

### Management mode
- Allowlist is **configuration + setup** (inventory, team, menus/modules, booking path)
- Default management permissions **exclude** `payments.refund`, `folios.reverse`, `night_audit.close` (and matching POST ops)
- Inactive hotels remain enterable so a property can be reactivated; **bookings and availability require an active hotel**
- Platform hotel picker lists inactive properties for recovery entry
- Mutations audit as `mgmt:{op}` with subject hotel, mode, and before/after detail

### Lifecycle APIs
- Hotels: create/rename/tax; deactivate blocked by stays, future bookings, or being the last active hotel; **hotel row locked** during lifecycle changes
- Rooms: restore blocked when room type is retired; booking requires active room **and** active type **and** active hotel; **room retire locks hotel**; **cannot move a room onto a retired type**
- Room types: create/edit/retire/restore (retire locks hotel)
- Members: create; rename updates tenant-local `display_name` only (shared `users.name` unchanged)
- Guests: hotel-scoped directory unless `guests.view` is business-wide; creates bind to current hotel; **updates require write coverage at the guest home hotel** (view-wide alone is not enough)

### Frontend
- Settings: hotel edit/deactivate, member edit/deactivate
- Rooms: edit/retire rooms and room types
- Platform enter copy for management configuration mode; inactive hotels selectable for reactivation

### Regression
- Management mode lacks refund/night-close; those POSTs denied
- Restore under retired type → 409; move room onto retired type → 409; last active hotel deactivate → 409
- Inactive hotel enterable; booking while inactive → 409; reactivate works
- Hotel-scoped guest list omits sibling-hotel guest; wide view + hotel write cannot edit sibling guest
- Member local rename visible in settings
- Platform booking setup path + monitoring owner still write-blocked

## Review follow-ups addressed

| Issue | Fix |
|---|---|
| 1. Platform access too broad | Narrowed `managementPerms` / allowlist; no refund, reverse, or night close by default |
| 2. Guest records exceed hotel scope | `guests.hotel_id` + hotel-filtered list unless tenant-wide `guests.view` |
| 3. Last active hotel lockout | Deactivate of last active hotel denied; inactive hotels enterable for recovery |
| 4. Restore/book under retired types | Restore checks type active; booking SQL requires `rt.active` |
| 5. Member edits and audit incomplete | Membership `display_name`; audit rows store hotel, mode, before/after detail |
| 6. Bookings on inactive hotels | Booking/availability/check-in require `hotels.active`; picker allows inactive entry |
| 7. Retirement races booking | `LockHotel` on hotel/room/type deactivate; room update rejects retired types |
| 8. Guest edit via wide view | Updates authorized with `PermissionCoversHotel(guests.create, homeHotel)` |
| 9. Audit hotel/before gaps | Subject hotel from mutated entity; structured before/after on hotel/room/guest/member |

## Test evidence

| Test / command | Result |
|---|---|
| `go test` (server, access, …) | PASS |
| `python tests/regression.py management` | PASS |
| `python tests/regression.py access` | PASS |

## Known limitations

- Hotel code remains immutable after create
- Default Manage Business is not a full financial-close capability set (by design); narrower platform support roles remain future work
- No bulk tariff import (Phase 07)

## Next phase

Phases 05–06 already implemented; see their reports. Await Phase 04 re-approval before continuing the program gate.
