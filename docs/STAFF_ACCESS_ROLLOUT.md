# HotelHub | Staff & permissions

**Current policy** — Role creation and editing are restricted to authorized System Platform sessions. Keep branch editor rollout flags unchanged. The historical pilot steps below do not authorize hotel access to the editor. See [Staff and permissions](STAFF_ACCESS_GUIDE.md).

**Historical release plan · Ethiopia and Somalia · Baseline c35305c**

An owner should be able to answer three questions before saving. Who can do this? At which branch? What else will change?

## 1. Audit existing roles, duplicates and effective access

- Take a consistent, encrypted backup of the shared database before any migration. Include both country schemas, shared objects, grants and the role definitions needed for recovery. Keep credentials and exports outside Git. Record a checksum and the recovery point.
- Restore into an isolated environment with email and external jobs disabled. Run the checks below against the restored copy. Record restore duration and verify that each runtime role can access only its own site.
- Capture a read-only baseline by country, business, branch, user ID and role ID. Include inactive staff, branch and company assignments, direct grants, revocations, delegation rules, protected roles, module settings, menu visibility and audit history. Compare actual allowed actions as well as stored permission codes.
- Reproduce a cashier session in the restored copy. Compare open, settled and closed accounts. Check both the visible controls and direct API responses. Record the exact cause of any missing action before proposing access changes.

**Exit check** — Restore succeeds and baseline checks are repeatable. No production writes in this phase.

## 2. Unify staff and role management

Use one Administration entry called **Staff & permissions**. Show **Staff**, **Roles** and **Access history** as tabs. Keep existing links working and preserve the current boundaries between owners, managers and platform staff.

Start with staff search. Show branch, account status and actual assigned roles. **View access** opens the employee's permissions for the chosen branch. **Change role** changes an assignment. **Edit role** changes the role for everyone who uses it. Keep those actions separate.

On the Roles tab show role name, source, assigned staff, active staff, branch coverage and permission count. Use actual assignments and stable IDs. Show counts only within the viewer's authority. If coverage is incomplete, say “Other branches may also use this role.” Never report an unknown count as zero.

**Dalsan regression case** — The reviewed snapshot had two assignments on Cashier (staff), one active, and none on Cashier. Only the latter included reversal and expense void permissions. Recheck at runtime. Keep both records. Never merge, rename, reset, reassign or delete either based on its name. A template is a starting point for a new role, not a live assignment.

**Exit check** — Choosing the active cashier leads to the correct role ID. Opening and closing the new screens changes no data.

## 3. Redesign the permission editor and simplify English labels

Use a full page with a fixed header, section list, one scrolling content area and a visible action bar. On mobile, switch to collapsible sections. Show a selected count for each section. Display **None selected**, **Some selected** and **All selected** with accessible unchecked, mixed and checked states. Support keyboard navigation and screen readers.

| Control | Behavior |
| --- | --- |
| Search permissions | Match plain English, existing wording, menu name and permission code. |
| Show selected only | Filter the list without changing the selection. |
| Select section / Clear section | Change eligible items in this section only. |
| Select all / Clear all | Show the exact scope and count before applying. |
| Select results / Clear results | While filtering, change matching items only. Keep hidden selections. |
| Undo changes | Restore the original draft without writing to the database. |
| Review changes | Show additions, removals, affected people and branches before saving. |

Keep protected, unavailable and out-of-scope items out of bulk changes. Require individual selection for refunds, reversals, voids, closing the day, access administration and other high-impact actions. Show skipped items and why. Preserve unknown and legacy permissions unless explicitly changed through an authorized operation. Never let a filtered view replace the complete permission set.

**Exit check** — Test partial selection, search, clear, undo, zero results, keyboard operation and narrow screens. A role must retain at least one permission. Cancel and navigation away must offer a way to discard or keep an unsaved draft.

### Permission labels

Group by the navigation staff use. Keep the underlying codes stable in the first release. Search should still find “folio”, “tariff” and other familiar terms.

| Section | Current code | Suggested label |
| --- | --- | --- |
| Overview | dashboard.view | View dashboard |
| Guest accounts | folios.view | View guest accounts |
| Guest accounts | payments.collect | Receive payments |
| Guest accounts | folios.charge | Add charges |
| Guest accounts | payments.refund | Refund guest credit |
| Guest accounts | folios.reverse | Reverse a charge or payment |
| Expenses | expenses.view | View expenses |
| Expenses | expenses.create | Record expenses and add categories |
| Expenses | expenses.void | Void expenses |
| Special pricing | rates.update | Edit room rates |
| Reservations | reservations.rate_override | Change the nightly rate on a booking |
| Stay management | stays.check_in / stays.check_out | Check guests in / Check guests out |
| Night audit | night_audit.close | Close the business day |
| Staff | members.deactivate | Deactivate staff accounts |
| Roles | roles.revoke | Remove assigned roles |

Until permissions are separated, show the full effect of a selection. Viewing guest accounts can also allow financial reports. Viewing, recording and voiding expenses together currently allow expense edits and category renames. Include Expenses in the page access editor and its server allowlist together. Keep legacy codes visible under **Existing access** with an explanation.

**Exit check** — Every existing code has a label or safe fallback. A wording-only release produces zero changes in effective access.

## 4. Check dependencies and separate financial permissions

Offer **Add required access** when a task needs a page the role cannot open. Explain the extra access and require consent. Check other roles and direct grants before reporting a missing permission. Never grant access silently.

### Financial permissions

