# Phase 10 — Extend a guest's stay

**Status** Proposed for `feature/extend-stay`. No application or database changes in this plan.

## Reception workflow

When a guest has no fixed departure date, book one night. Mark the stay for **daily review**. Each morning reception asks whether the guest is leaving or staying. The room is guaranteed only through the confirmed departure date. Nothing renews or charges automatically just because the guest is on the review list.

1. Open **Reservations → Due today**. Show the room, guest, departure, balance and any upcoming booking for the room without exposing another guest's details.
2. Choose **Extend stay** for a checked-in guest. Pick **+1 night**, **+7 nights** or a later departure date. Count from the existing departure using hotel calendar dates.
3. Review the old and new dates, rates for each extra night, estimated additional cost and amount due now. Confirm with the guest before saving.
4. Keep the same reservation reference, guest, room, folio and payments. Refresh Reservations, Room board, Availability, Guest accounts and Night audit after success.
5. If the room is taken, show the first unavailable night and available alternatives for the requested dates. Leave the original stay untouched. A room move requires separate arrangements.

**Demo example** — A guest arrives December 23 at 2,000 per night and pays 2,000. On December 24 they choose one more night. Departure becomes December 25. The same folio shows 4,000 in room charges, 2,000 paid and 2,000 outstanding. After payment and night audit, checkout on December 25 leaves a zero balance. No food or laundry charge is required.

## Implementation order

### 1. Access and database

- Add `stays.extend` to the permission catalogue and role editor. Propose reception and manager access for authorized hotel assignments. Preserve monitoring-only owners and existing management-mode restrictions. Document explicit grants for existing staff.
- Update `db/01-schema.sql` and add a transactional upgrade for existing installations. Keep departure mandatory and the existing room overlap constraint. Add a daily-review flag defaulting to false and a tenant- and hotel-scoped extension history with request ID, actor, timestamp, old/new departure and confirmed rate breakdown. Enforce row-level security and unique retry keys.
- Store daily review on the reservation. Allow staff to select it during booking or on an active stay. Include all due departures in the review queue even if the flag is off.

### 2. Quote and confirm

- Register scoped quote and confirm operations in `backend/internal/server/operations.go`. Implement them in `backend/internal/reservations/`. Require an active hotel, eligible room, checked-in stay, open folio and permission. Reject unchanged, earlier or invalid dates.
- Quote only the extra nights from the old departure up to, but excluding, the new departure. Use the active calendar rate for each night, falling back to the room type's base rate. Display any change from the original rate. Do not silently carry forward a special rate. A new negotiated price requires `reservations.rate_override`.
- On confirmation, lock the hotel with `database.LockHotel` and reload the stay within the tenant transaction. Compare the expected departure and quoted rates with current data. Recheck competing confirmed and checked-in stays, excluding this reservation. Allow another arrival on the new departure date.
- Return a conflict and a fresh quote if dates, availability or prices changed. Keep PostgreSQL's exclusion constraint as the final check. Save the departure, new nightly snapshots, history and audit entry atomically. Replaying the same request returns the saved result. Reject reuse with different inputs.

### 3. Billing and night audit

- Preserve all existing `reservation_night_rates` and folio entries. If the extension adds the current business night, use `billing.PostNight` for that reservation so reception can collect today. Future nights remain estimates until their normal posting date.
- Reuse the existing unique nightly reference. Verify that an extension followed by night audit posts each night once. Never change a closed business date. Flag overdue stays for review if an added night would fall in a closed period.
- Keep night audit blocked for unresolved departures. Offer **Extend stay** or **Check out** from the review workflow. Keep the zero-balance checkout rule. An outstanding balance alone must never renew a stay.

### 4. Frontend and release checks

- Add the controls to `frontend/src/features/reservations/` and the due-today reminder to night audit. Disable repeat submissions, discard stale quotes after date or hotel changes, and show a confirmation with the new departure.
- Add Go tests for date boundaries, permissions and pricing. Extend `tests/regression.py` with the cases below using a disposable database. Run the Go suite and frontend build, then rehearse the demo with fictional guests.

| Scenario | Required result |
| --- | --- |
| Renew daily for 30 nights, including a month boundary | One booking and folio, correct nightly totals, all payments retained |
| Extend a week in advance across a price change | Correct nightly breakdown, original snapshots unchanged, no future charge collected early |
| Competing booking or two receptionists confirming at once | No overlap, no lost update, clear conflict or safe retry |
| Retry after a network timeout, then close the day | One extension record and at most one room charge per night |
| Cancel the dialog, use another hotel, or try a closed stay | No unauthorized or unintended changes |
| Guest leaves instead of renewing | After settlement, checkout releases the room to housekeeping |

**Later scope** — Automatic renewals, automatic room transfers and monthly discounts need separate operating rules. The first release keeps extensions under reception control.
