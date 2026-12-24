# Hotel revenue · Phase 1

Open **Platform → Hotel revenue → Posted sales**. Choose a business month. Search by hotel, business or hotel code. The cards total all filtered rows across pages, grouped by currency. Guest payments may settle earlier stays. Compare each row with the hotel's **Revenue & collections** report for the same business dates. Monthly coverage counts recorded night audits. A new hotel may have fewer closed days than the month contains.

**Fee calculator** is a disposable what-if comparison. It starts at zero. Enter a monthly amount, a room percentage or both. A fixed amount applies once per listed hotel, regardless of current operational status. For example, 5% of 1,000 room sales estimates 50 even if guest payments total 900. The calculator uses recorded ROOM categories. It cannot verify the origin of legacy entries or separate taxes embedded in room prices. It creates no agreement, invoices, payments or debt.

## Enable access

Fresh local demo installations grant the demo platform operator access. Existing installations require a capability constraint upgrade and a separate explicit grant. For Phase 2 use [the subscriptions upgrade](platform-subscriptions.md) directly. It includes the Phase 1 constraint. Skip the older upgrade below if Phase 2 is installed. Production administrators receive no automatic grant. Only grant to someone authorized to view **every real hotel's sales in that country**. Defer enablement where some hotels have not agreed to that visibility.

Run as the database owner using an already configured connection after backup and a recovery test. Check the target database, schema and administrator identity first. Use one approved schema at a time. Local development uses public or somalia. Production uses site_et or site_so. Never run demo scripts in production.

From the repository root, in psql, for an existing local Ethiopia installation:

```sql
\set ON_ERROR_STOP on
\set site public
BEGIN;
SET LOCAL lock_timeout = '3s';
\i db/26-hotel-sales.sql
COMMIT;
```

For an authorized grant, set the same site variable in the owner session and enter the approved platform user's UUID. Expect exactly one returned ID. If none is returned, verify the account, schema and existing permissions. Do not substitute a bulk grant.

```sql
\prompt 'Approved platform user UUID ' operator_id
INSERT INTO :"site".platform_capabilities(user_id, capability)
SELECT id, 'hotel_sales.view' FROM :"site".users
WHERE id = :'operator_id'::uuid AND platform_admin AND active
ON CONFLICT DO NOTHING RETURNING user_id;
```

To revoke that specific access, use the same verified site and operator_id variables.

```sql
DELETE FROM :"site".platform_capabilities
WHERE user_id = :'operator_id'::uuid AND capability = 'hotel_sales.view'
RETURNING user_id;
```

Refresh the UI after changing permissions. The API loads permissions on every request. Previously displayed data can remain on a screen until refresh. For rollback, revoke access, redeploy the previous compatible app and retain the expanded constraint.

## Verification

- Run the Go suite from backend. To include TestRevenueReport, set HMS_TEST_PG=1 and standard PG connection variables for a local 127.0.0.1 PostgreSQL database that permits temporary tables. The test sets a temporary-only search path and uses a single connection. Never supply production credentials.
- Run npm test and npm run build from frontend.
- Before rollout, verify the authenticated screen at mobile and desktop widths, both themes, role revocation, per-country separation, current and historic totals, and expected response times with realistic hotel counts. The current endpoint batches one aggregate query per real business and returns the entire monthly result. Pagination is client-side. Reassess server-side paging at scale.
- The [billing plan](../HOTELHUB_BILLING_PLAN.md) describes later phases. The baseline findings in that document refer to the preview before Phase 1.
