# Phase 06 — Dynamic modules, menus and access preview

**Status: IMPLEMENTATION COMPLETE**  
**Branch:** `feature/tenant-administration-access`  
**Depends on:** Phase 05 user access management

## Goal

Configuration-driven navigation and module policy shared by platform management and tenant workspaces. Ready, entitled and enabled stay independent. Access preview shows a member’s effective menus/operations without impersonation.

## Implemented

### Database
- `db/11-phase06-modules-menus.sql` backfills entitlements from legacy activation and core status when introducing the column. Replaying the migration preserves entitlement decisions and registry dependencies.
- Existing databases apply `db/16-phase06-navigation-registry.sql` for explicit parent overrides, translated menu titles, sidebar icons, and global registry editing privileges.
- `tenant_modules.entitled` separate from `enabled`
- `module_dependencies` (e.g. HOUSEKEEPING → PMS)
- A menu can inherit its registry parent, choose an explicit top-level position, or use a registered top-level group.
- Fresh-install sync in `db/01-schema.sql` / `db/02-demo.sql`

### Backend
- Tenant `POST:module` requires entitled + ready + non-core; dependency checks on enable/disable
- **Manage Business respects module policy:** management permissions are filtered to ready + entitled + enabled modules
- **Business-wide authority** required for `menus.manage` / `modules.manage` writes
- **Pending work gate:** disabling Housekeeping (or revoking entitlement while enabled) blocked while open cleaning tasks remain
- Platform `POST:entitle-module` and a modules list on `business-detail`
- Platform administrators with `tenants.manage` update the display names and dependencies of registered modules. Registry updates validate cycles and existing activations under the same lock as provisioning, entitlement, and activation changes. Readiness, permissions, and routes follow the deployed features.
- New tenants seed core (+ HOUSEKEEPING) as entitled and enabled
- Menu updates validate registered icons and language tags, keep parents at one level, and preserve Administration at the top level. Routes come from the registry.
- Context and Access Preview use the same menu loading and visibility rules. Settings uses the same read permissions in both the API and navigation, including the management index.
- Navigation honors parent override; platform management mode surfaces authorized hidden menus + `management_index` **from the full registry load** (not parent-filtered sidebar rows)
- Permission resolution requires `enabled AND entitled AND ready`
- `GET:user-access` returns `preview_menus`, `preview_ops`, `preview_readonly`
- Access Preview applies operation permissions and reports the business-wide requirement for module and menu writes.

### Frontend
- Settings → **Modules & Services** table (Ready / Entitled / Enabled / dependencies)
- Settings → **Menu management** with ordering, parent choice, visibility, icons, and translated titles. The sidebar uses the browser's language preferences and falls back to the display title.
- User access → **Preview access (read only)** menus + operations
- Platform business details show entitlement actions for ready modules. The **Module registry** page manages names and dependencies.
- Management index in sidebar during platform management mode
- Each denied request clears its cached rows and reloads the workspace's navigation and permissions. The loader handles denials even when a different request fails first and drops data for operations removed from the active page.

### Regression / smoke
- Entitle revoke blocks activation; re-entitle restores
- Hidden menu still allows API; menu absent from context
- Menu parent cycle / nested page-as-parent rejected
- Open housekeeping tasks block module disable and entitlement revoke
- Hotel-scoped `menus.manage` cannot edit business navigation
- Management mode loses housekeeping perms while module is off
- Access preview GET rates allowed when member has `rooms.view`
- Cross-business entitlement isolation via platform management

## Review follow-ups addressed

| Issue | Fix |
|---|---|
| 1. Manage Business bypasses module policy | `filterPermsByTenantModules` in `ResolveManagement` |
| 2. Hotel-scoped menu/module writes | `PermissionTenantWide` required in `PostMenu` / `PostModule` |
| 3. Shutdown with unfinished work | `AssertSafeToDeactivate` (dependents + open HK tasks) on disable and entitle-off |
| 4. Nested parents hide pages | Parent must be top-level group; `management_index` built from full menu load |
| 5. Preview disagrees with API | Preview uses the shared sidebar filter and checks business-wide authority for configuration writes |

## Acceptance mapping

| Criterion | Result |
|---|---|
| Enable entitled ready module for Business A only | PASS |
| Hide menu vs disable module vs revoke permission independent | PASS |
| Tenant cannot enable unentitled/unready or edit registry routes | PASS |
| Shared pages + preview cannot mutate as target | PASS (`preview_readonly`) |
| Dynamic nav / build | PASS |
| Management + module policy alignment | PASS |
| Pending-work shutdown gate | PASS |
| Settings discovery for a scoped viewer, menu inheritance, localization, and icon validation | PASS |
| Module registry authority, dependency cycles, and existing activation protection | PASS |

## Test evidence

| Test / command | Result |
|---|---|
| `go test ./...` and frontend production build | PASS |
| `python tests/regression.py modules`, `access`, and `management` | PASS against disposable PostgreSQL |
| Apply and replay the Phase 06 migrations against legacy PostgreSQL | PASS |
| Management index link, menu and registry editors, and denied refresh | PASS in the browser with simulated API responses |
| Paired `403` and `500` responses in both orders, and removal of an operation from the active page | PASS with simulated responses through the shared loader |

## Known limitations

- The icon catalog comes from registered menu icons.
- The pending-work check covers the current optional operational module, Housekeeping.
