# Phase 07 — Tariffs and Bulk Imports

Verified locally on `feature/tenant-administration-access`.

## Pricing

- New bookings snapshot the applicable price for each stay night. A dated override takes precedence over the room type’s base price. Night audit uses those agreed prices, including the stored flat price for older reservations without nightly snapshots.
- Schedules include the start date and exclude the end date. A blank end date covers one night. Prices use the selected hotel’s currency and up to two decimal places.
- Changes before the hotel business date are blocked. A future override can be retired with a reason and the version shown on the Tariffs page. New bookings then use the applicable base price.
- Rate writes use the same hotel lock as reservations and night audit. Price history records the actor, reason, date, and previous and new amounts.

## Access and imports

- `rates.create` adds dated rates. `rates.update` updates active overrides and retires future overrides. Each permission applies within the selected hotel.
- `rates.import` is required for the CSV template, preview, commit, and error report. Management mode supports these operations with the tenant configuration capability.
- CSV columns are `hotel_code,room_type_id,room_type,rate,currency,effective_from,effective_to`. Use the template’s stable room type ID. A name-only CSV remains valid when the name matches one active type in the selected hotel. Dates accept `YYYY-MM-DD` or `DD/MM/YYYY`.
- The template uses the hotel’s business date. The preview shows existing and incoming prices, nightly change counts, and row errors. The original CSV stays in the request. The batch stores its hash, normalized preview, errors, and audit metadata.
- The importer confirms the reviewed batch with a reason. Commit checks current permissions, hotel scope, room type eligibility, and every reviewed price version. A change requires a new preview. Repeating a committed batch returns its existing result.
- Import history shows who prepared and committed each batch. Invalid previews offer a downloadable error report. Excel users can save their workbook as UTF-8 CSV.

## Existing databases

Apply [migration 17](../../db/17-phase07-tariff-safeguards.sql) after the earlier migrations. Fresh installations include the schema changes. Revalidate any outstanding previews created under the earlier inclusive date rules. Existing import grants stay as recorded because their original grant source was untracked.

Run this command from the project root with Docker Compose running.

```powershell
Get-Content -Raw db/17-phase07-tariff-safeguards.sql | docker compose exec -T db psql -U hms_owner -d hms -v ON_ERROR_STOP=1
```

Use this command for the dedicated Windows-local database.

```powershell
psql -h 127.0.0.1 -p 55432 -U hms_owner -d hms -v ON_ERROR_STOP=1 -f db/17-phase07-tariff-safeguards.sql
```

## Verification

- `go test ./...` and the Vite production build passed.
- All five PostgreSQL regression groups passed on a disposable database. The tariff checks covered scoped permissions, file validation, all-or-nothing commits, stale previews, concurrent edits, future retirement, and preserved two-night charges during night audit.
- Migration 17 applied and replayed against a disposable fixture with a pre-upgrade dated rate. The existing rate was preserved.
- Playwright exercised the built Tariffs page with simulated API responses for downloads, before-and-after prices, confirmation, retry after conflict, and future-rate retirement.

The existing workspace database and deployment were outside the verification run.
