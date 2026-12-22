# Phase 09 — Laundry catalogue pilot

Laundry is an optional module. Each hotel maintains its own catalogue of active and retired services. A service has a unique code within the hotel, a name, a pricing unit and a unit price in the business currency. A service can be priced per item, kilogram or load. Staff can enter a zero price or a nonnegative amount with up to two decimal places.

[Migration 21](../../db/21-phase09-laundry-catalogue.sql) adds the catalogue and its registry entries. The same schema is used for fresh installs. Laundry starts unentitled and disabled. Applying the migration assigns no new permissions to existing roles. The pilot covers catalogue maintenance. Orders, collection and delivery, and folio charges are outside the pilot.

## Enable the pilot

1. Apply migration 21 to the approved test database and start the matching API and frontend.
2. In the platform business detail, use **Modules & Services entitlement** to entitle Laundry for the selected business.
3. Enter **Manage Business** for the chosen hotel. Open **Administration → Modules** and enable Laundry. The module depends on **Rooms & Front Office** (`PMS`).
4. In **Administration → Roles**, create a custom role with **View laundry services** and any required write permissions. Use **User access** to assign it to staff for the chosen hotel. Add a separate assignment for each additional hotel they serve.
5. Open **Laundry** in Manage Business and in the assigned staff member’s workspace. Verify the selected hotel, menu and available actions before entering services.

Users can hold several roles. The existing platform access delegation capability governs additional Owner assignments. Platform staff need workspace entry and configuration capabilities to maintain the catalogue in Manage Business.

| API operation | Permission | Input |
| --- | --- | --- |
| `GET /api/hms/laundry-services` | `laundry.view` | Selected workspace hotel |
| `POST /api/hms/laundry-services` | `laundry.create` | `code`, `name`, `unit` (`ITEM`, `KG`, `LOAD`), `price` |
| `POST /api/hms/laundry-service-update` | `laundry.update` | `id`, current `version`, `name`, `unit`, `price` |
| `POST /api/hms/laundry-service-status` | `laundry.deactivate` | `id`, current `version`, `active` as a boolean |

The API normalizes service codes to uppercase and keeps them fixed after creation. A duplicate code or a stale version returns a conflict. Retired services retain their data and can be restored. Successful writes record the actor, hotel, service code, request ID and change in the audit trail. Access denials are recorded in protected server logs.

## Checklist for the next module

1. Define the workflow, business rules, dependency modules and required scope. Add an outlet, department or warehouse scope when the workflow requires it. Validate every scope against its tenant and hotel.
2. Add a stable module code, menu and reviewed permission codes to the registry. Keep tenant entitlement and activation off by default. Set readiness when the workflow and its dependencies are ready.
3. Add a forward migration and update the fresh schema. Define keys and constraints, tenant row policies and application-role privileges. Check existing data and verify the upgrade on a disposable copy.
4. Put the domain logic in a dedicated Go package. Register each operation in [operations.go](../../backend/internal/server/operations.go). Add approved management-mode permissions and operations, and update access previews for the feature.
5. Add the React screen and its route to the shared workspace and navigation. Let entitlements, activation, permissions and hotel assignments drive visibility. Define an import schema, preview and validation if import is part of the workflow.
6. Record successful changes with business-readable targets and verified scope. Test validation, retries and concurrent edits, scoped allow and deny paths, and audit attribution. Run the existing regression groups and document the rollout and activation steps.

## Future backlog

Pending module work includes department, outlet and warehouse access scopes, payment gateways, restaurant POS and kitchen, inventory and procurement, accounting and profit reporting, maintenance, HR, events, guest portal, channel integrations, subscription billing, and administration requests and approvals.

## Release status

Local verification passed with Go tests, Go vet, the Vite build and all six API regression groups on a fresh disposable database. The Laundry group also passed after applying migration 21 to a pre-pilot fixture. It checks the catalogue rules, scoped role combinations, module access, successful audit events and isolation between hotels and businesses. Denied requests appeared in the protected API log.

The browser run verified entitlement and activation, a custom role added to an existing receptionist, a second Owner assignment, and catalogue creation, editing, retirement and restoration. It also verified a read-only member could reload the Laundry bookmark.

Staging acceptance, pilot business approval and activation are pending.
