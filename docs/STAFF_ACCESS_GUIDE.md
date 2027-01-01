# Staff and permissions

Open **Administration → Staff & permissions**. The available tabs and actions depend on your access at the selected branch.

## Who can edit a role?

Only a System Platform administrator with access delegation authority can change an existing role. Open the business in management mode, choose the branch, then open **Administration → Staff & permissions → Roles**. Review the assigned people and branches before choosing **Edit role**. Protected roles remain locked.

In hotel sessions, including hotel owners, **Page access** is read-only. Existing permissions to create a new role, assign staff or remove an assignment still apply. A stored legacy permission to edit roles cannot override this rule.

## Find an employee

1. Open **Staff** and search by name or email.
2. Check the branch under the employee’s role. An employee can have different roles at different branches.
3. Select the role name to see the role that employee actually uses. For example, **Cashier** and **Cashier (staff)** can have different permissions.
4. If available, use **View access** to inspect that employee's assignments and additional permissions. Check the selected branch before making changes.

| I want to… | Use | Who is affected? |
| --- | --- | --- |
| Correct a name | **Edit staff** | One employee. Leave the selected role and branches unchanged. |
| Assign an existing role | **Edit staff** or **Manage assignments** | The selected employee and branches. |
| Change what a role allows | **Roles → Edit role** | Everyone assigned that role, including people at other branches. |
| See recent changes | **Access history** | Read-only. The list reflects your access. |

## Explain an employee's access

Open **View access** from the employee's row, or use **Manage assignments** and then **Manage access**. Choose the branch at the top of the employee record. Access preview shows the saved permissions for that employee at that branch. Unsaved role changes are excluded.

- Choose **Guest accounts**, **Expenses** or **Reports**. Use **Blocked only** to find tasks that need attention.
- Expand a task to see the required permissions, roles and direct grants. A role marked **All branches** applies across the business. A second source can keep access active after one grant is removed.
- Check the menu status separately. Hiding a menu does not revoke permissions.
- Open **Why is a button missing?** for examples of account conditions. This does not load a guest account or perform a transaction. For example, a cashier who can receive payments will still see no payment button on a settled account.
- Open **What this person can do** for the full permission list. **Preview menus and actions** provides technical details for other services.

If another administrator changes the role or who uses it during review, the editor rejects the stale save. Note your intended changes, reopen the updated role and review its current assignments. **Access history** shows recent role changes within your audit scope. Only newer events contain the permission differences.

## Review a role before editing

**Assigned here** counts people at the current branch, including staff with company-wide access. The role summary counts each person once across the assignments you can see. An inactive employee can still have a role. Reactivation may restore that access.

**No staff are assigned to this role** means the full assignment list was available and empty. **No assignments visible here** means your view is limited. Other branches may still use the role.

**Staff templates and custom roles** lists options for assigning staff. A template describes a starting set of permissions. Check the employee's assigned role before deciding which one to change.

## Edit permissions

1. Choose **Edit role** and check the role name and affected branches. Search by task, old permission name or code. For example, searching for **Post charges** finds **Add charges** under **Guest accounts**.
2. Use **Select section** for one group or **Select all** for all eligible permissions. With a filter, **Select results** and **Clear results** affect only the visible matches. Check the proposed changes before choosing **Apply to draft**.
3. Choose permissions marked **Individual** one at a time. Bulk actions leave these unchanged, including when clearing a selection. Locked permissions stay as they are.
4. Choose **Review changes** to see what will be added and removed. **Back to editing** keeps the draft. **Undo changes** resets the name and permissions. **Save role** applies the changes.

For a cashier, check **View guest accounts**, **Receive payments** and **Add charges** individually as needed. Grant refunds or reversals only if they are part of the job.

## If a cashier cannot take a payment

Check the employee's branch and assigned role first. The account must be open with an outstanding balance to take a payment. To add a charge, the guest must be checked in and the account open. Refunds and reversals are separate permissions.

## Check page access

When a task needs a page outside this role, check the employee's other roles and direct grants at the branch. **Add required access** adds only the named permission to the draft. Everyone assigned this role could receive the extra access. Check **Review changes** before saving.

## Financial permissions

The separate controls appear after your company switches to the new financial permissions. Until then, viewing guest accounts also allows financial reports through the dashboard. Viewing, recording and voiding expenses together allow edits and category renames.

| Task after the switch | Permissions needed |
| --- | --- |
| Record an expense or add a category | View expenses and Record expenses and add categories |
| Correct a paid expense | View expenses and Edit expenses |
| Rename a category across existing expenses | View expenses and Rename expense categories |
| Void a payment recorded as an expense | View expenses and Void expenses |
| Read revenue, payment and balance reports | View dashboard and View financial reports |
| Read expense reports | View dashboard, View financial reports and View expenses |
| Download a financial report as Excel or PDF | Access to that report and Export financial reports |

A cashier can take payments without seeing hotel-wide financial reports. Export controls govern downloads in HotelHub. Anyone who can read a report can still copy the information on screen.
