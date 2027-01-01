# Staff and permissions

## Manage staff at a hotel

Open **Administration → Staff management**. Authorized owners can manage staff across the business. Managers can manage eligible employees at their current branch. They cannot assign a manager role, change their own access or manage employees shared across branches.

1. Search **Staff** by name or email. Check the branch and role together. **Cashier** and **Cashier (staff)** can have different permissions.
2. Use **Add member** or **Edit staff** to choose an approved role. Keep the role and branches unchanged when correcting a name.
3. Use **View access** to review an employee's saved access. **Access history** shows recent changes within your scope.

Ask a Platform administrator to review protected accounts and older custom roles. Existing assignments are preserved. Older custom roles are unavailable for new staff assignments until Platform provides an approved replacement.

## Manage roles on System Platform

Enter the business in management mode with access delegation authority. Open **Administration → Access management → Roles**. Use **Create approved staff role** for a role that hotel owners can assign. **Create role** is for assignments managed by Platform. Only Platform can change role permissions, individual grants, menus and modules. Protected roles stay locked.

## Explain an employee's access

Open **View access** from the employee's row, or use **Manage assignments** and then **Manage access**. Choose the branch at the top of the employee record. Access preview shows the saved permissions for that employee at that branch. Unsaved role changes are excluded.

- Choose **Guest accounts**, **Expenses** or **Reports**. Use **Blocked only** to find tasks that need attention.
- Expand a task to see the required permissions, roles and direct grants. A role marked **All branches** applies across the business. A second source can keep access active after one grant is removed.
- Check the menu status separately. Hiding a menu does not revoke permissions.
- Open **Why is a button missing?** for examples of account conditions. This does not load a guest account or perform a transaction. For example, a cashier can take another payment on a settled account while the guest remains checked in.
- Open **What this person can do** for the full permission list. **Preview menus and actions** provides technical details for other services.

If another administrator changes the role or who uses it during review, the editor rejects the stale save. Note your intended changes, reopen the updated role and review its current assignments. **Access history** shows recent role changes within your audit scope. Only newer events contain the permission differences.

## Review a role before editing

**Assigned here** counts people at the current branch, including staff with company-wide access. The role summary counts each person once across the assignments you can see. An inactive employee can still have a role. Reactivation may restore that access.

**No staff are assigned to this role** means the full assignment list was available and empty. **No assignments visible here** means your view is limited. Other branches may still use the role.

Built-in staff templates define fixed permissions. The first assignment can create a copy of a template automatically. Check the employee's assigned role before deciding which one to change.

## Edit permissions on System Platform

1. Choose **Edit role** and check the role name and affected branches. Search by task, old permission name or code. For example, searching for **Post charges** finds **Add charges** under **Guest accounts**.
2. Use **Select section** for one group or **Select all** for all eligible permissions. With a filter, **Select results** and **Clear results** affect only the visible matches. Check the proposed changes before choosing **Apply to draft**.
3. Choose permissions marked **Individual** one at a time. Bulk actions leave these unchanged, including when clearing a selection. Locked permissions stay as they are.
4. Choose **Review changes** to see what will be added and removed. **Back to editing** keeps the draft. **Undo changes** resets the name and permissions. **Save role** applies the changes.

For a cashier, check **View guest accounts**, **Receive payments** and **Add charges** individually as needed. Grant refunds or reversals only if they are part of the job.

## If a cashier cannot take a payment

Check the employee's branch and assigned role first. On an open account, use **Receive payment** to collect part or all of the balance. Checked-in guests may also pay any extra amount as credit without checking out. Later charges reduce the credit automatically. Refund any unused credit before checkout. To add a charge, the guest must be checked in and the account open. Refunds and reversals are separate permissions.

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
