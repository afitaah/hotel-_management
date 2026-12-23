# Phase 10 — Extend a guest's stay

**Status** Proposed for `feature/extend-stay`. No application or database changes in this plan.

## Reception workflow

**Only a completed checkout releases an occupied room for new reservations.** While any guest is checked in, block new bookings for that room for every requested date, including future dates. This applies to every stay, even if daily review is off. A scheduled departure, a zero balance, a clean-room flag or a guest who has not replied cannot release the room.

When a guest has no fixed departure date, book one night and mark the stay for **daily review**. If the guest has not confirmed their plans by departure day, display **Occupied — awaiting checkout** until reception confirms an extension or completes checkout. Keep the room blocked without automatically extending the stay or adding an unconfirmed charge. An extension keeps the guest checked in.

Preserve bookings made before the current guest checked in. If the next guest arrives before checkout, flag the conflict and offer alternative rooms. Block a second check-in and never cancel or move either booking automatically. After checkout, honor existing bookings and require cleaning before the next check-in.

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
- In `backend/internal/rooms/queries.go`, exclude rooms with a checked-in guest regardless of dates. For confirmed bookings, continue checking date overlap. Apply the same rule to the availability calendar and alternative room suggestions.
- In `backend/internal/reservations/queries.go`, enforce the occupancy check when creating a reservation and checking in a different guest, under the same hotel lock as checkout. Return a conflict for stale room selections. The date-range exclusion constraint alone cannot prevent bookings beyond the planned departure.
- On extension confirmation, lock the hotel with `database.LockHotel` and reload the stay within the tenant transaction. Compare the expected departure and quoted rates with current data. Recheck competing stays, excluding the current reservation. An existing booking starting on the revised departure date can remain, but its guest must wait for checkout and cleaning.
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
| Guest stays overnight without confirming plans | Room remains occupied. Neither same-day nor future reservations can be created for it, even through a direct API request |
| Guest pays in full or staff mark the room clean before checkout | Room remains blocked until checkout commits |
| A previously booked guest arrives while the current guest remains | Preserve both records, prevent a second check-in and show alternative rooms |
| Checkout succeeds or rolls back while someone tries to book | Only a committed checkout releases the hold. Existing bookings still apply and check-in requires a clean room |
| Renew daily for 30 nights, including a month boundary | One booking and folio, correct nightly totals, all payments retained |
| Extend a week in advance across a price change | Correct nightly breakdown, original snapshots unchanged, no future charge collected early |
| Competing booking or two receptionists confirming at once | No overlap, no lost update, clear conflict or safe retry |
| Retry after a network timeout, then close the day | One extension record and at most one room charge per night |
| Cancel the dialog, use another hotel, or try a closed stay | No unauthorized or unintended changes |
| Guest leaves instead of renewing | After settlement, checkout releases the room to housekeeping |

**Later scope** — Automatic renewals, automatic room transfers and monthly discounts need separate operating rules. The first release keeps extensions under reception control.