Build this behind a feature flag in the same release. Keep compatibility rules active until checks pass. Proposed permissions include **Edit expenses**, **Rename expense categories**, **View financial reports** and **Export financial reports**. Do not display a permission as enforceable until all related APIs, reports and export paths enforce it.

- Add new codes and compatibility logic first. Keep old role IDs, assignments and permission rows intact. Make the migration repeatable.
- Calculate old and proposed decisions for each employee and branch. Include combined permissions from multiple roles and individual grants. Never translate a single broad permission into new rights for everyone.
- Preserve existing access through compatibility rules until the mapping is verified. Require explicit owner approval for any intended access change. Keep template defaults consistent for newly created roles only.
- If an owner later chooses to consolidate roles, show the exact access difference, affected branches and employees first. Keep the old role and history for recovery. Never consolidate automatically.

**Exit check** — No unexplained access gains or losses in either country. Verify view, create, edit, void, reports and exports independently.

### Phase 4 activation and rollback

1. Leave `HMS_SPLIT_FINANCE_TENANTS` empty during deployment. Apply `db/41-financial-permissions.sql` as the schema owner with `app_schema` set separately for each site. It only registers codes and can be repeated.
2. Run the staff audit on a restored copy. Review `finance_before` and `finance_proposed` per employee and branch. The proposed result assumes the switch is enabled with the grants present in that copy. Review inactive accounts separately before reactivation.
3. Rehearse owner-approved grants on the copy, including protected owners, staff templates, direct grants and new hires. Check management sessions separately. An expense-only reviewer would gain revenue visibility if given financial report access. Hold activation for any incompatible or unexplained differences. Repeat the audit after staging approved changes.
4. After approval and reconciliation, list only the approved tenant UUIDs in `HMS_SPLIT_FINANCE_TENANTS`, separated by commas. Confirm each UUID is unique across both sites. This affects every branch in each listed tenant. Test reports, dashboard totals, exports and expense actions under actual staff roles.
5. To return to compatibility rules, remove the affected UUIDs and restart the service. Keep the added codes and grants. Recheck legacy permissions, including any changes made after activation.

## 5. Preview employee access and explain unavailable actions

Use the same server authorization rules as actual requests. Show role assignments, direct grants, branch coverage, module availability and menu visibility separately. A hidden menu does not establish that an API action is denied. Restrict previews to authorized staff and never impersonate the employee.

| Situation | Message |
| --- | --- |
| No one uses the selected role | No staff are assigned to this role. |
| Multiple roles provide access | This person still has access through another role. |
| Charge requires check-in | You can add charges after check-in. |
| Guest owes nothing | There is no outstanding balance. |
| Closed account | This guest account is closed. |
| Missing permission | Ask an administrator for “Receive payments” at this branch. |
| Role changed during editing | Someone updated this role. Reload and review the latest changes. |

On save, recheck the actor's authority, role protection, affected branches and current revision under a lock. Reject stale drafts. Verify the impact again if assignments changed during review. Apply the approved changes and an audit event in one transaction. Show who changed what, where and when. Preserve the original draft after a failed save.

**Exit check** — Exercise authorized and denied requests, simultaneous edits, direct grants, unavailable modules and company-wide roles. Verify that staff outside the selected scope remain unchanged.

## 6. Test, migrate and deploy once for both countries

1. Rehearse on the restored copy. Run Go, frontend, browser and database tests. Include a cashier, branch manager, owner, inactive employee, multi-branch user and restricted administrator.
2. Compare pre- and post-migration records by stable ID for staff, roles, assignments, individual grants, reservations, guest accounts, payments, receipts, expenses and history. Compare payment and expense totals by country, branch, currency and business day. Use a consistent snapshot so normal hotel activity is excluded from the comparison.
3. Ship one shared application build for both countries with the new editor initially disabled. Enable it for a pilot branch, verify both country routes, then expand. An editor pilot must never bypass the cross-branch review for shared roles.
4. Stop rollout for any unexplained permission difference, missing record, financial mismatch, failed isolation check or unavailable owner access. Disable the new editor and restore the previous compatible application. Keep additive schema changes and legitimate new transactions intact.
5. For an incorrect access change, reverse only the affected changes after checking subsequent edits. For data damage, restore to a separate database and reconcile later transactions before any production recovery. Never overwrite current production with an older snapshot as a routine rollback.

**Release evidence** — Record the commit, restore result, access comparison, financial comparison, browser checks, authorization tests and rollback rehearsal. Keep sensitive evidence in restricted storage.

### Production editor switch

Existing role changes are restricted to System Platform management sessions with access delegation and role update authority. These sessions use the full editor. Hotel sessions cannot edit existing roles regardless of the rollout switch. For authorized hotel role creation, production uses the classic permission dialog when the rollout table is absent. Migration 042 adds one row per site, initially disabled. The application role has read access only. Run db/42-staff-editor.sql with the same site schema and app role used by the expense migration. Do not repeat migration 039. Migration 041 registers financial codes without assigning them. Leave HMS_SPLIT_FINANCE_TENANTS empty for this rollout.

For the pilot, set enabled to false and pilot to one active hotel's UUID. Verify the selected branch and an unselected branch in separate settings requests. Set enabled to true and pilot to NULL for the site after checks. To roll back the editor set enabled to false and pilot to NULL and reload settings. This changes only the editor interface. It never limits the scope of an existing shared role.

The isolated restore audit now replays the catalog and rollout table twice and checks owner settings, pilot selection, fallback and expansion. It compares existing records, balances and effective rights before and after. The comparison excludes the four new catalog definitions and includes all actual grants.
