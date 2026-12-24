# Fixed monthly subscriptions · Phase 2

For issuing a draft, recording payments and handling corrections, see [Invoices and receipts](platform-invoices.md). The Drafts tab retains the original calculation even after issue.

For a percentage or a combined base and percentage, follow [Phase 4](platform-commission.md). The fixed plan workflow below is unchanged.

## Operator guide

1. Open **Platform → Subscriptions → Plans → Create plan**. Enter a unique name and monthly fee. The choices follow registered businesses in this platform. The pilot supports ETB and USD. A plan is an immutable price version. Use a new name for a changed price.
2. In **Hotels**, search by business, hotel or code. Select **Assign plan**. Review the payer, hotel, matching currency, first service month and duration. The registered business pays for this one hotel.
3. Obtain the authorized owner's written acceptance outside HotelHub. Store a document reference in the form and confirm you verified it. Keep the document in approved storage. Do not paste private documents, bank details or passwords. The checkbox records the operator's attestation only.
4. Choose **Schedule agreement**. The first eligible month is the next full calendar month in the hotel's local timezone. The suggested term is 12 months, adjustable from 1 to 60. No automatic renewal. Schedule another term to renew. Overlapping service is blocked.
5. After a service month ends, choose **Review draft** under the hotel. Confirm the stored payer, plan and fee. **Save draft** stores the earliest outstanding completed month. Repeat for any later months. Open **Drafts** to see the results. Each draft is a review record before any software taxes. No document is issued, sent or collected.
6. To end early, choose **Stop agreement** and select the first future month without service. Choosing its scheduled first month cancels an agreement before it starts. The stop can be recorded once. Review carefully before confirming. Earlier terms remain available. Deactivating a hotel does not stop an agreement and stopping a subscription does not interrupt hotel operations.

For example, a January–March agreement for ETB 1,000 per month makes the January draft available on 1 February. It remains ETB 1,000 with zero room sales or delayed night audits. A stop effective 1 March leaves January and February eligible. The separate revenue calculator has no effect on these terms.

## Installation and access

Fresh installations include the tables through [01-schema.sql](../../db/01-schema.sql) and [subscriptions.inc](../../db/subscriptions.inc). Keep the include file alongside the schema when packaging. Demo accounts created by the local seeds have the permission. Initial production administrators do not.

For an existing installation, back up and verify recovery first. Use a trusted owner connection and confirm the target database and schema. Run once for each approved site before enabling the UI. Existing Phase 1 grants are preserved. Skip 26-hotel-sales.sql when using this upgrade. The target must already have platform_capabilities and the btree_gist extension. Use the existing schema owner. The migration fails on duplicate tables.

From the repository root, with the appropriate PG connection variables set, this example targets local public only.

```sh
psql -X -w -1 -v ON_ERROR_STOP=1 -v site=public -f db/27-subscriptions.sql
```

The other local schema is somalia. Production schemas are site_et and site_so. Verify each separately. Never run a new installation script or demo seed on a populated site.

The subscriptions.manage permission controls plans, agreement scheduling, stops and draft creation for all real hotels in that country. It does not grant hotel_sales.view. The example below uses psql with the same verified owner connection. Replace public with the approved schema. Check the returned ID matches the intended operator. On conflict, verify existing access.

```sql
\set ON_ERROR_STOP on
\set site public
\prompt 'Approved platform user UUID ' operator_id
INSERT INTO :"site".platform_capabilities(user_id,capability)
SELECT id,'subscriptions.manage' FROM :"site".users
WHERE id=:'operator_id'::uuid AND platform_admin AND active
ON CONFLICT DO NOTHING RETURNING user_id;
```

For revocation use the same verified variables.

```sql
DELETE FROM :"site".platform_capabilities
WHERE user_id=:'operator_id'::uuid AND capability='subscriptions.manage'
RETURNING user_id;
```

Deploy the compatible web build and refresh the session. Check a permitted operator, a denied user and a hotel with no agreement. To roll back, revoke the permission and use the previous application build. Preserve the additive tables, draft records and terms.

## Regression checks

Run these from the repository root on a development machine with Go, Python, PostgreSQL tools and frontend dependencies. Native tests use a disposable database and temporary API ports. The browser suite needs playwright-core and headless Edge.

```sh
python tests/native.py subscriptions
python tests/native.py shared-db
python tests/native.py browser
```

The subscriptions scenario rehearses the upgrade on populated data and simulates two elapsed periods. It also checks permission denial, overlap protection, concurrent draft requests, the exclusive end month and historical snapshots. The shared database scenario checks country visibility. The browser scenario creates a fixed plan, schedules an agreement, checks responsive widths and cancels the agreement.
