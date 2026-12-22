# Phase 08 — Security, Audit, Migration and Controlled Rollout

Implementation started on `feature/tenant-administration-access`. Staging acceptance and the approved hotel pilot are required before rollout.

## Changes

- [Migration 18](../../db/18-phase08-audit-and-runtime.sql) gives upgraded databases the same guest update privilege as fresh installations. It adds audit reason, result, and request ID columns. Existing audit rows keep their original details.
- [Migration 19](../../db/19-phase08-reset-delivery.sql) clears code-bearing bodies from historical password reset logs and preserves their delivery metadata. The API sends SMTP codes only in the email, records metadata after delivery, and returns a generic acknowledgment. The explicitly enabled local outbox remains available for disposable development.
- [Migration 20](../../db/20-phase08-account-security.sql) adds a private account security audit table and indexes for revoking sign-in credentials. The API can append account events and database operators can review them. Password resets consume the code and revoke login sessions, management sessions, outstanding reset codes, and MFA login challenges in the same transaction as the password change. Confirmed authenticator enrollment is preserved.
- Remote SMTP requires a verified TLS connection. STARTTLS is used when a relay advertises it, and port 465 uses implicit TLS. The plaintext exception is limited to unauthenticated loopback test relays.
- A new reservation can use a guest in the selected hotel’s directory. Business-wide guest access still covers the business. Property-bound management sessions also enforce the selected hotel for guest edits, hotel edits, and payment balance checks.
- The platform console can show test businesses. The bulk smoke suspension endpoint and button have been removed. Run test scenarios on disposable databases.
- Successful management and tenant changes record the actual actor and a generated request ID in the mutation transaction. Management entry and exit include the selected hotel, mode, and management session ID. Denied actions and global registry changes are recorded in protected server logs.

## Access and API

| Operation | Permission | Scope |
| --- | --- | --- |
| Guest lookup and use in a new reservation | Existing guest visibility and `reservations.create` for booking | Selected hotel and guests with an existing reservation there. Business-wide guest visibility can include the rest of the business. |
| Edit a hotel in Manage Business | `tenant_config.manage` | Hotel selected when entering Manage Business |
| Audit trail as a tenant member | Business-wide `audit.view` | Selected business |
| Audit trail in Manage Business | `tenant_workspace.enter` and explicit platform `audit.view` | Selected hotel |
| Read or change dated rates by CSV | Explicit `rates.import` | Selected hotel |

API responses include `X-Request-ID`. `GET /api/hms/audit` retains its existing fields and includes `reason`, `result`, and `request_id`. The audit page shows the actor, target, time, and reason. Administrators can use the response header to match a request to its audit event or protected server log.

Successful password resets, password changes, and MFA changes are recorded in `account_security_events`, with the account ID, action, request ID, timestamp, outcome, and before-and-after settings. Account audit records are accessible through the database operator role. Rejected requests are recorded in protected server logs with the request ID and result.

## Database upgrade and owner review

1. Record the database baseline and take a protected backup. Restore it into an isolated staging database with separate application credentials.
2. Apply the missing numbered migrations to the staging copy. A database at version 17 needs [migration 18](../../db/18-phase08-audit-and-runtime.sql), [migration 19](../../db/19-phase08-reset-delivery.sql), and [migration 20](../../db/20-phase08-account-security.sql). A database from the original release needs the earlier upgrades as well. Review version and schema history with the database operator before applying a partial or previously migrated sequence.
3. Compare booking snapshots, folio and payment totals, and audit counts before and after the upgrade. Run the authenticated regression groups using the application role against the disposable or staging fixture.
4. Capture the [owner access inventory](../../scripts/owner-access-inventory.sql) for the business under review. It lists every assignment and active supplemental grant for Owner holders, with the hotels where each permission takes effect. Use the same report on a staging copy with the proposed assignments to review effective additions and removals. Include people who also hold another role.
5. Record the approved exceptions, recovery administrator, rollout scope, and who approved the changes. Test the account and database recovery procedures in staging before enabling the pilot.

Run the inventory with an approved staging connection and the selected business ID.

```bash
psql -X --csv -q -v tenant_id='BUSINESS_UUID' -f scripts/owner-access-inventory.sql
```

After the target database baseline and approval have been checked, apply each pending migration in order. These commands apply migration 20 to a version 19 database.

```bash
docker compose exec -T db psql -X -U hms_owner -d hms -v ON_ERROR_STOP=1 < db/20-phase08-account-security.sql
psql -X -h 127.0.0.1 -p 55432 -U hms_owner -d hms -v ON_ERROR_STOP=1 -f db/20-phase08-account-security.sql
```

Use the Docker command for the Compose database or the second command for the Windows-native database. Migration 18 is additive and can be reapplied. Owner permissions follow the existing grants. Use reviewed scoped grants for any approved changes in access.

## Local verification

- Go tests, Go vet, and the Vite production build passed.
- The access, management, stays, modules, and tariffs groups passed on a fresh PostgreSQL installation. The new cases confirmed hotel-scoped guest use, explicit platform audit access, management entry and exit with request IDs, and removal of bulk smoke suspension.
- The historical demo backup restored successfully. Migrations 03–18 preserved seeded booking rates, folio counts, synthetic charges and payments, and audit counts. Migration 18 replayed successfully. The read-only owner inventory ran against the restored fixture.
- The restored API connected as `hms_app` without superuser access, row security bypass, or ownership of the checked scoped tables. The hotel row security test showed that tenant scope cleared at transaction commit. The previously failing guest edit passed on the restored database.
- All five regression groups passed across restored-database rehearsals. The tariff run used explicit import grants for the two fixture properties and verified that a batch was visible only in its own property.
- Playwright used the built frontend and simulated API responses to verify that a delayed response from the previous hotel stayed out of the current workspace.
- A disposable database and loopback SMTP relay confirmed delivery, code redemption, metadata-only persistence, and the same public acknowledgment for known and unknown accounts. The test also verified that migration 19 preserved the metadata from an older reset record and cleared its body.
- The existing Windows and Docker databases were backed up and verified through version 19. A restore of the Windows backup passed the same missing migration sequence before the upgrade. Booking, payment, audit, and assignment totals matched across the upgrade.
- Migration 20 applied and replayed on a disposable version 19 fixture. The five API regression groups passed. The account security run verified one successful reset under simultaneous requests, invalidation of earlier codes and sessions, preserved MFA, and audit records correlated to the successful responses. SMTP unit tests verified that a remote plaintext relay and an untrusted certificate were rejected.
- Migration 20 was applied to the existing Windows and Docker databases. The application role's append-only account audit access was verified on both, and the updated APIs passed their health checks.

## Acceptance remaining for rollout

- Run the full mandatory matrix on the staging schema and verify an approved hotel’s owner permission changes.
- Verify audit coverage and redaction for sensitive operations, retention and access to protected server logs, TLS, administrator MFA, and production secret configuration.
- Record the recovery drill, pilot outcome, and migration approval before expanding.
