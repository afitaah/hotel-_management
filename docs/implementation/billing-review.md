# Phase 5 billing review

## Daily work

1. In **Subscriptions**, select a hotel and schedule an agreement. **Use one year** selects 12 service months. The estimate multiplies the fixed monthly amount by 12 before tax. Actual commission depends on verified room sales each month. An active agreement in its last service month shows a warning unless another agreement starts immediately afterwards. Verify acceptance before scheduling a new term.
2. In **Invoices → Statements**, clear filters to see all issued invoices. Search and month filters narrow the totals. Separate statements are shown for each business, payer name, issuer and currency. Two businesses with identical names can have separate statements. Review individual hotel and invoice numbers before collecting. The total includes disputed balances shown separately on hold.
3. In **Invoices → Reminders**, review eligible balances. Owners see a count on Overview and can open **HotelHub invoices → Reminders** for the selected hotel. Dates follow the agreement time zone. Refresh after midnight or after other users make changes. The reminder appears from three calendar days before the due date, including today and overdue days. Partial payments reduce the amount. Disputes, settlement, inactive hotels or businesses and disabled billing suppress it. Resolving a dispute can restore it.
4. With collection access, open an issued invoice and choose **Compare a bank or mobile transfer**. Enter the method, reference, currency and amount from the settled transaction. Compare the receipt number to the invoice history. A match only checks the loaded records. The browser sends no statement data to a provider and saves no verification result. Refresh first. Cash and receipts without an external reference require manual review.

## Enable reminders for one hotel

New installations include the column with reminders off. For an existing [Phase 4 site](platform-commission.md), verify backup and restore first. Run once as database owner for each approved schema. This example uses the local public schema.

```sh
psql -X -w -1 -v ON_ERROR_STOP=1 -v site=public -f db/30-reminders.sql
```

Use the correct country schema for both commands. Confirm the hotel is already approved in [invoice pilots](platform-invoices.md). As schema owner, replace both UUID placeholders and check that exactly one row is returned.

```sql
UPDATE public.invoice_pilots SET reminders = true
WHERE tenant_id = '<business-uuid>' AND hotel_id = '<hotel-uuid>'
RETURNING tenant_id, hotel_id, reminders;
```

Set the flag to false to pause. No worker or delivery queue is required. Refreshing recomputes the current state without creating duplicates or sending messages. Older sites awaiting the column keep reminders off. Leave the column in place when rolling back the application.

## Exceptions and release limits

- For a mismatch, check the business, currency and provider statement. Review pending reversals with another authorized operator. Use the [correction workflow](platform-invoices.md) for an incorrect posting. Never record a second payment to clear a mismatch.
- Keep one invoice per hotel and month. Do not split a single transfer across invoices or reuse a reference. Group payments and annual prepayment need allocation, refund and early termination rules approved before use.
- No automatic collection, renewal, suspension or external messages. A live [provider integration](ebirr-payment-plan.md) needs a dedicated platform merchant account, sandbox access and approval. Test duplicate and delayed confirmations, mismatched amounts and currencies, timeouts, reversals and settlement reconciliation before enabling live money movement. On uncertainty, pause new requests and reconcile with the provider before retrying.
- Run `python tests/native.py subscriptions`, `python tests/native.py shared-db` and `python tests/native.py browser` separately. In frontend run `npm test` and `npm run build`. In backend run `go test ./...`.
