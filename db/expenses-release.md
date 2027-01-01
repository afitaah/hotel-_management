# HotelHub expenses rollout

This change adds Expenses with Categories and updates the existing Overview and Reports. The API requires the expense tables before serving dashboard requests. No restaurant migrations are needed.

## Existing installations

1. Verify the deployment revision, database and target hotel schema. Confirm that the site's schema matches the deployed HotelHub baseline and take a verified backup. Do not run the fresh bootstrap on an existing database.
2. As the schema owner, run the migration on each hotel schema served by this release. Use the matching runtime role. For the default production schema names, the commands below assume psql already points at the correct database. Omit any site outside the release. Never apply to the control schema.

```sh
psql -X -v app_schema=site_et -v app_role=hms_app -f db/39-expenses.sql
psql -X -v app_schema=site_so -v app_role=hms_so -f db/39-expenses.sql
```

3. Deploy the app from the feature branch after checking the migration on staging. Verify /api/health, the owner menu, a manager's branch scope, a receptionist without expense access, the business-date dashboard and both report exports. Use test payments only in staging.
4. For application rollback, restore the earlier app revision, hide the Expenses menu and retain all expense records. Do not drop the tables. Reapplying the migration restores default owner and manager grants.

## Financial behavior

Expenses record an existing payment. Saving does not move money or change guest accounts. The current open business date controls statistics. The actual payment date is recorded separately. Voiding removes an entry from its original period and preserves the reason, actor and timestamp. Net movement is collections less paid expenses, not profit. Receipts are stored privately in PostgreSQL and fetched on demand.

Owners receive view, create and void access. Hotel managers receive view and create access, including category creation. Other staff require explicit access. Reports require dashboard access plus expense view access.

## Local verification

Run python tests/native.py expenses on a disposable native test cluster. Set EXPENSE_BROWSER=1 to include the Edge browser flow with Playwright Core available to Node. Run python tests/native.py release-upgrade to exercise the legacy schema upgrade.
