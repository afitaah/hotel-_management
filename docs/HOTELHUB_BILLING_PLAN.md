# HotelHub pricing, reporting and collections plan

Decision draft · 24 December 2026 · Reviewed against b3cf442 and the uncommitted revenue preview. No production changes proposed for immediate execution.

## 1. What the platform owner needs to know

For each hotel and month, show separately what the hotel posted, what guests paid, what HotelHub billed, what HotelHub received and what remains unpaid. A hotel may have high sales and owe HotelHub nothing. A receipt from a guest never pays a HotelHub invoice.

**Recommendation** — Start with a fixed monthly price agreed per hotel, optional room-count bands for quoting, manual approval of invoices and verified manual collection. Keep a separate calculator for comparing prices. Introduce commission only after the source of room charges, tax basis and correction process are reliable. Do not automatically suspend a working hotel.

### What the numbers mean

Example in ETB, for one month. Assume no tax on the example software fee, credits or prior debt. Figures are illustrative.

| Hotel | Room sales | Other sales | Guest tax | Guest payments | Terms | HotelHub billed | Received by HotelHub | Balance |
|---|---:|---:|---:|---:|---|---:|---:|---:|
| A | 100,000 | 20,000 | 18,000 | 110,000 | Fixed 3,000 | 3,000 | 1,000 | 2,000 |
| B | 40,000 | 0 | 0 | 40,000 | 5% of rooms | 2,000 | 2,000 | 0 |
| C | 10,000 | 0 | 0 | 8,000 | Unassigned | 0 | 0 | 0 |
| Total | 150,000 | 20,000 | 18,000 | 158,000 | | 5,000 | 3,000 | 2,000 |

Only 3,000 reached HotelHub. Hotel A's guest payments and its own debt are independent. Current operational sales, invoice amounts, cash receipts and accounting revenue recognition each answer a different question. Do not label any of these hotel profit.

## 2. Choose sustainable terms

| Model | Works best when | Main risk | Decision |
|---|---|---|---|
| Fixed per hotel | Cash collections, early customers | Small hotels may pay too much and large ones too little | First release |
| Per room or room band | Support costs rise with property size | Temporary closures and room edits change totals | Quote by contracted capacity, freeze until renewal |
| Percentage of room sales | Customer wants fees tied to business volume | Underreporting, unpaid stays, tax and late postings | Simulate first |
| Per occupied night | Room prices vary widely | Complimentary nights, transfers and missing audits | Defer |
| Fixed plus percentage | Shared risk and minimum income | Harder to explain and reconcile | Later, by explicit contract |
| Annual prepaid, group discounts, free trial | Established operators and sales promotions | Refunds, early exits, allocating group payments | Add only after monthly reconciliation |

