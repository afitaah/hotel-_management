# HotelHub — Phase 01 local baseline

**Status: Partial, ready for owner review.** Phase 02 has not started.

- **Branch:** `feature/tenant-administration-access`
- **Source checkpoint:** `40c0fd6` (clean before this report)
- **Archive comparison:** `0b2970b` predates the current migrations, per-night pricing, account recovery, branding and Windows startup scripts.
- **Scope:** Source and read-only native database review, plus tests against disposable data. No application, migration or existing database changes.

## What the current source does

The modular entry point is `backend/cmd/api`. The legacy root `backend/main.go` entry point was removed. See `backend/internal/server/operations.go` for the live operation registry.

| Finding | Evidence and implication |
| --- | --- |
| Platform management entry is absent | Tenant access still requires membership and a hotel assignment. The platform view is separate and does not confer tenant access. Phase 02 needs a distinct server-verified context and a read-only operation allowlist. [Scope resolution](../../backend/internal/access/queries.go) |
| Owners have broad access today | Provisioning and demo seeds grant the Owner role all registered permissions. Existing access must be inventoried before any approved downgrade. [Provisioning](../../backend/internal/platform/queries.go) · [Demo seed](../../db/02-demo.sql) |
| Protected roles can still be assigned | The assignment query does not exclude system roles. Role creation also lacks a delegation ceiling. Split broad permissions and enforce assignment and role-edit checks before delegating management. [Role queries](../../backend/internal/roles/queries.go) · [Role service](../../backend/internal/roles/service.go) |
| Several operations share broad gates | `admin.manage` covers bundled settings and administration. `rooms.manage` covers inventory, rates and room readiness. Payment collection also authorizes credit refunds, and the same permission gates reading and closing night audit. [Operation registry](../../backend/internal/server/operations.go) |
| Guest and audit reads are tenant-wide | A hotel-scoped management session cannot inherit these reads wholesale. The settings endpoint also returns bundled team, role and configuration data. [Guest queries](../../backend/internal/guests/queries.go) · [Audit queries](../../backend/internal/audit/queries.go) · [Settings queries](../../backend/internal/settings/queries.go) |
| Pricing is newer than the archive report | New bookings snapshot each night and nightly posting uses those snapshots. The dispatcher still has 38 operations, but reservation creation also checks `reservations.rate_override` in the service. Preserve existing snapshots and posted charges in the tariff work. [Reservation service](../../backend/internal/reservations/service.go) · [Nightly charges](../../backend/internal/billing/queries.go) |
| Configuration lifecycle is incomplete | Hotels can be added and tax settings updated. Hotel name/code edits and deactivation are absent. Rooms and types are insert-only and date rates use a one-date upsert. Module readiness and activation exist; entitlement is a separate capability still to implement. [Hotels](../../backend/internal/hotels/service.go) · [Rooms](../../backend/internal/rooms/queries.go) · [Modules](../../backend/internal/modules/queries.go) |

The current route map includes the platform list and the existing hotel operational and settings screens. The availability calendar is embedded in room/reservation flows. The proposed display terminology is **Hotel Businesses / Manage Business**, pending owner approval. [Route map](../../frontend/src/app/Workspace.jsx) · [Availability component](../../frontend/src/features/availability/AvailabilityCalendar.jsx)

## Verification evidence

| Check | Result |
| --- | --- |
| `go test ./...`; `go vet ./...`; `npm run build` | Passed locally. The prior archive cache failures do not reproduce with the available dependencies. |
| Compose configuration, fresh build, health and `python tests/smoke.py` | Passed on isolated PostgreSQL/Docker with generated disposable credentials. Existing tenant, booking, billing, housekeeping and night-audit regressions passed. |
| Disposable backup/restore | Passed. Tenant, reservation, folio and ledger counts and charge/payment totals matched after restoring to a separate test database. |
| Legacy-schema upgrade | Applied `03-phase5.sql`, `04-session-idle.sql` and `05-phase5-hardening.sql` to a disposable database seeded from `0b2970b`. Preserved 1 tenant, 2 hotels, 2 memberships, 2 assignments, 1 reservation and 1 folio. The stored nightly rate remained 3,500.00. Two synthetic ledger entries retained totals of 110.00 in charges and 25.00 in payments. The upgrade added two nightly snapshots and the expected session columns and rate override permission. |
| RLS under `hms_app` | On the upgraded fixture, the role saw zero hotels without tenant context and two hotels with its tenant context. This was a targeted check, not an exhaustive policy audit. |
| Native PostgreSQL read-only inventory | PostgreSQL 17.5. The application role is neither a superuser nor a BYPASSRLS role. Counts: 2 tenants, 3 hotels, 3 memberships, 2 system-role assignments and 1 ordinary-role assignment. Native schema lacks `reservation_night_rates`, `mail_outbox` and both session idle columns. The disposable upgrade was performed on legacy seed data, not a copy of the native database. |
| Desktop/mobile baseline screenshots | Captured 12 screenshots from a clean browser session against the fresh disposable stack at 1440 and 390 pixels. Screens include login, platform tenant list, owner dashboard, rooms, settings and roles. The evidence is stored locally in `.local/phase01-evidence/`. |

The SQL inventory includes [initial schema](../../db/01-schema.sql), [demo data](../../db/02-demo.sql), [incremental Phase 5](../../db/03-phase5.sql), [session idle](../../db/04-session-idle.sql) and [Phase 5 hardening](../../db/05-phase5-hardening.sql). Compose initializes fresh databases with the first two only. The upgrade rehearsal does not establish that any migration has already been applied to the native database.

## Sign-off and Phase 02 boundary

Remaining: review the screenshots, agree the owner access and naming decisions, and obtain explicit Phase 01 approval. Rehearse any upgrade intended for the native database on a protected representative copy before applying it. The prior migration rehearsal covers the disposable legacy fixture.

After approval, Phase 02 is limited to audited entry and exit, actual platform identity, verified tenant/property scope, expiry and revocation, and allowlisted reads. The existing owner permissions and native database were left untouched.
