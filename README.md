# HotelHub — Hotel Management System

**Developer handbook and system specification**  
**Product:** HotelHub – Hotel Management System  
**Slogan:** One Platform. Complete Hotel Management.  
**Source release:** v0.2.0 (modular backend / local MVP)  
**Stack:** React 18 · Go 1.23 · PostgreSQL 16 · Docker Compose  
**Audience:** developers, technical leads, hotel administrators and implementation teams

> **Release status:** This handbook documents the HotelHub modular source (historically packaged as `Haven_HMS_Modular_v0.2.zip`). It also defines the intended future product. The current code is an initial PMS and SaaS foundation, not a complete hotel ERP or a production-certified release. A real dependency build, PostgreSQL integration run and Docker end-to-end test have not yet been verified. Items labeled **planned** or **recommended** are not existing features.

## Table of contents

1. [Product scope and current status](#1-product-scope-and-current-status)
2. [Quick start on Windows and Cursor](#2-quick-start-on-windows-and-cursor)
3. [Configuration and local development](#3-configuration-and-local-development)
4. [System architecture](#4-system-architecture)
5. [Project structure](#5-project-structure)
6. [Multi-tenancy and access isolation](#6-multi-tenancy-and-access-isolation)
7. [Authentication and role management](#7-authentication-and-role-management)
8. [Modules and dynamic menus](#8-modules-and-dynamic-menus)
9. [Hotel operations and user guide](#9-hotel-operations-and-user-guide)
10. [Database design](#10-database-design)
11. [API reference](#11-api-reference)
12. [Frontend implementation](#12-frontend-implementation)
13. [Development conventions and extension guide](#13-development-conventions-and-extension-guide)
14. [Testing and acceptance](#14-testing-and-acceptance)
15. [Troubleshooting and routine operations](#15-troubleshooting-and-routine-operations)
16. [Production readiness and deployment](#16-production-readiness-and-deployment)
17. [Complete product roadmap](#17-complete-product-roadmap)
18. [Developer checklist](#18-developer-checklist)
19. [Complete source tree](#19-complete-source-tree)

## 1. Product scope and current status

HotelHub is a reusable, configurable multi-tenant SaaS hotel platform. One independent hotel company is one tenant. Each tenant can operate one or more hotels. Employees can have multiple roles, each assigned to all hotels within the tenant or a particular hotel. All hotel operations use a common backend and database. Platform UI uses HotelHub branding; each hotel workspace shows that hotel’s name and a **Powered by HotelHub** attribution.

### 1.1 Product components

- **PMS (Property Management System):** reservations, rooms, guests, check-in/out, housekeeping and nightly room charges.
- **POS (Point of Sale):** restaurant, bar, kitchen and room-service sales — planned.
- **ERP:** accounting, inventory, procurement, HR, maintenance and assets — planned.
- **CRM and guest experience:** guest profiles exist; loyalty, online booking and self-service are planned.
- **SaaS platform:** tenant provisioning, tenant activation, scoped access and configurable menus exist; commercial subscriptions, plan entitlements and billing are planned.

### 1.2 What exists in v0.2

| Area | Current implementation | Not yet implemented |
| --- | --- | --- |
| Platform | Tenant list, create tenant with owner and first hotel, suspend/reactivate | Platform analytics, plans, SaaS invoices, configurable global registry UI |
| Multi-tenancy | Shared PostgreSQL schema, membership checks, RLS and hotel-scoped authorization | Dedicated tenant database deployment, custom domains, verified cross-tenant invitations |
| Identity | Email/password, opaque sessions, logout, workspace selection | MFA, SSO, password reset/change, invitation workflow |
| RBAC | Custom roles, granular permissions, multiple assignments, tenant or hotel scope | Department/outlet scope, delegated administration, approval thresholds |
| Modules | Core protection and optional housekeeping switch | Subscription and hotel-level switches, dependency graph |
| Navigation | Tenant-level rename, order and visibility; permission-based menus | New global menu creation UI, arbitrary nesting, translations, per-role menu overrides |
| Hotels | Create and list multiple hotels | Full property profiles, hotel edit/deactivate UI, departments and outlets |
| Rooms | Create room types, base rates, capacity, rooms, occupancy board | Rate calendars, room blocks, amenities, room edit, maintenance status |
| Guests | Tenant-shared basic guest directory and registration | Guest ID documents, companions, duplicate detection, CRM |
| Reservations | One room, one guest, fixed nightly rate, cancel/no-show, check-in/out | Multi-room/group booking, extension, transfer, availability calendar |
| Billing | One folio per reservation, manual charges/payments, full non-room entry reversal | Fiscal invoices, taxes, credit notes, multiple folios, gateway verification |
| Housekeeping | Checkout cleaning, start/finish, alternative room-ready action | Staff assignment, cleaning schedules, inspection approval |
| Night audit | Resolve blockers, idempotent nightly room posting, close date | Cashier reconciliation, full accounting close and statutory reports |
| Reports | Hotel dashboard, seven date-filtered reports, Excel and PDF downloads | Consolidated multi-hotel reports, historical inventory snapshots |
| Restaurant/ERP | Some planned modules registered but not executable | POS, KDS, inventory, procurement, accounting, HR, events, maintenance |
| Public services | Not implemented | Guest portal, mobile apps, external booking channels |

**Terminology:** implemented means present in the source, not proven to run successfully in the actual deployment environment. Do not represent the demo as a completed production product.

## 2. Quick start on Windows and Cursor

### 2.1 Prerequisites

- Windows PC with Docker Desktop installed and running Linux containers (WSL 2 backend is suitable).
- Cursor or VS Code, and a modern browser.
- Internet access for the first image build and dependency download.
- Python 3 only if running the included HTTP smoke test. Local Go and Node are optional when using Docker exclusively.
- Suggested development capacity: 8 GB RAM or more, with sufficient free disk space for Docker images. This is a recommendation, not a measured minimum.

### 2.2 Open the correct folder

1. Extract the HotelHub source package (historically `Haven_HMS_Modular_v0.2.zip`) into a new folder, separate from the older single-file backend version.
2. Open **hotel-platform** in Cursor using **File > Open Folder**. This is the folder containing `compose.yaml`, `backend`, `frontend`, `db` and `tests`.
3. If Cursor displays Restricted Mode, review the source and trust the workspace only if you trust its contents. Trust is not required merely to read the code.
4. Open **Terminal > New Terminal**. Run the following to confirm you are at the project root:

```powershell
Get-Location
Get-ChildItem
docker version
docker compose version
```

The `Get-ChildItem` output should include `compose.yaml`. If Docker reports it cannot connect to the daemon, start Docker Desktop and check again.

### 2.3 Start the complete application

On first setup, create an ignored `.env` in the project root and fill in the three passwords. For a fresh local database, this PowerShell block generates separate values without displaying them:

```powershell
if (-not (Test-Path .env)) {
    Get-Content .env.example | ForEach-Object {
        if ($_ -match '^([A-Z_]+)=$') { "$($Matches[1])=$([guid]::NewGuid().ToString('N'))" } else { $_ }
    } | Set-Content -Encoding ascii .env
}
```

For an existing database volume, use its current passwords. PostgreSQL applies the bootstrap settings only when the volume is initialized.

```powershell
docker compose up --build -d
docker compose ps
docker compose logs --tail=100 api
```

Open **http://localhost:8088**. The browser uses the Nginx frontend, and Nginx forwards `/api/` requests to the Go service. The Go API and database are not published as host ports in the supplied Compose file.

Confirm API/database connectivity:

```powershell
Invoke-RestMethod http://localhost:8088/api/health
```

Expected successful response:

```json
{"status":"ok"}
```

The health endpoint checks the database connection, not every business operation. A successful health response is only the first verification step.

### 2.4 Demo accounts

All three local seed accounts use `HMS_DEMO_PASSWORD` from your local `.env` when the database is initialized. Enter it manually on the sign-in page.

| Login email | Role | Access |
| --- | --- | --- |
| `platform@demo.local` | Platform administrator | Tenant provisioning and activation; no implicit hotel data access |
| `owner@demo.local` | Owner | Royal Hotel Group, all its hotels and tenant configuration |
| `desk@demo.local` | Receptionist | Royal Hotel Jigjiga only; restricted operational permissions |

Demo tenant: `ROYAL` / Royal Hotel Group. Hotels: `JIG` / Royal Hotel Jigjiga and `ADD` / Royal Hotel Addis Ababa. Jigjiga contains 12 sample rooms, two room types (Standard ETB 2,500 and Deluxe ETB 3,500), two guests and one confirmed reservation. Addis Ababa starts without sample rooms. Each hotel's date is stored in the database and does not automatically follow the calendar once the system runs.

### 2.5 Stop, restart and rebuild

```powershell
docker compose stop                 # Stop containers, retain them and data
docker compose start                # Restart stopped containers
docker compose down                 # Remove containers/network, retain named DB volume
docker compose up --build -d        # Rebuild after source changes
docker compose logs -f api           # Follow logs; Ctrl+C stops log viewing
```

**Never run `docker compose down -v` on a database containing important data.** It deletes the named volume, including tenant records and transactions. For an intentionally disposable demo only, `docker compose down -v` followed by `docker compose up --build -d` resets the database and seeds it again.

## 3. Configuration and local development

### 3.1 Exact source stack

| Component | Version / implementation in source |
| --- | --- |
| Frontend | React / React DOM 18.3.1, JavaScript JSX |
| Bundler | Vite 5.4.21 |
| Frontend build image | Node 22 Alpine |
| Styling | Custom CSS, SVG icon paths; no Tailwind/Ant Design dependency yet |
| Go | Go 1.23, standard `net/http` ServeMux |
| Database driver | `github.com/jackc/pgx/v5` v5.7.2, pgxpool |
| PostgreSQL | `postgres:16-alpine`, `pgcrypto`, `btree_gist` |
| Proxy | `nginx:alpine` (floating tag; pin an approved version for production) |
| Go runtime image | Alpine 3.21; runs as non-root user `hms` |
| Tests | Go testing package and Python standard library HTTP script |

The code uses pgx, not SQLx, and JavaScript, not TypeScript. A move to TypeScript or another UI library is a future engineering choice, not necessary for startup.

### 3.2 Environment and ports

| Key / setting | Current local value | Purpose |
| --- | --- | --- |
| `POSTGRES_DB` | `hms` | Database name |
| `POSTGRES_USER` | `hms_owner` | Bootstrap/database owner |
| `POSTGRES_PASSWORD` | Set in `.env` | Local database owner password |
| Runtime DB role | `hms_app` | Restricted application role created by SQL |
| `HMS_APP_PASSWORD` | Set in `.env` | Runtime database role password |
| `HMS_DEMO_PASSWORD` | Set in `.env` | Password for the local seeded accounts |
| `DATABASE_URL` | `postgres://hms_app:<HMS_APP_PASSWORD>@db:5432/hms?sslmode=disable` | Required Go connection setting inside Compose |
| `HTTP_ADDR` | `:8080` (default) | Go HTTP listener |
| `web` published address | `127.0.0.1:8088` | Browser entry point |
| Database port | `5432` internal only | PostgreSQL service |
| `HMS_URL` | `http://localhost:8088` for smoke | Base URL for the test scripts. Regression requires an explicit URL. |
| `pgdata` | Docker named volume | Persistent DB storage |
| Tenant defaults | `ETB`, `Africa/Addis_Ababa` | Stored on tenant record; no UI editor yet |

Docker Compose loads local settings from `.env`. The tracked `.env.example` lists the required settings without passwords. For local database passwords, use letters, digits, hyphens, or underscores so the connection URL can be assembled directly. Go reads its configuration from process environment variables. Production should use external secrets and a TLS-enabled database connection.

### 3.3 Run the full stack directly on Windows

Install Go 1.23 or newer, Node 22 with npm, and PostgreSQL 16 or 17 with the command-line tools (`initdb`, `pg_ctl` and `psql`) on your PATH. Run these commands from the project root. This setup uses a dedicated PostgreSQL instance on `127.0.0.1:55432` with database files in `.local/postgres`.

Start and initialize the database:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/start-local-db.ps1
```

The script creates `.env` with generated passwords when needed, then creates the schema and demo accounts on the first run. Reuse the same `.env` for an existing local database.

Start the Go API from the project root in either PowerShell or Git Bash:

```powershell
cd backend
go run ./cmd/api
```

When `DATABASE_URL` is unset, the API reads `HMS_APP_PASSWORD` from the project `.env` and connects to the local PostgreSQL instance on port 55432.

Start the React frontend in another terminal:

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173) and sign in using a demo email from Section 2.4 and the value of `HMS_DEMO_PASSWORD` from your local `.env`. Vite forwards `/api` to the Go API on `127.0.0.1:8080`.

For a quick check from the project root, use this command in Git Bash or PowerShell.

```bash
python tests/smoke.py --url http://127.0.0.1:5173
```

The check makes one read-only request through Vite to the API, which pings PostgreSQL.

Press Ctrl+C in the Vite and Go terminals to stop them. To stop the dedicated database while retaining its data, run `pg_ctl stop -D ".local/postgres" -m fast` from the project root.

## 4. System architecture

### 4.1 Logical architecture

```mermaid
flowchart TD
    P[Platform administrator] --> W[React web application]
    O[Hotel owner or administrator] --> W
    S[Authorized hotel staff] --> W
    W --> N[Nginx or Vite development proxy]
    N --> G[Go HTTP JSON API]
    G --> A[Authentication and workspace authorization]
    A --> R[Permission and module checks]
    R --> D[Domain services]
    D --> DB[(PostgreSQL with tenant RLS)]
    D --> AU[Audit record in the same transaction]
    AU --> DB
```

This is a **modular monolith**: one Go deployment with domain packages, one React application with platform and hotel workspaces, one PostgreSQL database. It is intentionally not microservices. The frontend and backend are independently built and packaged in Docker containers.

### 4.2 Request lifecycle

1. Browser sends a request to `/api/...`; the reverse proxy forwards it to Go.
2. `server.Handler()` dispatches an allowed HTTP method and path.
3. For tenant operations, `auth.Identity()` resolves the bearer token against a valid, unexpired session and active user.
4. The server parses JSON (writes) and starts a pgx transaction.
5. `access.Resolve()` sets transaction-local `app.tenant_id`, validates active membership, tenant, hotel and a matching role assignment.
6. Effective permissions are computed from matching roles, enabled tenant modules and ready global modules.
7. `server.dispatch()` checks the endpoint's required permission and calls the registered domain function.
8. SQL runs with the same scoped transaction; a successful POST inserts an audit record in that transaction.
9. Commit succeeds and a JSON response is returned; any error rolls back.

Platform provisioning uses a separate `platform_admin` authorization check and explicitly sets tenant scope when it creates tenant data. Global login and workspace discovery are separate from hotel operations. Client-supplied headers are requested context, not proof of access.

### 4.3 Backend design principles

- Keep `cmd/api/main.go` limited to startup, config, DB connection and HTTP server lifecycle.
- Keep permissions and route dispatch centralized, and place business rules in domain packages.
- Use parameterized SQL through pgx, never interpolate user data into SQL.
- Pass validated `access.Scope` and the current transaction into domain operations.
- Keep business invariants in both service validation and database constraints where possible.
- Extend the current modular design toward typed request DTOs, repositories and domain-specific handlers as complexity increases; those layers are not fully separated today.

## 5. Project structure

```text
hotel-platform/
├── backend/
│   ├── cmd/api/main.go
│   ├── internal/                 # 23 internal packages
│   ├── ARCHITECTURE.md
│   ├── Dockerfile
│   └── go.mod
├── frontend/
│   ├── src/main.jsx              # React entry point
│   ├── src/app/                  # App shell and workspace navigation
│   ├── src/features/             # Feature screens
│   ├── src/shared/               # API, hooks, formatting and reusable UI
│   ├── src/style.css             # Responsive design system
│   ├── .dockerignore
│   ├── Dockerfile
│   ├── index.html
│   ├── nginx.conf
│   ├── package.json
│   └── vite.config.js
├── db/
│   ├── 01-schema.sql             # Schema, permissions, menu registry, grants, RLS
│   └── 02-demo.sql               # Local fixtures and known demo users
├── tests/
│   ├── smoke.py                  # Read-only health check
│   └── regression.py             # Selectable API scenario groups
├── compose.yaml
├── design-preview.html          # Standalone illustrative design, not live data
├── SOURCE_TREE.txt
└── README.md                    # This handbook
```

### 5.1 Backend package responsibility

| Package under `backend/internal/` | Responsibilities |
| --- | --- |
| `access` | User identity type, tenant/hotel scope, effective permission resolution |
| `audit` | Tenant audit listing |
| `auth` | Login, logout, token hashing, workspaces, user input validation |
| `billing` | Folio listing, manual entries, reversing entries, nightly posting |
| `config` | `DATABASE_URL`, local `.env` fallback, optional `HTTP_ADDR` |
| `dashboard` | Hotel metrics SQL and service |
| `database` | Connection pool, transaction scope, JSON query helpers, hotel row lock |
| `guests` | Tenant-level guest directory and registration |
| `hotels` | Create hotel properties |
| `housekeeping` | Cleaning tasks, transitions and alternative room-ready action |
| `httpx` | JSON response format and error mapping |
| `members` | Create global user identity and tenant membership |
| `menus` | Tenant menu overrides |
| `modules` | Tenant optional module toggle |
| `navigation` | Filtered menus, permissions and current hotel information |
| `nightaudit` | Business date history, blocker validation and closing |
| `platform` | Tenant list, create, suspend and reactivate |
| `request` | JSON parsing and input helper functions |
| `reservations` | Booking, cancel, no-show, check-in, checkout |
| `roles` | Role creation/update, permission assignment, role grants/revocation |
| `rooms` | Room types, room creation and room-board data |
| `server` | API routing, operation registry, authorization and transaction lifecycle |
| `settings` | Combined administrative registries and tenant configuration |

Most domain folders contain `service.go` and `queries.go`. Authentication, routing and other infrastructure have additional files. The complete existing tree is at the end of this document.

## 6. Multi-tenancy and access isolation

### 6.1 Organizational model

```text
SaaS platform
 ├─ Tenant A (independent hotel company)
 │   ├─ Hotel A1
 │   └─ Hotel A2
 └─ Tenant B (independent hotel company)
     └─ Hotel B1
```

A tenant is not the same as a hotel. A hotel belongs to exactly one tenant. Guests are shared across hotels within the same tenant by design; rooms, reservations, folios, cleaning tasks and business dates are hotel-scoped. Departments, restaurants/outlets and warehouses are future sub-scopes and do not yet exist in the schema.

### 6.2 Isolation mechanisms implemented

| Mechanism | Current behavior |
| --- | --- |
| Tenant membership | `memberships` links a global user to a tenant |
| Hotel authorization | An active assignment for the selected hotel or a tenant-wide assignment is required |
| Tenant module entitlement | Disabled or not-ready module permissions are excluded |
| Explicit query filtering | Domain queries use validated tenant/hotel IDs |
| Composite foreign keys | Prevent cross-tenant or cross-hotel links for operational data |
| PostgreSQL RLS | Tenant-owned tables listed in Section 10 have policies keyed to `app.tenant_id` |
| Transaction-local context | `set_config('app.tenant_id', tenant, true)` confines setting to the current transaction |
| Runtime DB role | `hms_app` is not the table owner; restricted writes and deletes |
| Platform access | A platform administrator is not automatically a tenant member |

RLS currently isolates tenants, not individual hotels; hotel boundaries also depend on backend authorization and SQL conditions. Global tables such as `users`, `sessions`, `memberships` and registries are not protected by these RLS policies. The runtime role has broad read grants on public tables. Production work must review these privileges and test every boundary; RLS is not a substitute for authentication or authorization.

Never trust `tenant_id` or `hotel_id` received from browser input without checking it against the authorized context. Do not open a second unscoped database transaction in a tenant service. Future caches, queues, files, search indexes and background jobs must carry and validate tenant scope too.

### 6.3 Provision a tenant (operator guide)

1. Log in as `platform@demo.local`.
2. Open Tenant management and choose the new tenant action.
3. Enter company name, unique code, first hotel name and owner name/email/password.
4. Submit. The transaction creates the tenant, user, membership, hotel with code `MAIN`, default modules, protected Owner role, all registered permissions, tenant-wide assignment and audit record.
5. Sign out and log in with the new owner credentials. The new tenant starts with no rooms or guests.
6. In Administration > Hotels, add further hotels. Switch to the intended hotel before creating rooms or reservations.

Tenant codes are uppercased and restricted by the database to uppercase letters, digits, underscores and hyphens. Email is normalized to lowercase and globally unique. Initial owner creation requires a new email; existing-user invitation or membership reuse is not implemented by the current endpoint.

Suspending a tenant prevents new authorized hotel requests and removes it from workspace discovery. It does not delete records or necessarily destroy the user's global session. Reactivating restores access subject to active membership and role assignments.

## 7. Authentication and role management

### 7.1 Authentication

- Login checks a PostgreSQL bcrypt password hash (`crypt`, salt cost 12).
- A cryptographically random 32-byte opaque token is generated; its SHA-256 hash is stored in `sessions` with an eight-hour absolute expiry and a thirty-minute idle window (`last_seen_at`). Each authenticated API request refreshes `last_seen_at`; idle tokens are rejected server-side even if the absolute expiry has not passed.
- API requests carry `Authorization: Bearer <token>`.
- Logout deletes the matching session record. The browser removes its local session state.
- The local frontend also enforces the same idle window and stores the login response in `sessionStorage` under the technical key `haven-session` (legacy identifier; not user-facing branding). Prefer HttpOnly secure cookies before production; never log bearer tokens.
- Password-reset requests return a generic acknowledgment. In SMTP mode, the reset code is delivered by email and the database records only the recipient, subject, and delivery time. Confirming a reset consumes the code, changes the password, and revokes other recovery codes, sign-in challenges, and sessions in one transaction.
- Compose defaults `HMS_MAIL_DRIVER` to `none`. SMTP uses `HMS_SMTP_HOST` and `HMS_SMTP_FROM` with a trusted relay certificate. Use STARTTLS on port 587 or implicit TLS on port 465. A loopback test relay can accept local unauthenticated messages. In a disposable local setup, `HMS_MAIL_DRIVER=outbox` delivers codes to the local outbox for authorized developers to read with `scripts/read-mail-outbox.ps1`.
- Authenticator MFA enrollment stores a pending TOTP secret first; `mfa_enabled` flips only after the user submits a valid authenticator code.
- Signed-in password changes keep the current session and revoke the others. Password resets, password changes, and MFA changes record the account, result, request ID, and before-and-after settings in the private account security audit table.
- Local Compose may enable `VITE_ENABLE_DEMO_LOGIN` for demo **email** shortcuts only; the demo password must not be passed into the frontend build.
- User provisioning requires name, an email containing `@`, and password length 12–72 bytes after input trimming. This is basic validation, not a complete identity security policy.

### 7.2 Roles, scopes and permissions

| Entity | Meaning |
| --- | --- |
| `users` | Global login identity |
| `memberships` | Tenant membership |
| `roles` | Tenant-defined named permission bundle |
| `role_permissions` | Permission codes assigned to a role |
| `assignments` | User, role and scope; nullable hotel ID means all hotels of that tenant |
| `permissions` | Global operation registry tied to modules |

Effective permissions are the union of enabled permissions from applicable role assignments. A role at Hotel A does not grant that role at Hotel B. A tenant-wide role applies across authorized active hotels, including newly created hotels. `admin.manage` and `audit.view` are effective only from tenant-wide assignments, even if present in a hotel-only role.

The seed includes Owner plus staff templates (Manager, Cashier, Housekeeping, Night Auditor). New tenants receive a protected Owner role (monitoring-only by default for newly provisioned businesses) and those templates. Owners create and assign roles with granular codes. The Owner system role cannot be edited through the role endpoint; only platform access administrators can assign or revoke it. `admin.manage` is not a substitute for granular role/assignment permissions. Source of truth for write gates: `backend/internal/server/operations.go`.

### 7.3 Registered permissions (granular)

Legacy catalog codes `rooms.manage` and `audit.close` still exist for historical roles; they **do not** authorize writes in the operation registry. Use the granular codes below.

| Module | Permission code | Purpose |
| --- | --- | --- |
| PMS | `dashboard.view` | View dashboard |
| PMS | `rooms.view` | View rooms |
| PMS | `rooms.create` / `rooms.update` / `rooms.deactivate` / `rooms.ready` | Room inventory writes and mark ready |
| PMS | `room_types.view` / `room_types.create` / `room_types.update` / `room_types.deactivate` | Room type writes |
| PMS | `rates.view` / `rates.create` / `rates.update` / `rates.import` | Tariffs and CSV import |
| PMS | `guests.view` / `guests.create` | Guest directory |
| PMS | `reservations.view` / `reservations.create` / `reservations.cancel` | Reservations |
| PMS | `stays.check_in` / `stays.check_out` | Stay lifecycle |
| BILLING | `folios.view` / `folios.charge` / `folios.reverse` | Folios and ledger |
| BILLING | `payments.collect` / `payments.refund` | Collect vs refund (separate) |
| BILLING | `night_audit.view` / `night_audit.close` | View vs close business date |
| HOUSEKEEPING | `housekeeping.view` / `housekeeping.manage` | Cleaning tasks |
| ADMIN | `hotels.*` / `members.*` / `roles.*` / `menus.*` / `modules.*` | Configuration (granular) |
| ADMIN | `admin.manage` | Legacy broad admin (limited intentional ORs only) |
| ADMIN | `audit.view` | Tenant audit trail |

### 7.4 Suggested staff roles (configuration examples)

| Role | Example permissions | Scope |
| --- | --- | --- |
| Receptionist | Dashboard, rooms/guests/reservations view, guest/reservation creation, cancel, check-in/out, folio view, collect | One hotel |
| Cashier | Folios view, payments collect (not refund) | One hotel |
| Housekeeping staff | Housekeeping view/manage, rooms.ready | One hotel |
| Hotel manager | Appropriate PMS, billing and housekeeping operations | One hotel |
| Night auditor | `night_audit.view` / `night_audit.close`, reservations/folios view as needed | One hotel |
| Tenant administrator | Granular `roles.*` / `members.*` / `hotels.*` (not `admin.manage` alone) | All tenant hotels |
| Tenant auditor | `audit.view`, selected read permissions | All tenant hotels |

These are suggested role configurations, not additional seeded roles. Cashier shifts and formal approval workflows do not exist yet. Keep permissions minimal and add only what the role needs.

### 7.5 Create a role and assign a user

Use a workspace account with permission to manage team members and roles.

1. Under **Administration → Roles**, review the existing roles. If needed, create a role, search for tasks and select the permissions it needs.
2. Open **Team → Add member**. For an existing account, search by name or email and select **Manage access**.
3. Choose **Assign role**. Check the person's email, the role and the selected hotel. **All hotels** requires a separate confirmation.
4. Review **What this person can do** and **Preview menus and actions** for the current hotel.
5. Use **Revoke** to remove an assignment. Deactivating the member stops access across the company and keeps their assignments for reactivation.

A newly created member without a role assignment cannot open a hotel workspace. Changing permissions affects backend checks on subsequent requests; the browser may need a refresh to update its navigation display.

## 8. Modules and dynamic menus

### 8.1 Module registry

| Code | Core | Implemented in v0.2 |
| --- | --- | --- |
| `ADMIN` | Yes | Tenant administration |
| `PMS` | Yes | Rooms, guests, reservations, front office |
| `BILLING` | Yes | Folios, manual collections, daily closing |
| `HOUSEKEEPING` | No | Cleaning tasks |
| `POS` | No | Planned |
| `INVENTORY` | No | Planned |
| `FINANCE` | No | Planned |
| `HR` | No | Planned |
| `EVENTS` | No | Planned |
| `MAINTENANCE` | No | Planned |
| `ONLINE` | No | Planned |

`modules` contains the global registry; `tenant_modules` stores tenant-specific enablement. `ready` indicates implemented functionality, and `core` protects mandatory modules from being disabled. Only ready, non-core modules can be toggled by the current API. The platform has no global module editor or subscription entitlement engine yet. A future commercial product must enforce plan entitlements on the server, not merely hide switches.

To disable housekeeping, sign in as Owner, open Administration > Modules and turn off Housekeeping. The menu and permissions are removed after context refresh. The checkout process still creates a cleaning task and marks the room dirty; the authorized room-ready action provides an alternative. Re-enabling the module restores access to its existing records.

### 8.2 Global menus and tenant overrides

| Menu code | Parent | Default title | Route | Permission |
| --- | --- | --- | --- | --- |
| `DASHBOARD` | — | Overview | `/dashboard` | `dashboard.view` |
| `FRONT` | — | Front office | Group only | — |
| `ROOMS` | FRONT | Room board | `/rooms` | `rooms.view` |
| `RATES` | FRONT | Tariffs | `/rates` | `rates.view` |
| `RESERVATIONS` | FRONT | Reservations | `/reservations` | `reservations.view` |
| `GUESTS` | FRONT | Guests | `/guests` | `guests.view` |
| `BILLING` | — | Guest accounts | `/folios` | `folios.view` |
| `HK` | — | Housekeeping | `/housekeeping` | `housekeeping.view` |
| `NIGHT` | — | Night audit | `/night-audit` | `night_audit.view` |
| `ADMIN` | — | Administration | `/settings` | `hotels.view` (page also accepts other settings read codes) |
| `AUDIT` | — | Audit log | `/audit` | `audit.view` |

Go returns a flat list of permitted menu records, with `parent_code` for hierarchy, via `GET /api/hms/context`. Tenant overrides change title, order and visibility. A hidden parent suppresses its direct children; arbitrary deep nesting is not supported by the current UI. Administration cannot be hidden via the menu API. The global route, permission and icon definitions are seeded in SQL, not created by tenant administrators. Page rendering is currently a React state-based switch rather than React Router.

**Menu visibility is not authorization.** Hiding a menu does not revoke its underlying API permission. Disabled modules and denied permissions must prevent unauthorized direct API calls. Future implementation should prune empty parent groups, validate menu trees for cycles, define application-specific navigation, support localized labels, introduce a safe route registry and keep tenant overrides separate from permission grants.

### 8.3 Configuration hierarchy (target architecture, not all implemented)

| Level | Responsibility |
| --- | --- |
| Platform | Global module/menu/permission registry and subscription plans |
| Tenant | Branding, language, currency, timezone, policies, module entitlements, menu customization |
| Hotel | Room inventory, operational settings, business date, service availability |
| Department/outlet | Staff scope, workflow rules, POS and stock locations |
| User | Role assignments, personal preferences |

Use typed settings and validated values, documented defaults and explicit override rules. Do not use a generic configuration system to run arbitrary SQL, scripts or frontend code. Configuration changes that affect finance or security require authorization and audit events. The current schema stores basic tenant currency/timezone and hotel business dates; editing the full hierarchy is future work.

## 9. Hotel operations and user guide

### 9.1 Dashboard and room setup

Sign in as Owner, choose a hotel, then use the room board to create a room type (name, nightly base rate, capacity) and rooms (number, floor and type). Room numbers and type names are unique per hotel. An available room is not necessarily clean; housekeeping and booking state must be interpreted separately. Current availability is derived from reservation status/date and the room record; a full date-range inventory calendar is planned.

The dashboard uses the hotel calendar for arrivals, departures and room availability. Posted charges and collections follow the displayed business date. Outstanding amounts sum positive balances across open accounts.

Open **Reports** for day, Monday-to-Sunday week, month, year or a custom period of up to 366 days. Excel and PDF downloads contain the selected report. Historical occupancy uses current active room capacity and excludes checked-out stays with unknown departure dates. Housekeeping shows current task status by creation date. Staff activity counts recorded successful actions. It is not a full accounting or profitability report. Do not interpret collected deposits as earned revenue. Define ADR, RevPAR and occupancy denominator consistently before adding commercial performance analytics.

### 9.2 Guests and reservations

1. Register a guest with name, optional phone, email and nationality.
2. Create a reservation with guest, room, arrival and departure (ISO `YYYY-MM-DD`). Departure must be after arrival; arrival cannot be before the current hotel business date.
3. The rate is copied from the room type into the reservation. The reservation is immediately `CONFIRMED` and a folio is opened in the same transaction.
4. Overlapping confirmed or checked-in reservations for the same room are rejected by a PostgreSQL exclusion constraint. The range is half-open `[arrival, departure)` so back-to-back bookings are allowed.
5. A confirmed booking can be cancelled only when its folio balance is zero. No-show is permitted when arrival is due or overdue and the balance is zero.

Current booking is one guest and one room per reservation. Group bookings, multi-room orders, waitlists, guest companions, reservation modifications, extensions, transfers and pre-arrival deposit workflows must be developed later.

### 9.3 Check-in

Check-in requires a confirmed booking for hotel-local today or the open business date, a clean and vacant active room, and sufficient capacity. The first night posts on arrival, even if accounting is behind. The unique reservation and date reference prevents duplicates during later night audits. The room remains occupied until checkout.

### 9.4 Guest folio and payments

A folio is a ledger linked one-to-one to a reservation. `CHARGE` entries add to the amount owed; `PAYMENT` entries reduce it. Payments are allowed only up to the outstanding balance after charges have been posted (room night charges post at check-in / night audit; service charges require an in-house guest). Confirmed reservations with a zero balance therefore cannot take a payment: **pre-arrival deposits are not supported** in this release. Collect at or after check-in against posted charges. Staff can record Cash, Bank or Mobile payments manually after confirming receipt. A blank payment reference is generated automatically. See the [future eBirr plan](docs/implementation/ebirr-payment-plan.md).

Example: two nights at ETB 3,500 and one service charge at ETB 500 produce ETB 7,500 in charges after both nights are posted. Collect ETB 7,500 in one or more payments that never exceed the running balance. The system posts room charges by business date, not all future room nights at booking.

Each manual entry requires a positive amount, description and unique reference within the hotel; prefixes `NIGHT-` and `REV-` are reserved for system entries. A duplicate reference returns conflict, not a successful second payment. Reversals append a negative entry of the original kind, require a reason, and are limited to non-room, unreversed entries on an open folio. Reversing a charge after the folio was settled can leave a **credit** (negative balance). Use **Refund credit** (`POST:refund-credit`) to clear it: the API reverses unreversed payments as needed and re-posts any leftover collection so the balance returns to zero before checkout. Do not delete or edit financial entries. Current reversal is not an external bank refund or a full fiscal credit-note process.

### 9.5 Check-out and housekeeping

1. Review the guest account and ensure balance is exactly zero (including any credit balance).
2. Perform checkout: reservation changes to `CHECKED_OUT`, folio closes, room becomes `DIRTY`, and a cleaning task is created.
3. Housekeeping marks `PENDING` → `IN_PROGRESS` → `DONE`. Completion makes the room `CLEAN`.
4. When the Housekeeping module is disabled, an authorized room-ready action is available for dirty rooms; it marks the room clean and completes outstanding cleaning for the room.

The current checkout logic does not implement date-based early-departure charges, late departure fees, corporate credit, unposted future nights, or formal inspection approvals. Define and test these rules before production; never assume the simple folio settlement check is a complete checkout policy.

### 9.6 Night audit / hotel business date

The hotel's business date is stored separately from wall-clock timestamps. Night audit blocks unresolved arrivals, overdue departures and fixed departures due on the open business date. Eligible flexible stays due on that date renew by one night. Resolve these items, post the day's room charges, record the closing and advance the business date by one day in a transaction.

Room-charge references contain reservation ID and business date, so reruns cannot insert the same nightly charge twice. The API requires the expected current date; repeating a closed date returns a conflict. This is a basic operational close, not a fully reconciled cashier or general ledger close. Cashier shifts, period locking, corrections and controlled reopen workflows are pending.

### 9.7 Audit logs

Successful tenant POST operations create audit rows with tenant, user, action, target (when provided as `id`) and timestamp. The current log does not capture full before/after state, hotel ID for every event, failed attempts, or every generated object ID. Expand it before production. Only authorized tenant-wide auditors can view the tenant audit page.

## 10. Database design

### 10.1 Actual tables (22)

| Domain | Tables | Scope |
| --- | --- | --- |
| Identity and platform | `tenants`, `users`, `sessions`, `memberships` | Global registries and tenant membership |
| Property | `hotels` | Tenant |
| Configuration | `modules`, `permissions`, `menus` | Global |
| Tenant configuration | `tenant_modules`, `tenant_menus` | Tenant |
| RBAC | `roles`, `role_permissions`, `assignments` | Tenant, optional hotel assignment |
| Accommodation | `room_types`, `rooms`, `reservations` | Tenant + hotel |
| Guest directory | `guests` | Tenant |
| Billing | `folios`, `folio_entries` | Tenant + hotel |
| Operations | `housekeeping_tasks`, `night_audits` | Tenant + hotel |
| Audit | `audit_logs` | Tenant |

The SQL file is the authoritative definition of column names, nullability, defaults and constraints. The 15 tables protected by RLS are `hotels`, `tenant_modules`, `tenant_menus`, `roles`, `role_permissions`, `assignments`, `room_types`, `rooms`, `guests`, `reservations`, `folios`, `folio_entries`, `housekeeping_tasks`, `night_audits`, and `audit_logs`.

```mermaid
erDiagram
 TENANTS ||--o{ HOTELS : owns
 TENANTS ||--o{ MEMBERSHIPS : includes
 USERS ||--o{ MEMBERSHIPS : joins
 TENANTS ||--o{ ROLES : defines
 ROLES ||--o{ ROLE_PERMISSIONS : grants
 PERMISSIONS ||--o{ ROLE_PERMISSIONS : maps
 MEMBERSHIPS ||--o{ ASSIGNMENTS : receives
 ROLES ||--o{ ASSIGNMENTS : assigns
 HOTELS o|--o{ ASSIGNMENTS : scopes
 HOTELS ||--o{ ROOM_TYPES : configures
 ROOM_TYPES ||--o{ ROOMS : classifies
 TENANTS ||--o{ GUESTS : registers
 GUESTS ||--o{ RESERVATIONS : books
 ROOMS ||--o{ RESERVATIONS : allocated
 RESERVATIONS ||--|| FOLIOS : opens
 FOLIOS ||--o{ FOLIO_ENTRIES : records
 ROOMS ||--o{ HOUSEKEEPING_TASKS : needs
 HOTELS ||--o{ NIGHT_AUDITS : closes
```

### 10.2 Constraints, transactions and indexes

- UUID IDs for most business records; audit log uses a generated bigint identity.
- Composite tenant/hotel foreign keys preserve ownership consistency. A guest belongs to the tenant, not a specific hotel.
- Monetary amounts and rates use `NUMERIC(14,2)`; preserve decimal strings or a suitable decimal type throughout future financial code. JavaScript numbers are only suitable for display here, not authoritative financial calculations.
- `btree_gist` supports reservation overlap exclusion; `pgcrypto` provides UUID/password functions. Explicit indexes cover session expiry, assignments, hotel reservation dates, folio entries and audit dates. Partial unique indexes protect one checked-in reservation and one open cleaning task per room.
- `database.LockHotel` serializes selected operations per hotel. Maintain consistent locking order and test concurrent reservations, payments, checkout, reversals and night audit.
- Unique payment/reference and reversal constraints protect ledger integrity. Add gateway-specific idempotency and reconciliation when external integrations are implemented.

### 10.3 Database initialization and upgrades

`db/01-schema.sql` creates the database objects and development runtime role. `db/02-demo.sql` seeds known local credentials and sample data. Docker executes these files only when initializing a new empty database volume.

Existing installations use the numbered forward migrations in `db/`. Apply missing versions in order from a verified schema baseline. Record the migration applied, the target database, and the verification result. The [Phase 08 rollout record](docs/implementation/phase-08-report.md) covers migrations 18–20, owner access review, and the staging acceptance checks.

The [Phase 09 laundry pilot](docs/implementation/phase-09-report.md) covers migration 21, module activation, hotel-scoped roles, and the checklist for future modules.

## 11. API reference

All requests use JSON. Base URL for local Docker: `http://localhost:8088/api`. Authentication uses a bearer token; tenant operations also require `X-Tenant` and `X-Hotel` containing authorized UUIDs. The frontend discovers these through `/api/workspaces`; do not use human-readable codes as substitutes. GET operations accept no JSON body. Successful responses use status 200 with either arrays, an object, or `{ "ok": true }` depending on the operation. There is no OpenAPI specification yet.

### 11.1 Authentication and platform endpoints

| Method | Path | Input / authorization |
| --- | --- | --- |
| GET | `/api/health` | Public DB connectivity check |
| POST | `/api/login` | `email`, `password` |
| POST | `/api/logout` | Bearer token |
| GET | `/api/workspaces` | Bearer token; authorized tenants and hotels |
| GET | `/api/platform/tenants` | Platform admin |
| POST | `/api/platform/tenants` | Platform admin; `tenant_name`, `code`, `hotel_name`, `name`, `email`, `password` |
| POST | `/api/platform/status` | Platform admin; `id`, `active` |

### 11.2 Tenant operations (permission gates)

Every row below is prefixed by `/api/hms/`. **Source of truth:** `backend/internal/server/operations.go` (this table is a summary; rates/import and user-access ops are registered there too).

| Method | Operation | Permission | POST JSON fields |
| --- | --- | --- | --- |
| GET | `context` | Authorized workspace | — |
| GET | `reports` | `dashboard.view` and report permission | `type`, `from`, `to` |
| GET | `dashboard` | `dashboard.view` | — |
| GET | `rooms` | `rooms.view` | — |
| GET | `room-types` | `room_types.view` / `rooms.view` / `rates.view` (anyOf) | — |
| POST | `room-types` | `room_types.create` / `update` / `deactivate` (anyOf) | `name`, `rate`, `capacity` |
| POST | `rooms` | `rooms.create` / `update` / `deactivate` (anyOf) | `type_id`, `number`, `floor` |
| GET | `rates` | `rates.view` / `rooms.view` | — |
| POST | `rates` | `rates.create` / `rates.update` | schedule/manual rate fields |
| GET | `guests` | `guests.view` | — |
| POST | `guests` | `guests.create` | `name`, `phone`, `email`, `nationality` |
| GET | `reservations` | `reservations.view` | — |
| POST | `reservations` | `reservations.create` | `room_id`, `guest_id`, `arrival`, `departure` |
| POST | `cancel` | `reservations.cancel` | `id` (reservation) |
| POST | `no-show` | `reservations.cancel` | `id` (reservation) |
| POST | `check-in` | `stays.check_in` | `id` (reservation) |
| POST | `check-out` | `stays.check_out` | `id` (reservation) |
| GET | `folios` | `folios.view` | — |
| GET | `folio-entries` | `folios.view` | — |
| POST | `charge` | `folios.charge` | `id` (folio), `category`, `description`, `amount`, `reference` |
| POST | `payment` | `payments.collect` | Same as charge, supported payment category |
| POST | `refund-credit` | `payments.refund` | folio credit/refund fields |
| POST | `reverse` | `folios.reverse` | `id` (entry), `description` (reason) |
| POST | `room-ready` | `rooms.ready` | `id` (room) |
| GET | `housekeeping` | `housekeeping.view` | — |
| POST | `housekeeping` | `housekeeping.manage` | `id` (task), `status` |
| GET | `night-audit` | `night_audit.view` | — |
| POST | `night-audit` | `night_audit.close` | `date` (expected business date) |
| GET | `audit` | `audit.view` | — |
| GET | `settings` | settings read anyOf (`hotels.view`, `members.view`, `roles.view`, …) | — |
| POST | `menu` | `menus.manage` | `code`, `title`, `sort_order`, `visible` |
| POST | `module` | `modules.manage` | `code`, `enabled` |
| POST | `role` | `roles.create` / `roles.update` | optional `id`, `title`, `permissions` array |
| POST | `assignment` | `roles.assign` | `user_id`, `role_id`, `hotel_id` (empty for tenant-wide) |
| POST | `revoke` | `roles.revoke` | `id` (assignment) |
| POST | `member` | `members.create` / `update` / `deactivate` (service-enforced) | create or `id` + fields |
| POST | `hotel` | `hotels.update`, `hotels.deactivate` or scoped `admin.manage` | Existing hotel `id` required. Only platform administrators with `tenants.manage` can add branches through `POST /api/platform/branches`. |

Note that this is the current API, not the earlier proposed `/api/v1/me/...` interface. Several GET endpoints have fixed result limits, without full pagination or filtering. Introduce consistent typed DTOs, API versioning, pagination, structured validation errors and OpenAPI as the product matures.

### 11.3 PowerShell API example

```powershell
$base = 'http://localhost:8088/api'
$demoPassword = (Select-String '^HMS_DEMO_PASSWORD=' .env).Line -replace '^HMS_DEMO_PASSWORD=', ''
$login = Invoke-RestMethod -Method Post -Uri "$base/login" -ContentType 'application/json' -Body (@{email='owner@demo.local';password=$demoPassword} | ConvertTo-Json)
$headers = @{Authorization="Bearer $($login.token)"}
$work = Invoke-RestMethod -Uri "$base/workspaces" -Headers $headers
$t = $work.tenants | Where-Object { $_.name -eq 'Royal Hotel Group' } | Select-Object -First 1
$h = $t.hotels | Where-Object { $_.code -eq 'JIG' } | Select-Object -First 1
$headers['X-Tenant'] = $t.id
$headers['X-Hotel'] = $h.id
Invoke-RestMethod -Uri "$base/hms/context" -Headers $headers
Invoke-RestMethod -Uri "$base/hms/rooms" -Headers $headers
Invoke-RestMethod -Method Post -Uri "$base/logout" -Headers $headers -ContentType 'application/json' -Body '{}'
```

Run only against the local demo. Do not log or share the bearer token.

| HTTP status | Meaning |
| --- | --- |
| 200 | Successful operation |
| 400 | Invalid input or certain database constraints |
| 401 | Invalid or expired authentication |
| 403 | Access denied (tenant, hotel, role, or module) |
| 404 | Unknown operation or unavailable record |
| 409 | Duplicate/overlap or business-state conflict |
| 500 | Unhandled/database error; inspect server logs |
| 503 | Database unavailable (health endpoint) |

## 12. Frontend implementation

### 12.1 Current JSX structure

`frontend/src/main.jsx` mounts React, sets the HotelHub document title from central branding config, and loads the shared stylesheet. The frontend uses React 18, Vite and the existing custom CSS.

| Directory | Responsibilities |
| --- | --- |
| `frontend/src/app/` | App shell, session and workspace selection, navigation and the workspace screen registry |
| `frontend/src/shared/` | API requests, data loading, search, formatting, icons, branding and reusable UI |
| `frontend/src/shared/branding/` | Central HotelHub config (`config.js`) and `BrandLogo` component |
| `frontend/public/branding/` | Official logo / favicon PNG assets |
| `frontend/src/features/` | Login, platform administration, dashboard, rooms, reservations, guests, billing, housekeeping, night audit, settings and audit trail |

**Platform vs tenant branding:** Platform console and auth screens use HotelHub from `shared/branding/config.js`. Hotel workspaces show the selected hotel name in the sidebar header and **Powered by HotelHub** in the sidebar footer. Configurable per-tenant logos, brand colors and letterhead remain planned (see roadmap P1); do not treat them as implemented.

Each screen lives in its feature directory. Room filters, reservation filters and folio selection live with their screens. Navigation uses React state and server-provided menus. Changing the selected hotel or tenant resets the current screen and closes any open form.

### 12.2 Future frontend work

The current JSX modules provide the starting point for the proposed TypeScript architecture below. Separate providers, browser routing and dedicated frontend testing remain planned.

Recommended target: a feature-based React + TypeScript architecture with explicit application, shared, and feature layers. React Router and TanStack Query are recommended future choices, not existing requirements; adopt and pin compatible versions after review. Keep custom CSS/design until a UI library migration is explicitly approved. Plain JSX may be retained for the first structural refactor and migrated to TypeScript incrementally.

```text
frontend/
├── public/
├── src/
│   ├── main.tsx
│   ├── app/
│   │   ├── App.tsx
│   │   ├── providers/
│   │   │   ├── AppProviders.tsx
│   │   │   ├── AuthProvider.tsx
│   │   │   └── WorkspaceProvider.tsx
│   │   ├── router/
│   │   │   ├── routes.tsx
│   │   │   ├── routeRegistry.ts
│   │   │   ├── AuthGuard.tsx
│   │   │   └── PermissionGuard.tsx
│   │   └── layouts/
│   │       ├── PlatformLayout.tsx
│   │       ├── HotelLayout.tsx
│   │       └── AuthLayout.tsx
│   ├── shared/
│   │   ├── api/
│   │   │   ├── client.ts
│   │   │   ├── errors.ts
│   │   │   └── types.ts
│   │   ├── components/
│   │   │   ├── ui/          # Button, Field, Modal, Table, Pill, Panel
│   │   │   ├── feedback/    # Loading, error, empty, confirmation, toast
│   │   │   └── navigation/  # Sidebar, header, workspace switcher
│   │   ├── hooks/          # usePermission, shared utility hooks
│   │   ├── config/         # Environment and safe UI constants
│   │   ├── types/          # Shared identity, workspace, menu contracts
│   │   ├── utils/          # Money/date formatting, references
│   │   └── styles/         # Tokens, base styles, shared components
│   ├── features/
│   │   ├── auth/
│   │   ├── platform/
│   │   ├── dashboard/
│   │   ├── hotels/
│   │   ├── rooms/
│   │   ├── guests/
│   │   ├── reservations/
│   │   ├── billing/
│   │   ├── housekeeping/
│   │   ├── night-audit/
│   │   ├── audit/
│   │   └── administration/
│   │       ├── modules/
│   │       ├── menus/
│   │       ├── roles/
│   │       └── team/
│   └── tests/
├── e2e/
├── package.json
├── package-lock.json
├── tsconfig.json
├── vite.config.ts
├── nginx.conf
└── Dockerfile
```

A typical feature should grow only as needed:

```text
features/reservations/
├── pages/ReservationsPage.tsx
├── components/ReservationForm.tsx
├── components/ReservationTable.tsx
├── api/reservations.api.ts
├── hooks/useReservations.ts
├── types/reservation.ts
├── validation/reservation.schema.ts
├── tests/reservations.test.tsx
└── index.ts
```

Do not create dozens of empty directories for unimplemented features. Create actual modules when the corresponding page or service is moved. Shared code cannot depend on feature internals; feature cross-dependencies should be explicit public exports. Avoid circular imports and a global store that contains every page's local state.

### 12.3 Remaining migration work

| Area | Remaining work | Completion check |
| --- | --- | --- |
| Shared UI and styles | Extract design tokens as needed and add component tests | Visual parity and accessible component behavior |
| API client | Document or type API contracts and add request cancellation | Headers, errors, logout and API paths remain compatible |
| App shell | Extract providers and add browser routes and permission guards | Refresh, direct URLs and workspace changes respect permissions |
| Features | Extract local API operations, validation and settings tabs where useful | Each workflow passes after changes |
| Tooling | Add test tooling, linting, type checks, dependency locks and CI | Clean checkout installs, builds and passes the suite |

### 12.4 Frontend architectural and security rules

- Keep the single API client responsible for bearer token, validated workspace headers, JSON, request cancellation and normalized errors. Never embed database credentials or payment-provider secrets in Vite environment variables.
- Use backend `/api/hms/context` as the source of menu/permission truth; resolve only locally registered safe routes and icons. Do not use arbitrary code from the menu database. The UI permission guard is for UX; the server remains authoritative.
- Treat `401` as expired/invalid authentication and `403` as denied authorization. Do not silently retry forbidden writes. Refresh permissions after role/module changes; clear stale context on workspace switch.
- Include tenant ID and hotel ID in all relevant cache keys; clear or invalidate sensitive data when switching context or signing out. Ignore responses from previous workspace requests. Do not persist guest or financial data unnecessarily in browser storage.
- Keep form state near forms, shared state limited to identity, workspace, permissions and UI preferences. Use consistent loading, error, empty, success and disabled states. Prevent double submissions; show financial confirmations and preserve unique references for retries.
- Preserve professional hotel design: responsive layout, compact tables, consistent controls, accessible labels, keyboard navigation and meaningful status colors. Validate mobile/tablet workflows. Do not redesign the UI in the same change unless agreed.
- Use server-side monetary calculations and validated dates. Preserve the hotel's business date instead of assuming browser calendar date.

### 12.5 Frontend refactor acceptance criteria

- `npm run build` succeeds from a clean checkout; lint, tests and type checks succeed once introduced.
- Entry point contains bootstrapping only; each feature has its own pages, data operations and relevant tests. Shared UI is not duplicated.
- Existing login, logout, tenant provisioning, hotel switch, dynamic navigation, custom roles, module toggles, guest/room creation, reservations, payments, checkout, housekeeping and night audit work without API breaking changes.
- Role-specific menus and actions update correctly, including denial of unauthorized direct URLs/API requests. Tenant A data never appears under Tenant B, even during rapid switching or failed requests.
- Browser refresh/deep links, loading/errors, modal keyboard behavior and responsive layouts are tested. No new console errors or broken accessibility basics.
- Update the documented tree and dependencies as the remaining frontend work ships.

## 13. Development conventions and extension guide

Keep one modular Go backend and one shared PostgreSQL schema until measured scaling needs justify change. For large future domains use `handler.go`, `service.go`, `repository.go`, `model.go`, `dto.go`, `validation.go`, `routes.go`, `queries.go` and tests as appropriate; these are a target pattern, not the existing complete backend structure. Do not create redundant layers solely for naming consistency.

To add a module: define its business requirements, states, financial rules, roles, menu and tenant/hotel scope; create migrations for tables and registry entries; implement business logic with the validated transaction; register the operation and permission in `server/operations.go`; add feature UI and route registration; test allow/deny paths, cross-tenant isolation, concurrency, rollback and audit events; then mark the module ready and activate tenant entitlements. Never mark unfinished modules ready or return fake successful responses. Use forward-compatible migrations and review changes to existing tenants explicitly.

Suggested repository workflow: initialize Git if needed, create feature branches, use meaningful commits, review migrations and security-sensitive changes, format Go with `gofmt`, and run the relevant tests while developing. Before merging, run the Go tests, frontend build, and full API regression against a disposable database. Add `.gitignore` for `node_modules`, `dist`, local environment/secrets, logs and database dumps. Commit `go.sum` and `package-lock.json` after generating them. Do not commit production credentials or real guest records. Keep a change log and update API docs with code changes.

## 14. Testing and acceptance

### 14.1 Run existing checks

**Daily smoke check.** With the app already running, run one health request from the project root. The script requires no demo password.

```bash
python tests/smoke.py --url http://127.0.0.1:5173
python tests/smoke.py --url http://127.0.0.1:8088
```

Use port `5173` for native development through Vite or `8088` for the default Docker web service. `HMS_URL` also works. With neither setting, the smoke check uses `http://localhost:8088`.

**Backend tests.** Run these from `backend/`.

```bash
go test ./...
go vet ./...
```

**Frontend production build.** Run this from `frontend/` after installing its dependencies.

```bash
npm run build
```

**API regression.** Run these on a disposable demo installation. The scenarios create a test tenant and also change seeded demo data, including bookings, payments, and the hotel business date. Export the disposable installation's `HMS_DEMO_PASSWORD` and pass its base URL with `--url` or `HMS_URL`. These examples use a disposable instance on port `8093`.

```bash
python tests/regression.py access --url http://127.0.0.1:8093
python tests/regression.py all --url http://127.0.0.1:8093
```

| Group | Coverage |
| --- | --- |
| `access` | Monitoring Owner defaults, tenant and hotel scope, role assignment, and supplemental grants |
| `management` | Platform workspace access, staff templates, business setup, room retirement, and tenant status |
| `stays` | Booking conflicts, payments and refunds, checkout, housekeeping, cancellation, and night audit |
| `modules` | Entitlements, activation, menu visibility and cycles, and access preview |
| `all` | All four groups |

Earlier implementation reports refer to the original API regression script as `tests/smoke.py`. Use `tests/regression.py` to repeat those scenarios.

### 14.2 Additional required tests (not yet implemented)

| Area | Required acceptance |
| --- | --- |
| Tenant isolation | Cross-tenant IDs, forged scope, cached results, global registries and background jobs cannot leak data |
| Authorization | Multiple roles union only within applicable scope; suspension, revoked roles, disabled modules and expired sessions deny requests |
| Booking | Concurrent same-room booking, back-to-back dates, date changes, capacity, overdue stays, inactive/dirty rooms |
| Ledger | Decimal precision, duplicate references, failed transactions, reversal permissions and race conditions |
| Night audit | Retry, concurrent close, zero-rate rooms, open arrivals/departures and correct multi-night charges |
| Frontend | Feature/component tests, direct routes, permission rendering, stale context, mobile view and form behavior |
| Operations | Clean installation, upgrade with real data, backup/restore, monitoring, load and failover |
| Security | Dependency review, login rate limiting, privilege escalation, access logs, OWASP-based review and independent penetration testing |

### 14.3 Verification status

The original modular delivery preserved 78 SQL statements and the tenant operation mappings. The current registry contains 33 method/operation pairs (including `GET:context`). Go formatting and the standard-library configuration test passed; a temporary pgx API stub was used for preliminary package/type and non-database logic checks. That stub was not delivered. Real pgx dependencies could not be downloaded in the authoring environment; real compilation, Docker execution and PostgreSQL integration tests remain unverified. The documentation update does not run or fix these tests. Validate on your network-enabled development PC before extending the project.

## 15. Troubleshooting and routine operations

| Symptom | First check |
| --- | --- |
| Docker daemon not available | Start Docker Desktop, ensure Linux container engine is running |
| Compose file not found | Open project root containing `compose.yaml` |
| Build fails fetching modules/packages | Check DNS, internet, proxy and package registries; inspect build logs |
| Port 8088 in use | Change only the published host port in Compose; update browser/test URL |
| Health returns unavailable | Check `docker compose ps` and DB/API logs; verify DSN and initialization |
| API 401 | Login again, inspect session expiry and bearer token handling |
| API 403 | Check selected tenant/hotel, membership, assigned role, required permission and enabled module |
| Menu missing | Refresh context, inspect tenant override, module readiness and permission; hiding a menu does not grant/revoke access |
| Reservation rejected | Check hotel business date, room/guest scope, overlap and active room |
| Check-in rejected | Check arrival against hotel-local today or the open business date, occupancy, cleaning and capacity |
| Checkout rejected | Folio must be settled exactly to zero |
| Night audit blocked | Resolve due/overdue arrivals and departures, refresh current business date |
| Schema edits not taking effect | Initialization scripts run only once; use migrations on existing volume |
| Frontend build/stale UI | Rebuild web container or restart Vite; inspect browser network/console and API response |

Useful commands (project root):

```powershell
docker compose ps
docker compose logs --tail=100 db
docker compose logs --tail=100 api
docker compose logs --tail=100 web
docker compose exec db psql -U hms_owner -d hms -c '\dt'
docker compose restart api web
```

For local backup, create the dump inside the DB container and copy it out to avoid Windows PowerShell binary redirection issues:

```powershell
docker compose exec -T db pg_dump -U hms_owner -d hms -Fc -f /tmp/hms-local.dump
docker compose cp db:/tmp/hms-local.dump ./hms-local.dump
```

Protect backup files; they may contain guest and authentication records. Test restores into a separate database/installation. A `pg_dump` archive does not itself include cluster roles; provision required roles and extensions when restoring. Do not overwrite a live database with a demo dump. Use controlled migrations and backup/restore procedures for production.

## 16. Production readiness and deployment

The supplied Compose binds the web port to loopback; it is a local development deployment. Do not expose it publicly unchanged. A production environment must first complete:

- Remove demo seeds/accounts and hardcoded credentials; use secret management, strong unique passwords and restricted database roles. Separate migration and application credentials. Review broad global table reads, tenant authorization and RLS coverage.
- HTTPS/TLS, secure proxy headers, trusted origins, session hardening (evaluate HttpOnly secure cookies and CSRF defenses), session expiration/revocation, MFA for administrators, rate limits, password reset and credential management.
- Separate platform operator and tenant access; detailed granular admin permissions, authorization ceilings, user deactivation and explicit audited break-glass/support process.
- Versioned migrations, dependency locks, pinned container versions, vulnerability scanning, build pipeline, environment separation, release rollback plan and database restoration drills.
- Structured logs with correlation IDs and privacy protection, metrics, readiness/liveness, alerting, resource limits, connection pool tuning, capacity/load testing, automated backups and point-in-time recovery.
- Full financial controls, reconciliation, fiscal invoices, applicable tax treatment, payment gateway verification, immutable financial audit and regulatory review. Ethiopian tax, fiscal receipts, privacy and guest-reporting obligations must be confirmed with appropriate local professionals before go-live.
- Explicit service-level objectives after capacity testing; suggested starting targets (not measured): 99.9% monthly availability, p95 under 500 ms for routine APIs at agreed load, RPO 15 minutes and RTO 2 hours. Validate feasibility and document exceptions.

No real credit card data should be stored by the application; use a compliant payment provider. Minimize sensitive guest documents, control their access and retention. Production architecture may add Redis, object storage, background workers, NATS or other infrastructure when justified; none is included in v0.2.

## 17. Complete product roadmap

| Priority | Phase | Scope and expected outcome |
| --- | --- | --- |
| P0 | Baseline verification | Build actual Go/React dependencies, run Compose, fix defects, run smoke tests, commit locks |
| P0 | **Frontend architecture** | Build on the JSX feature modules with the remaining work in Section 12 |
| P0 | Platform hardening | Migrations, typed APIs, granular admin permissions, secure authentication, tenant isolation tests, audit improvements |
| P1 | Configurable SaaS | Subscription plans, limits, entitlement enforcement, renewals, billing, tenant branding/settings, hotel-level modules, global menu/permission registry UI, localization |
| P1 | Property and rates | Hotel facilities, buildings/floors, room amenities, out-of-order blocks, date-based rates, packages, taxes, discounts and policies |
| P1 | Reservations and front office | Availability calendar, group/multi-room bookings, room assignment, transfers, stay extension, early/late arrivals, guest documents and companions, corporate contracts |
| P1 | Billing and finance controls | Cashier shifts, deposits/refunds, split folios, credit accounts, fiscal invoice/receipt and credit notes, payment provider integrations (EBIRR/Telebirr subject to access), reconciled night audit |
| P2 | Food and beverage | Outlet/table management, menus, POS, order modifiers, kitchen display, dine-in/takeaway, room charges, split bills, printer support, refunds/voids |
| P2 | Inventory and procurement | Items, units, recipes, stock movements, warehouses, valuation, expiry, count/adjustment approvals, suppliers, purchase requests/orders, receipts and returns |
| P2 | Accounting | Chart of accounts, double-entry journals, expenses, AP/AR, bank reconciliation, fiscal periods, P&L/balance sheet/cash flow |
| P3 | Hotel operations | Housekeeping staff assignments and inspections, maintenance, assets, HR/attendance and payroll integration, events/banquets, laundry, minibar, spa, transport, parking |
| P3 | Guest experience | Public booking website, online payments, guest portal, notifications, feedback, loyalty, channel manager, staff mobile PWA |
| P3 | Reports and analytics | Daily/monthly/yearly and consolidated hotel reports, ADR/RevPAR, booking source, collections, revenue by service, expenses/profit, exception reporting, exports |
| P4 | Enterprise operations | Configurable workflows/approval limits, department/outlet access, integration API/webhooks, optional dedicated DB, reliable offline POS, advanced monitoring and disaster recovery |

Design each module with requirements, role/permission matrix, state transitions, database constraints, UI pages, API contracts, accounting consequences, test cases and deployment/migration instructions. Keep the PMS, POS, ERP and CRM integrated through shared identity, scope, billing and reporting; avoid duplicating guests, payments or stock across modules.

## 18. Developer checklist

- [ ] Extract latest source into its own repository and review code.
- [ ] Start Docker, verify health, run real backend and frontend builds.
- [ ] Execute local smoke test and resolve any defects.
- [ ] Generate and commit dependency locks; introduce CI and migrations.
- [ ] Implement the remaining frontend architecture and testing work in Section 12.
- [ ] Verify tenant and hotel isolation, role scope and permission-denial tests.
- [ ] Review business workflows with hotel operators and accountants.
- [ ] Implement remaining platform controls and hotel modules in prioritized phases.
- [ ] Complete production security, compliance, backup and UAT checks before launch.

## 19. Complete source tree

The current source tree is listed below. `SOURCE_TREE.txt` records the original delivery.

```text
README.md
backend/ARCHITECTURE.md
backend/Dockerfile
backend/cmd/api/main.go
backend/go.mod
backend/internal/access/queries.go
backend/internal/access/scope.go
backend/internal/access/scope_test.go
backend/internal/audit/queries.go
backend/internal/audit/service.go
backend/internal/auth/handler.go
backend/internal/auth/queries.go
backend/internal/auth/service.go
backend/internal/auth/session.go
backend/internal/auth/workspaces.go
backend/internal/billing/nightly.go
backend/internal/billing/queries.go
backend/internal/billing/service.go
backend/internal/config/config.go
backend/internal/config/config_test.go
backend/internal/dashboard/queries.go
backend/internal/dashboard/service.go
backend/internal/database/connect.go
backend/internal/database/queries.go
backend/internal/guests/queries.go
backend/internal/guests/service.go
backend/internal/hotels/queries.go
backend/internal/hotels/service.go
backend/internal/housekeeping/queries.go
backend/internal/housekeeping/service.go
backend/internal/httpx/response.go
backend/internal/members/queries.go
backend/internal/members/service.go
backend/internal/menus/queries.go
backend/internal/menus/service.go
backend/internal/modules/queries.go
backend/internal/modules/service.go
backend/internal/navigation/queries.go
backend/internal/navigation/service.go
backend/internal/nightaudit/queries.go
backend/internal/nightaudit/service.go
backend/internal/platform/handler.go
backend/internal/platform/queries.go
backend/internal/request/input.go
backend/internal/reservations/queries.go
backend/internal/reservations/service.go
backend/internal/roles/queries.go
backend/internal/roles/service.go
backend/internal/rooms/queries.go
backend/internal/rooms/service.go
backend/internal/server/operations.go
backend/internal/server/operations_test.go
backend/internal/server/server.go
backend/internal/server/tenant.go
backend/internal/settings/queries.go
backend/internal/settings/service.go
compose.yaml
db/01-schema.sql
db/02-demo.sql
design-preview.html
frontend/.dockerignore
frontend/Dockerfile
frontend/index.html
frontend/nginx.conf
frontend/package.json
frontend/src/app/App.jsx
frontend/src/app/Workspace.jsx
frontend/src/features/administration/Settings.jsx
frontend/src/features/audit/Audit.jsx
frontend/src/features/auth/Login.jsx
frontend/src/features/billing/Folios.jsx
frontend/src/features/dashboard/Dashboard.jsx
frontend/src/features/guests/Guests.jsx
frontend/src/features/housekeeping/Housekeeping.jsx
frontend/src/features/night-audit/NightAudit.jsx
frontend/src/features/platform/Platform.jsx
frontend/src/features/reservations/Reservations.jsx
frontend/src/features/reservations/ReservationTable.jsx
frontend/src/features/rooms/Rooms.jsx
frontend/src/main.jsx
frontend/src/shared/api.js
frontend/src/shared/format.js
frontend/src/shared/ui.jsx
frontend/src/shared/useData.js
frontend/src/shared/useSearch.jsx
frontend/src/style.css
frontend/vite.config.js
tests/regression.py
tests/smoke.py
SOURCE_TREE.txt
```

---

End of developer handbook. Keep this file synchronized with actual source changes.
