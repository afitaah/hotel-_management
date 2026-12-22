# Phase 02 — Secure administrator management context

**Status: READY FOR REVIEW**  
**Branch:** `feature/tenant-administration-access`  
**Depends on:** Phase 01 baseline (local)

## Goal

Platform Administrators enter and exit a selected business/hotel workspace using their own identity. Phase 02 allows **allowlisted safe reads only**. No fake memberships. No unrestricted writes.

## Implemented

### Database
- Additive migration `db/06-phase02-management-context.sql` (`management_sessions`)
- Fresh-install support in `db/01-schema.sql`

### Backend
- Verified management session bound to platform actor + login session hash + tenant/hotel + reason + 2h expiry + revocation
- Platform ops: `POST business-detail`, `POST enter-workspace`, `POST exit-workspace`
- Tenant list includes `hotel_count` / `user_count`
- `access.ResolveRequest` + management allowlist:
  - Allowed: `GET context`, `dashboard`, `rooms`, `room-types`, `rates`, `available-rooms`
  - Denied: settings, guests, folios, writes, night audit, etc.
- RLS tenant context set before hotel visibility checks
- Audit actions: `management.enter`, `management.exit`

### Frontend
- Hotel Businesses list with Details / Manage Business
- Enter dialog: hotel selector + reason
- Management mode banner + Return to Platform Administration
- `X-Management-Session` header via shared API client
- Scope persistence for management context without membership

## Test evidence

| Test / command | Result |
|---|---|
| `go test ./...` | PASS |
| `npm run build` | PASS |
| Owner calls `enter-workspace` | 403 |
| Platform without management session calls `hms/dashboard` | 403 |
| Platform enter → context/rooms/dashboard | 200; `rooms.view` only |
| Platform management `settings` / `guests` / `POST rooms` | 403 |
| Wrong hotel header for session | 403 |
| Forged management token | 403 |
| Exit then reuse token | 403 |

## Known limitations (by design for Phase 02)

- Writes and most reads remain blocked until Phase 03/04 authorize them
- Platform capability table not yet split (legacy `platform_admin` flag still gates enter)
- Local `.env` demo password may drift from volume hashes; verification used a temporary SQL password reset for API checks only
- Step-up MFA for elevated management access deferred

## Next phase

Phase 03 implemented; see [phase-03-report.md](./phase-03-report.md).
