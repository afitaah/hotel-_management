# Commission and hybrid plans · Phase 4

## Choose a price

Open **Platform → Subscriptions → Plans → Create plan**. Select the hotel's currency group, then enter a unique name and choose the pricing model. Examples below show monthly HotelHub fees in ETB before tax on the software service.

| Model | Terms | 0 room sales | 1,000 room sales | 10,000 room sales |
|---|---|---:|---:|---:|
| Fixed | 100 per month | 100 | 100 | 100 |
| Commission | 5% | 0 | 50 | 500 |
| Hybrid | 100 plus 5% | 100 | 150 | 600 |

The rate is entered as a percentage, so 5 means 5%. The available range is 0.01% through 100% for variable plans. Use fixed pricing for a flat monthly fee. These figures are examples. Each signed agreement determines the actual price. No model deducts money from a guest payment.

## Enroll and review

1. In **Hotels**, choose **Assign plan**. Confirm that the hotel authorizes access to room sales and that its rates exclude bundled services and embedded tax. Keep the signed agreement and enter its reference. For inclusive rates, use a fixed fee until the hotel can identify the eligible room component. Agreements begin with a full future month. Schedule new terms for later changes.
2. After the month ends, finish Night Audit for every calendar day. A variable draft requires all closure records and an open business day beyond that month. A fixed plan remains independent of audit coverage.
3. Choose **Review draft**. Check the room-night count, daily sales, commission percentage, fixed base and total against independent hotel records. Confirm reconciliation and save. A commission-only month with no fee is recorded as **No fee**. It cannot be issued or paid.
4. Use **Drafts → Recheck sales** to compare the saved amount with current postings. This reports the difference before software tax. A changed or inconsistent source blocks new issuance. Investigate missing or incorrectly priced nights with the hotel. Never edit the saved financial records directly.
5. Under **Invoices**, an authorized issuer can review and issue eligible drafts for an enabled pilot. The owner can review the fee calculation and daily breakdown on the issued invoice. Changes to later hotel data leave issued amounts intact. For a correction, open a dispute and use the [independent credit workflow](platform-invoices.md) for an eligible reduction. There is no automatic debit, correction to a paid invoice or replacement of a saved draft. Escalate genuine differences that cannot be resolved with existing controls before collecting.

## Calculation and access

The service pairs each expected positive-rate night with one system room charge for the same business date, folio and reservation. It checks the reserved NIGHT reference and the saved rate for that date, falling back to the reservation rate when necessary. An arrival charged before midnight counts once. A same-day checkout retains the charged arrival night. Early departure excludes future nights. Complimentary zero-rate nights contribute nothing. Extras, separate guest taxes and guest payments do not enter the basis. Staff cannot post manual ROOM or TAX charges.

The server adds verified room charges, rounds the percentage once at the monthly level to two decimal places, then adds the fixed amount. Invoice tax uses the separate software issuer settings. The database retains daily totals, charged nights, commission, percentage and a fingerprint of the reviewed sources. A stale review cannot authorize a different calculation. Calculations expose no guest names.

Existing grants remain unchanged. Reviewing or saving variable drafts needs subscriptions.manage and hotel_sales.view. Issuing a variable invoice needs invoices.view, invoices.issue and hotel_sales.view. Without direct sales access, billing staff can still see fees within their assigned billing permissions. A percentage fee can imply the sales amount, so restrict subscription and invoice roles to approved users. Owners remain scoped to their selected hotel.

## Deploy and verify

Fresh installs include [commission.inc](../../db/commission.inc). For existing installations, complete the [Phase 2](platform-subscriptions.md) and [Phase 3](platform-invoices.md) migrations first. Verify an independent backup and restore. Run once per approved schema with the database owner. This example targets local public.

```sh
psql -X -w -1 -v ON_ERROR_STOP=1 -v site=public -f db/29-commission.sql
```

The other local site is somalia. Production schemas are site_et and site_so. Apply the database upgrade before starting the updated API. Previously stored agreements and drafts retain fixed pricing. The migration grants no access, assigns no new terms and enables no pilot. Keep the previous application from issuing any variable drafts during rollback. Pause billing first and preserve the new columns and documents.

On a development machine run the disposable suites with `python tests/native.py subscriptions`, `python tests/native.py browser`, `python tests/native.py ledger` and `python tests/native.py shared-db`. Before live use, independently reconcile a full pilot month, including early departures, late corrections and receipt reversals. Leave billing disabled for unapproved hotels.
