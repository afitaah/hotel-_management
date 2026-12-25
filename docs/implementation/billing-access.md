# HotelHub billing access and shared plans

## Operator workflow

Open **Platform → Subscriptions → Access review** to check current assignments before changing them. Search by company, hotel, member name or login email. **Can see billing** lists managers and viewers. **Include hidden** also lists eligible dashboard members with no billing access. Counts always refer to the whole branch. Suspended businesses and inactive branches retain assignments for review.

**Needs review** shows branches without a manager and branches where someone still has the original owner grant from migration 31. Updating a contact address does not change the origin of a grant. The flag describes the assignment and remains until the permission changes. Opening a review never changes permissions.

Choose **Review access** to preview the old and new level for each affected branch. Leave the multi-branch checkbox off for a single hotel. If a branch has a current or scheduled agreement or unpaid balance, assign a replacement manager before hiding or downgrading the last one. Save only after checking the branch list and entering a reason.

Open **Platform → Subscriptions → Hotels** with the subscriptions.manage capability. Select **Billing access** beside the hotel. Search for an active member who has a dashboard role at that branch. Choose **Edit access**, check the affected branches and confirm a reason. The option for all accessible branches applies only to the current list. Repeat when adding branches.

| Level | What appears under Overview → HotelHub invoices |
| --- | --- |
| Hidden | No billing button, documents, terms or reminders |
| View only | My subscription, authorized branch balances and terms, selected hotel invoices, receipts, downloads and dispute history |
| Billing manager | All viewer features plus own billing contact updates, enabled in-app reminders and opening disputes |

Billing access does not confer hotel permissions, change login email or allow price changes. Access changes are recorded in billing_access_events. Access takes effect on the next API request. A previously downloaded statement cannot be recalled. Replace a departing manager before removing their membership. Disabling their hotel access also removes effective billing access. Assign another eligible manager before scheduling or issuing.

New business owners start hidden. The registration Billing step is available to platform staff with subscriptions.manage. It can grant access to the first branch after confirmation and open plan setup after saving. Registration itself creates no agreement. Review the initial guest tax of zero under **Settings → Hotels** before posting guest charges.

## Scheduling

Create a fixed, commission or hybrid price under **Plans**. Choose **Assign plan** on a hotel. Choose this hotel, selected branches or all currently active branches in that company. Every branch must have a billing manager. Validate the monthly preview and record the customer's acceptance. All shared terms use the same company, currency and start and end dates. The full fixed price is divided into integer cents, with remainder cents assigned by ascending hotel ID. Each hotel computes its own commission and tax, so rounding occurs per branch. Only the allocated portion appears on each branch draft. A group agreement does not enable grouped payments or annual prepayment.

The database rejects the entire schedule on any branch overlap. Future branches do not join automatically. **Stop agreement** applies to all members of a shared term. **Change plan** replaces a single active hotel term from a future month in one transaction. To change a shared plan, review the whole group, schedule its stop and create a successor. These are separate actions. Confirm the successor was saved before leaving. **Schedule next term** supports explicit renewal. No automatic renewal or suspension occurs.

Grace days range from zero through 90. They pause overdue reminders after the due date through the last grace day. They do not move the due date or change amounts. The existing opt-in reminder policy still applies.

## Installation

### Railway rollout

Production billing defaults to off. Deploy the compatible application first with `HMS_BILLING_ENABLED` unset. Verify login, hotel selection and the dashboard. The service never migrates the production database at startup.

For the original pre-billing Railway schema only, take an independent backup and verify recovery. With a trusted database owner connection to the intended database, run the following from the repository root for the approved site. Keep the owner credential outside the application.

```sh
psql -X -1 -v site=site_et -f db/railway-billing-upgrade.sql
```

This runs migrations 27 through 31 atomically and rejects already upgraded sites. For partial upgrades, inspect the installed migrations first. The script preserves existing owner access per branch and creates no operator grants or charges. Review those assignments and grant only the authorized platform operator [subscriptions.manage](platform-subscriptions.md). Set `HMS_BILLING_ENABLED=true` on the corresponding app service after verification. Confirm billing access for that site before enabling invoicing separately. Unset the flag and redeploy to disable billing while preserving hotel operations. Repeat only for separately approved deployments.

Rehearse using `python tests/native.py release-upgrade` with Git history including commit `b3cf442`. This uses disposable data and does not connect to Railway.

### Existing Phase 5 sites

New installations include billing-access.inc. For a site already on migration 30, verify a backup by restoring to an isolated database. Rehearse this command against the restore before applying to the intended site. Use the correct database, schema and schema owner.

```sh
psql -X -w -1 -v ON_ERROR_STOP=1 -v site=public -f db/31-billing-access.sql
```

Existing system owners receive billing manager access for their current assigned branches at migration. Review that list before issuing. New accounts and new branches have no automatic grant. Deploy the matching API and frontend together. Do not roll back to a role-only API after restricting visibility or scheduling shared prices. It could restore unwanted visibility or charge the full price per hotel. Keep billing offline during recovery and reconcile any changes made since backup.

Test separately with `python tests/native.py subscriptions`, `python tests/native.py shared-db` and `python tests/native.py browser`.