Market examples support testing different bases. [Roomsy](https://www.roomsy.com/pricing) describes room-based pricing with minimums. [Little Hotelier](https://www.littlehotelier.com/pricing/) describes variable booking fees net of cancellations. Neither establishes willingness to pay locally. A fee on bookings acquired through a channel and a fee on every hotel stay have different economics.

At 5%, a fixed ETB 3,000 equals ETB 60,000 eligible monthly room sales. At 20,000, 60,000 and 200,000 in room sales the same commission yields 1,000, 3,000 and 10,000. Compare quiet, usual and peak months. Estimate the minimum viable price using support time, onboarding cost spread over expected retention, hosting, backups, payment costs, bad debt and target margin. Interview small, medium and multi-property operators separately in each market. Record preferred payment frequency, acceptable range, disputes and willingness to share sales. Pilot only agreed prices. No universal default of 5%.

## 3. Design the operator experience

**Platform → Billing** opens a single country view. No country selector. Show company, hotel, month and currency, the last refresh and whether hotel posting is complete. Keep currencies in separate totals. Default to this month and offer previous month. Show a clear reset for searches and filters.

| Screen | Main question | Primary action |
|---|---|---|
| Overview | Which hotels need attention? | Open hotel |
| Hotel account | Why is this amount due? | Review calculation or record receipt |
| Agreements | Which price applies and when? | Schedule terms |
| Invoices | Which drafts, disputes or overdue balances need work? | Review selected invoice |
| Receipts | What was actually received and matched? | Reconcile |
| Calculator | How would alternative pricing compare? | Compare scenarios without saving |

Overview cards show fees invoiced for the service month, payments applied to those invoices through a displayed cutoff, remaining balance and overdue portion. Put cash received by receipt date on Receipts. A January receipt for December changes December's remaining balance and January's cash report. Never subtract unrelated calendar-month totals. Show all-period debt separately.

The hotel list starts with hotel and business, plan, sales excluding separately posted tax, invoiced, paid, due and status. Expand for room sales, guest tax, guest collections, audit coverage and source calculation. Include inactive hotels with history and active hotels with zero sales. Exclude test businesses everywhere. Distinguish unavailable data from zero. Make the totals explicitly follow the selected filters across all pages.

On mobile use one compact card per hotel with due amount first. Support keyboard navigation, visible focus, screen reader labels, light and dark modes, text alongside status colors and a clear retry action. Verify at 360, 768 and 1440 px. Avoid nested dialogs and long dropdowns. Use searchable hotel selection and pricing choice cards. Show a calculation before confirmation.

**Registration** — Rename the existing field to “Guest tax rate (%)” with an explanation of where the app currently applies it. New hotels start “No billing agreement”. Offer a separate optional step after setup with payer, amount, effective date, first invoice date and owner acceptance. Show a sample first bill. Hotel owners see only their permitted properties, agreed terms, invoice downloads, receipts and dispute action. Front desk staff never see SaaS billing or collection prompts.

## 4. Findings in this repository

| Evidence | Risk and required response |
|---|---|
| [Local calculator](../frontend/src/features/platform/Revenue.jsx) | A temporary rate per currency starts at 5%. Current active status changes old estimates. It also mentions deposits despite the API rejecting pre-arrival deposits. Separate simulations, label assumptions and remove that claim. |
| [Platform query](../backend/internal/platform/queries.go) and [overview](../backend/internal/platform/overview.go) | One tenant-scoped query per business in a batch, all rows sent to browser. No contract, invoice, receipt or month completeness check. Measure before scaling and return filtered totals independently of pagination. |
| [Platform handler](../backend/internal/platform/handler.go), [capabilities](../backend/internal/access/management.go) | The preview uses tenants.manage. Operational administration alone should confer no financial access. Add independent permissions before publishing the report. |
| [Guest charge service](../backend/internal/billing/service.go) and [posting SQL](../backend/internal/billing/queries.go) | Payment categories are validated. Manual charge categories lack equivalent protection. ROOM and TAX labels alone cannot prove origin. Add trusted posting types and reserve system categories. Never reclassify ambiguous historical rows automatically. |
| [Night audit](../backend/internal/nightaudit/service.go) and [hotel reports](../backend/internal/dashboard/reports.go) | Open days and catch-up postings change totals. Use business dates and signed entries, reconcile against the existing finance report. Guest tax is excluded only when separately recorded. |
| [Schema](../db/01-schema.sql) and [control plane](../db/25-control.sql) | The capability constraint and administrator provisioning list need coordinated changes. Control manages platform defaults. It should never acquire guest or hotel financial access. |
| [Production checks](../db/production-check.sql) and [operations](../ops/hotelops.py) | Current checks do not cover proposed billing tables. Backup scripts require installation, independent storage and a tested recovery. |

## 5. Rules that must hold

1. The business is the default legal payer. Issue one document per hotel, currency and monthly period to that payer. A group payment may cover several of its invoices with explicit allocations. Never allocate between unrelated businesses or currencies.
2. Start on the next full month in the contracted hotel timezone. No retroactive billing. For a mid-month launch, make the first partial month free unless different written terms are approved. Schedule changes and cancellations for month boundaries. A trial has an explicit end and needs acceptance before paid activation. Operational suspension, temporary closure and cancellation of billing are separate events.
3. A fixed fee continues for an effective full-month agreement even at zero sales. Show missing night audits, but do not make fixed pricing depend on them. For commission, require completed eligible stay dates and no unresolved discrepancies. Never advance night audit automatically to produce a bill.
4. Proposed commission base is verified posted accommodation for the service month, excluding separately identifiable guest taxes, extras, deposits, unposted future nights and cancellation fees. Count each night once. Flexible stays follow posted nights. Resolve bundled taxes, discounted rates, complimentary stays, waived nights and late corrections before enabling a variable plan. A guest payment refund alone does not reverse room revenue.
5. Compute on the server with exact amounts. For ETB and USD use integer minor units and basis points, 500 meaning 5%. Sum eligible charges per hotel per month, multiply once and round half up to the currency unit of precision. Hybrid adds the fixed fee once. Use checked arithmetic. Handle negative corrections with linked credits against the original rounded fee. Block unsupported currency precision. A changed platform default affects new agreements only.
6. Record separately any applicable tax on HotelHub's own software service. Confirm the issuing entity, tax registration, invoice format and numbering, electronic reporting, withholding, credit notes, document retention, settlement currency and local privacy obligations before issuing real invoices. Review [Ethiopia's VAT proclamation](https://www.mofed.gov.et/media/filer_public/af/45/af45af2f-7959-4e8b-b736-9494dda9f017/vat_proclamation_no_1341-2016_with_annex.pdf) and [Somalia Revenue Directorate guidance](https://revenuedirectorate.gov.so/indirect-tax) with local advisers. These sources do not establish HotelHub's particular obligations. A hotel's guest tax setting cannot determine them.
7. Start with draft → reviewed → issued. Derive unpaid, partial, paid and overdue from the due date, allocations and credits. Track disputes separately and pause reminders. Balance equals issued total less valid credits and net applied receipts. Hold excess as unapplied credit or reject excess in the first release. Preserve original invoices. Handle corrections through linked documents, refunds and allocation reversals. Record authorized write-offs separately from cash. See [invoice lifecycle](https://docs.stripe.com/invoicing/overview) and [credit notes](https://docs.stripe.com/invoicing/dashboard/credit-notes) for patterns only.
8. Confirm receipt into a HotelHub account before recording cash, bank or manual mobile money. Store an internal receipt number even if the optional external reference is blank. For cash, reconcile collector totals against deposits. Use a separate merchant account and verification flow for future provider payments. Follow the [existing eBirr plan](implementation/ebirr-payment-plan.md) for provider prerequisites. No automatic debits, guest funds transfer or provider integration in the first release.

## 6. Application and database design

Keep one Go application per country, one React codebase and the current shared PostgreSQL instance. Create a separate Go package for platform billing alongside guest billing. Reuse authenticated request handling, transactions and UI components. Keep the calculator, read-only reporting and financial writes independently switchable. No extra public service is necessary for a manual first release.

**Data flow** — Hotel operations write guest entries. The country service reads authorized aggregates, evaluates the effective agreement, freezes a reviewed draft and issues the invoice. Verified HotelHub receipts and credits settle that invoice. No billing action writes to guest folios, reservations, tax settings, booking prices, room availability or night audit.

### Proposed records inside each country schema

| Record | Key data and safeguards |
|---|---|
| Plan versions | Country-local catalog, immutable version, model, currency, fixed amount, rate, optional room band. Retiring a plan leaves existing agreements intact. |
| Billing account | Tenant, legal payer, approved invoice contacts, tax identity and payment terms. Keep private contact data out of summary responses. |
| Hotel agreements | Tenant and hotel, payer, accepted plan snapshot, approval evidence, timezone, start inclusive and end exclusive. Reject overlapping billable periods in PostgreSQL. Preserve pause and closure history. |
| Billing periods | Unique hotel and month, posting coverage, review state, source cutoff and calculation revision. One active original invoice per service period. |
| Invoices and lines | Frozen payer and issuer, dates, currency, unique series and number, fee components, tax treatment, totals. Allocate document number atomically at issue. Keep a durable copy and template version. |
| Calculation evidence | Eligible dated totals, exclusions, source version and restricted entry identifiers where necessary. Reconcile to inputs without copying guest identities into invoices or exports. |
| Receipts and allocations | Payment source, received date, amount, currency, collector, internal receipt number, optional external reference and invoice allocations. Lock affected records in consistent order. Prevent over-allocation. |
| Corrections | Credits, voids where allowed, reversals, refunds and disputes link to original documents with reason, actor, approval and timestamp. No destructive edits. |
| Events and delivery queue | Unique request key, request fingerprint, outcome and audit event in the same transaction. Queue document delivery only after successful issuance. Retry safely and suppress duplicate sends. |

Use composite tenant and hotel foreign keys, non-null currency and amounts, explicit sign constraints and bounded rates. Enforce tenant row security and application-level hotel checks. Apply least-privilege grants to every new table, sequence and function. Keep the platform plan catalog separate from tenant records. Do not use the database owner as an application login. See [PostgreSQL row security](https://www.postgresql.org/docs/18/ddl-rowsecurity.html).

Preserve the production separation of site_et, site_so and control. Apply changes to each country explicitly with a migration record, checksum and version check. Local schemas have different names. Test both fresh creation and upgrades. Keep tenant data, reports, attachments, invoice series, cache keys and background jobs country-specific. Avoid foreign keys across country schemas. A future split also needs a replacement for the shared installation_defaults view, control administrator provisioning functions, restore scripts and startup checks. Rehearse one-country export, restore, reconciliation and cutover before splitting.

### Services and access

- Provide read endpoints for monthly hotel summaries, account history, invoices and receipts. Validate month, filter, sort and page bounds. Return currency, cutoff time, coverage, counts and totals for the full filtered set. Use a consistent snapshot. Bound execution time and row count. Inspect representative query plans before adding a tenant, business date and hotel index to folio entries. Consider daily aggregates only if measurements justify them.
- Provide distinct commands for accepting terms, previewing, issuing, allocating a receipt, opening a dispute and approving a correction. Recalculate on the server. Reject stale previews when the underlying agreement or postings have changed. Repeating an identical command returns its original result. Reusing its key for different data fails. Protect scheduled and manual runs with the same uniqueness rules.
- Separate financial summary access, sales visibility, agreement management, invoice issuance, payment recording, correction approval and audit review. Deny by default on every request, download and export. Check permission changes immediately. Do not grant billing through a support session. Require strong authentication for privileged accounts and independent approval for exceptional adjustments. With only one operator, disable actions requiring a second approver until one is appointed. See [OWASP authorization guidance](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html).
- Sales visibility needs its own agreed purpose even for fixed-fee customers. Limit access to necessary aggregates and hide unauthorized figures. Keep financial audit records separate from activity history visible to hotel staff. Avoid credentials, guest identifiers and raw payment details in logs. Test revoked owners, multi-hotel owners, delegated users, inactive accounts, cached responses and cross-country access.

## 7. Production safety and recovery

The current evidence is repository code and earlier screenshots. The live account, backup schedule, available capacity, alert delivery and restore results remain unverified.

- The Railway screenshot showed PostgreSQL 18.7. [The current runbook](../ops/README.md) specifies version 17 tools. Confirm the live major version and use matching dump, restore and drill tools. [PostgreSQL explicitly refuses dumps of a newer major server](https://www.postgresql.org/docs/18/app-pgdump.html). Test extensions and role grants after recovery.
- Confirm what the actual workspace includes under [Railway plans](https://docs.railway.com/pricing/plans) and [volume backups](https://docs.railway.com/volumes/backups). Free usage and idle sleep are unsuitable as guarantees of continuous availability. Do not assume automatic snapshots. No paid changes without approval.
- Verify private database routing and TLS. Inventory any external clients before removing an unused public proxy. Schedule encrypted independent backups, keep keys separate and prove a restore to an isolated environment. Include invoice documents and associated audit records. Reconcile document counts, fees, credits, receipts, allocations and remaining balances by country and currency. Agree maximum acceptable data loss and recovery time with operators. If hourly backups are insufficient, assess continuous recovery before launch.
- Monitor readiness, storage, stale backups, missed billing runs, duplicate attempts, posting delays, failed document delivery and reconciliation differences. Test alerts end to end. Document who investigates discrepancies and how hotels keep operating during an outage.
- Use a feature branch. Keep production auto-deploy in mind. Rehearse additive migrations and rollback on an isolated copy before merging. Verify each site, grant access explicitly and enable one pilot hotel. On failure disable new issuance and collection, retain read access and roll back compatible application code. Preserve issued documents and reconcile in-flight payments before resuming. Never restore over unrelated live bookings to undo a billing mistake.

## 8. Delivery and acceptance

| Phase | Scope | Evidence required to advance |
|---|---|---|
| 0. Decisions | Confirm payer, fee currency, terms, privacy and compliance | Written pilot agreement, approved sample statement and permissions |
| 1. Read-only report | Harden local preview, split calculator from actuals, show completeness | Compare all pilot rows with hotel finance report for a complete month and an open month. No unexplained differences or unauthorized access |
| 2. Fixed fee pilot | Agreements, draft invoices and historical snapshots | Existing hotels remain unassigned. Two simulated cycles reproduce exactly after later hotel edits |
| 3. Real collection | Authorized issue, manual receipts, credits, disputes, owner view | Backup and restore proven, local requirements confirmed, cash and ledger reconcile, one approved pilot |
| 4. Variable pricing | Verified room basis, late adjustments, commission then hybrid | Independent recalculation matches every pilot line through a complete cycle, including reversals |
| 5. Optional automation | Reminders, provider integration, grouped billing, annual terms | Separate approval, provider sandbox and settlement tests, support and recovery procedures |

The [Phase 5 implementation guide](implementation/billing-review.md) covers the in-app tools. Live provider payments, group allocations and annual prepayment remain pending separate approval and reconciliation testing.

### Critical test cases

| Scenario | Required result |
|---|---|
| 1,000 room sale, 200 extras, 150 guest tax and partial guest payment | At 5% room commission the estimate is 50. HotelHub receipts remain zero until paid |
| Billing begins next month, hotel becomes inactive later | No earlier fee, prior issued amount unchanged |
| Fixed active contract, no reservations | Full fee. Unassigned neighbor owes zero |
| Open audit at month end, guest stays through midnight, late catch-up | Variable invoice waits. Each posted night belongs to one period |
| Mixed currencies, change of platform default | Separate totals and unchanged original invoice currency |
| Duplicate click, timed-out response, two workers or browser tabs | One invoice, one receipt per real payment and one corresponding event per accepted command |
| Fee 3,000, receipt 1,000, approved credit 500 | Balance 1,500. Cash 1,000. Reversing the receipt restores balance to 2,500 |
| Payment after month end, partial allocation, excess, failed refund | Service month and cash month reconcile independently. Failed action leaves no partial writes |
| Support user, front desk, another owner or country requests a document | Denial without revealing names, totals or document contents |
| Past-month correction after issuance, deleted browser state, interrupted deployment | Original document reproducible. Adjustment linked. Operations remain available |

### Decisions before building

1. Approve a fixed monthly pilot per hotel or choose another model. Confirm an actual amount, currency and which legal business will pay.
2. Agree the service start, invoice date and due date. Suggested pilot terms are next full month, invoice after month end and 14 days to pay. No automatic suspension.
3. Decide who can view property sales, verify payments and approve adjustments. Obtain permission to show the required financial totals.
4. Confirm the issuer, required tax and document treatment for the launch jurisdiction, acceptable downtime and backup budget.

No price, tax treatment, provider or automatic enforcement policy has been approved by this document.
