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

## Prepare country drafts

These optional files record decisions for HotelHub software fees only. The running application never loads them. They cannot initiate payments, change a contract or affect guest accounts. No database migration or Railway setup is needed for drafts.

On a new checkout, run the following once from the repository root. Each command creates a separate local file and refuses to overwrite an existing draft.

```sh
python ops/billing_config.py init ET
python ops/billing_config.py init SO
```

Open `.local/billing/ET.json` for Ethiopia or `.local/billing/SO.json` for Somalia. These files are ignored by Git. Defaults are ETB and USD respectively. Confirm the intended invoice currency with the platform administrator before any pilot. Currency selection does not establish provider support.

| Decision | Draft field | Allowed values |
| --- | --- | --- |
| Platform currency | `currency` | `ETB` or `USD` |
| eBirr preparation | `ebirr.provider_review` | `pending`, `sandbox_requested`, `sandbox_available` |
| Annual discount | `annual_prepayment.discount_basis_points` | Integer from 0 to 10000. Default 0. For example, 500 represents 5%. |
| Early departure from the annual contract | `annual_prepayment.early_exit_policy` | `pending`, `manual_review`, `unused_full_months` |
| Partial allocations to individual invoices | `grouped_payments.partial_allocations` | `pending`, `allow`, `reject` |

Leave all other fields unchanged. The proposed annual term covers 12 fixed monthly fees without automatic renewal. Grouping requires explicit allocations within one business, payer, issuer and currency. Disputed invoices and excess payments are excluded. The eBirr draft reserves country-specific environment variable names for a future sandbox integration. Never enter merchant credentials, tokens or passwords in these files.

After editing, validate the relevant country from the repository root.

```sh
python ops/billing_config.py check ET
python ops/billing_config.py check SO
```

A successful check confirms the draft format only. The validator rejects activation and live mode. After approval, use the selected draft to implement and test the applicable workflow against the release checks below. Each feature needs a separate release decision.

## Exceptions and release limits

- For a mismatch, check the business, currency and provider statement. Review pending reversals with another authorized operator. Use the [correction workflow](platform-invoices.md) for an incorrect posting. Never record a second payment to clear a mismatch.
- Keep one invoice per hotel and month. Do not split a single transfer across invoices or reuse a reference. Group payments and annual prepayment need allocation, refund and early termination rules approved before use.
- No automatic collection, renewal, suspension or external messages. A live [provider integration](ebirr-payment-plan.md) needs a dedicated platform merchant account, sandbox access and approval. Test duplicate and delayed confirmations, mismatched amounts and currencies, timeouts, reversals and settlement reconciliation before enabling live money movement. On uncertainty, pause new requests and reconcile with the provider before retrying.
- Run `python tests/native.py subscriptions`, `python tests/native.py shared-db` and `python tests/native.py browser` separately. In frontend run `npm test` and `npm run build`. In backend run `go test ./...`.
