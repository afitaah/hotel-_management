# HotelHub invoices and receipts · Phase 3

## Daily use

1. Under **Platform → Subscriptions → Hotels**, review a completed service month and save its draft. The draft history preserves the original monthly fee.
2. Open **Platform → Invoices → Review**. Check the hotel, legal payer, plan, issuer, software tax, issue date, total and due date against the approved agreement. Select **Issue invoice** and confirm once. Authorized billing users can now see the document. No email is sent.
3. After HotelHub receives funds, select **Record payment**. Choose cash, bank or manual mobile payment, verify the amount and optionally enter a reference. Partial payments are allowed. Record on the day of receipt. The posting date uses the agreement timezone. Each payment applies to one invoice.
4. Use **Receipts** to reconcile the posting month against the cashbook, bank statement and wallet statement. Open the corresponding invoice history to check reference and receipt number. Reversals subtract from the posting month. Investigate differences before closing the period. A missing external reference cannot identify two independently entered payments for the same amount.
5. Use **Invoices** to see charges for a service month, payments applied through today, credits, open balances and the overdue portion. For example, a February payment against January service reduces January's outstanding balance and appears in February receipts. Reset filters for all months. Currency totals remain separate.

**Owner access** — In the selected hotel, open **Overview → HotelHub invoices**. Review the statement, download a text copy or open a dispute. Only issued invoices for the selected hotel are shown. The account needs active membership, dashboard access and [billing access](billing-access.md). Only billing managers can open disputes. A support session or a custom role named Owner does not qualify.

**Corrections** — A disputed invoice pauses collection until the platform resolves it with a reason. Owners can read the resolution. To reduce an unpaid balance, request a credit. For an incorrect receipt, request a full reversal and record any replacement only after approval. A different authorized operator reviews the request in the invoice history. Approval appends a new entry. Rejection leaves balances unchanged. Reversing an entry does not transfer money. Never use reversals as a substitute for a real refund. Retain the supporting documents in approved storage and keep sensitive information out of notes.

## Installation

Issuance and payments start disabled. The demo seed grants operator capabilities, but it creates no issuer, pilot enrollment or invoices. Test fixtures run only on disposable databases.

Fresh installations use [invoices.inc](../../db/invoices.inc) from the main schema. For existing sites, verify an independent backup and test restore first. Apply [Phase 2](platform-subscriptions.md) if missing. Use a schema owner connection with PG connection variables set. Run once per approved schema. This example targets local public.

```sh
psql -X -w -1 -v ON_ERROR_STOP=1 -v site=public -f db/28-invoices.sql
```

Use somalia for the second local site or site_et and site_so for the respective production sites. The migration requires PostgreSQL 15+ and leaves current financial records, access and guest accounts unchanged. Never reapply the earlier capability migrations after this upgrade.

### Release checklist

- Verify the country and operator identities. Grant only approved capabilities in that schema's platform_capabilities table. Use the targeted grant and revocation pattern in the [subscriptions guide](platform-subscriptions.md). The view capability exposes all business invoices and draft fees in that site. Retain two distinct authenticated operators for corrections and enable MFA on privileged accounts.

| Capability | Access |
|---|---|
| invoices.view | Financial list, draft review, receipts and history |
| invoices.issue | With view, issue, request credits, open and resolve disputes |
| invoices.collect | With view, record receipts and request reversals |
| invoices.approve | With view, approve or reject another operator's request |

- Confirm the approved issuer, terms, software tax treatment, local numbering and fiscal document requirements before real billing. The pilot uses an internal per-site event sequence shared by invoices, receipts and corrections. It can contain gaps. The text export is an account statement. No fiscal filing, automatic delivery, automatic debit, refund transfer or gateway settlement is implemented.
- The database owner provisions one invoice_settings row per site with issuer, tax_percent, due_days and enabled. The percentage is applied to the entire monthly fee and rounded once to two decimals. The settings have no automatic defaults for tax or terms. Configure only after written approval. The guest tax field is independent.
- Enroll only the approved tenant_id and hotel_id pair in invoice_pilots. Without a matching pair, financial writes remain blocked. Owner dispute submission remains available for existing invoices. Verify the pilot and a non-enrolled hotel separately.
- Check country isolation, expected invoice totals, delayed payments, oversight of corrections and successful encrypted restore including invoice_events, its sequence, settings and pilot records. Reconcile issued totals minus net receipts and credits against outstanding balances by currency. No real invoice should be issued during a rehearsal.
- To pause, set enabled to false in invoice_settings or remove the selected pilot enrollment. Verify open documents remain readable. Keep the ledger and sequence intact when reverting the application. Restore to a new isolated target with billing disabled until the latest receipts and references have been reconciled.

## Automated checks

Run the three disposable suites documented in the subscriptions guide. The subscriptions scenario tests disabled issuance, stale settings and versions, idempotent requests, independent approval and rejection, overpayment, disputes, reversal and ownership. The browser scenario uses a test issuer and test tax solely inside its temporary database.
