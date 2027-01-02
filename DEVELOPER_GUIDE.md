# HotelHub developer guide

For live hotels use the [production initialization, monitoring and recovery runbook](ops/README.md). The local launchers and Compose load demonstration records.

## Platform setup

Open `/platform` as an administrator. Registration shows the local currency and time zone automatically. Enter the hotel's tax percentage, using zero where appropriate. Existing prices and tax settings are preserved. For managed platforms the Super Admin default overrides the currency shown in the startup configuration table below. Amounts use two decimal places.

### Private Super Admin

After setting up both local sites, use `./start-super-admin.cmd` and open http://127.0.0.1:8090. The launcher backs up the database before initial setup, creates a restricted login for the control service and saves the initial `super@local.test` password in the ignored `.local/super-admin-password.txt` file. Keep this file private. The portal binds only to localhost. Sessions expire after 30 minutes and the browser keeps the token in memory. Sign out before sharing a screen.

- **Change currency** sets one default for future businesses in that platform. There is no conversion. Existing bookings and businesses keep their currency. Staff must refresh an outdated registration before saving. Local admins cannot change the default.
- **Add administrator** creates a full local platform administrator with a temporary password. Provide it privately. A new administrator must replace it at first login. Disabling an administrator revokes sessions. The last active administrator stays enabled.
- **New platform** registers a country, time zone and supported currency. The current ledger stores two decimals. The portal excludes currencies that require more. For an additional platform run the command displayed in the card, such as `./start-platform.cmd KE`, in the project folder. This runs database setup outside the portal, using an isolated schema and login in the same database. Refresh Super Admin, add the first local administrator and use the displayed web port. Repeat the launch command after a reboot. The configured status indicates a provisioned schema, not a live health check.
- **Recent changes** shows the latest 30 changes. The portal API does not provide hotel, guest, payment or workspace access. Anyone controlling administrator creation is highly privileged. Restrict the Windows account and database-owner credentials accordingly.

The control process uses a separate PostgreSQL role. Each local API reads a single local view for registration defaults. The operator portal is a local development setup. Before hosting it externally, arrange private network access, TLS, individual operator credentials, MFA, secret rotation and audited provisioning. Never expose the local launcher or its owner credentials as an HTTP endpoint.

### Two local sites in one PostgreSQL database

Use Git Bash from the repository root. Start Ethiopia with `./start-local.cmd` and Somalia with `./start-somalia.cmd`. Both use the existing local `hms` database on port 55432. Each site uses a separate schema, restricted PostgreSQL login and browser origin. Neither application has a country selector.

| Local setting | Ethiopia | Somalia |
| --- | --- | --- |
| Platform | http://127.0.0.1:5173/platform | http://127.0.0.1:5174/platform |
| API port | 8080 | 8081 |
| Schema | public | somalia |
| Database role | hms_app | hms_so |
| Local administrator | platform@demo.local | platform.so@demo.local |
| HMS_COUNTRY | ET | SO |
| HMS_CURRENCY | ETB | USD |
| HMS_TIMEZONE | Africa/Addis_Ababa | Africa/Mogadishu |

The first Somalia startup backs up the database and runs `db/local-somalia.sql` in one transaction. It creates an empty site with a single administrator using the initial local demo password. Change this password separately in Account. Keep the ignored `.local/somalia-db.key` private. This launcher leaves the Somalia API and Vite running in the background. Their process IDs are recorded in `.local/so-api.pid` and `.local/so-web.pid`. Verify the processes before stopping them. Keep PostgreSQL running while either site is in use.

In DBeaver refresh the Schemas node. The database owner can see both schemas and a full database backup contains both. Apply future migrations to each schema separately with the appropriate search path and role grants. Run `python tests/native.py shared-db` to verify two APIs against one temporary database.

For databases predating the country column, back up first and apply `db/24-countries.sql` once with the database owner connection. Use `psql -X -v ON_ERROR_STOP=1 --single-transaction -v legacy_country=ET -f db/24-countries.sql` only after verifying all businesses are Ethiopian. New installations use the schema directly. Keep demo seeds out of production.

For a future independent launch, migrate only the intended schema and its grants to a clean database. Set DATABASE_URL and the three HMS variables in that API environment. Provision separate hosting, database, administrators, backups, document storage and mail delivery. Keep billing rules, receipt templates, numbering and any payment provider credentials local to that installation. Verify taxes and payment processes before going live. Current payments are manually recorded. Dedicated document storage and automated payment providers are future work.

Test local registration and startup mismatch rejection with `python tests/native.py countries`. Test the same API with a temporary Somali configuration using `python tests/native.py somalia`. Both use disposable clusters.

Only platform administrators with `tenants.manage` can create properties. In **Platform > Hotel Businesses**, use **Add branch** on the existing company. Hotel settings only manage existing properties. Legacy `hotels.create` grants have no effect.

### Unique login emails

All country sites bound to the same control database share a login email registry. This includes hotel staff, owners, country admins and private operators. Disabled accounts keep their addresses reserved. Guest contact details are unaffected. Case and surrounding spaces are ignored.

New control installations include this rule. For an existing shared database, verify an encrypted backup first and run `psql -X -1 -v ON_ERROR_STOP=1 -f db/33-login-emails.sql` once as the database owner. The migration locks account writes briefly. It preserves existing duplicates and blocks new ones. Check `SELECT count(*) FROM control.login_emails WHERE holders > 1` and resolve any remaining collisions using distinct approved addresses. Never merge accounts across countries. If another site is added later, register its existing addresses and install its reservation trigger before enabling sign-in.

**Register Business** creates a company, its first property and the owner in one transaction. Verify the currency and time zone before submitting. Platform administrators with access delegation start with Managing selected and must approve the permissions before registration. Choose Monitoring for read-only oversight. Without delegation authority, only Monitoring is available. Operations apply to the first property. Team access for a company owner covers staff across the business. Existing assignments stay in place.

### Staff and roles

Open **Administration**. Managing owners and hotel managers start on **Staff & roles**. Other users see only the sections their permissions allow. Choose **Add member**. The current hotel is preselected. Enter the employee's name, unique login email and temporary password, choose a role and create the member. They must change their password at first sign-in.

- Managing owners can use **Change branches** to assign one role at multiple hotels. They can appoint a Hotel Manager and use **Roles > Create staff role** to combine eligible hotel duties.
- Hotel Managers can add, edit, deactivate and reactivate employees working only at their current branch. They can assign Receptionist, Cashier, Housekeeping or Night Auditor. Shared staff, managers and custom roles require the owner.
- Assign cleaning tasks by employee in Housekeeping. Employees with the new Housekeeping role can start and complete only their own tasks.
- Monitoring owners have no staff controls from ownership alone. Company owners need a role with members.view, members.create, roles.assign and roles.revoke together at an active property or company-wide. Only the designated HOTEL_MANAGER code grants the manager workflow.
- Protected accounts and complex legacy assignments stay outside the simplified editor. Use the platform's access controls for those. Access history lists recent changes made through Staff & roles.

The former `/staff` link opens `/settings`. Existing menu entries from migration 38 are ignored. No database update is required. Deploy the API and frontend together. Verify with `python tests/native.py access` and `python tests/native.py browser` on an isolated test instance.

Use **Continue setup → Initial setup → Enter hotel** to configure rooms and rates. The checklist reads saved room types, active rooms and an active member's booking role. It does not certify readiness for production. Verify tax, services, staff permissions and business date before taking bookings. **Exit hotel** closes the audited two-hour session.

**Services** shows global capabilities. **Business services** controls which services the company can enable. **Settings → Modules** opens **This branch** for the hotel selected in the header. Use **Company settings** to control availability across the business. Both changes require business-wide `modules.manage`. New branches inherit company settings. A branch can turn off an optional service and its choice survives company-wide changes. Finish open cleaning tasks before disabling Housekeeping. Staff with room readiness access can then mark rooms clean from the room board.

For existing databases, back up and verify the target first. Run `psql -X -1 -v ON_ERROR_STOP=1 -v site=public -f db/32-branch-services.sql` against the intended Ethiopia database. Use the correct schema name for other deployments. Sites awaiting migration retain company-wide controls. Fresh installs include the column.

### Direct hotel access

Choose a branch in Hotel businesses. Continue setup opens rooms, Assign booking access opens Team, and Manage hotel opens the overview. Exit hotel returns to the business list. Access is limited to one branch per login for up to two hours, subject to the earlier login expiry. A new branch replaces the previous grant. Ordinary visits do not generate audit events. Business changes and denied operations retain their existing audit paths.

For an existing installation, verify a restorable backup. Run each migration with psql using `-X -1 -v ON_ERROR_STOP=1`. Run `db/36-login-hotel-access.sql` once per application schema with `-v site=public` or the actual schema. Apply `db/36-control-access.sql` once if the control portal is installed. Roll out the new APIs and frontend to every instance before removing old access tables. Confirm direct entry, a context read and exit with each portal. Users with an old workspace may need to reopen it.

Only after approval, count the rows of `management_sessions` and the successful `platform_management` events with action `management.enter` or `management.exit` in each schema. Use `db/37-remove-visit-history.sql` with the exact site and the counts supplied via `-v expected_sessions=N -v expected_visits=M`. It aborts on a mismatch. Verify business changes remain. Do not roll back to an older API after cleanup without restoring the compatible database and invalidating stale sessions. Fresh schemas already use the login row and skip these migrations.

### Room type codes

Before deploying the API to an existing site, verify a backup and apply `psql -X -1 -v ON_ERROR_STOP=1 -v site=public -f db/34-room-type-codes.sql` once as the schema owner against the intended database. Replace `public` with the exact schema for each site, such as `site_et` or `site_so` on Railway. Fresh installations already include the column.

After migration 34, run the same command with `db/35-existing-room-codes.sql` to assign missing codes before exporting. Existing codes stay fixed even when a type is renamed or retired. Another hotel can use the same code.

Room board > Room type generates a code from three letters and three digits. The API assigns the final number at save time. Choose Import from Excel to download the three-column type template. Use Add multiple rooms > Import from Excel for room numbers, type codes and floors. Download a fresh template for the selected hotel. Use the first sheet and keep the headers. Use text for room numbers with leading zeros. Paste tab-separated rows or choose an .xlsx up to 1 MB. Review up to 100 rows per import. An error cancels the entire batch. The original workbook stays in the browser.

 **Activity history** shows up to 100 recent platform events for that company. Global registry changes are logged separately on the server.

Codes beginning with `SMOKE_` identify test businesses. They are excluded from overview totals and listed in **Developer tools**. This filter does not isolate databases. Use the disposable native test runner for automated testing.

Run commands from **hotel-platform**. For an existing native Windows setup, run `./start-local.cmd` in Git Bash or `.\start-local.cmd` in PowerShell. Open http://127.0.0.1:5173 and leave the terminal open. See section 4 for first-time setup and the [Somali hotel setup guide](docs/HOTEL_SETUP_SO.md) for staff workflows.

| Workflow | Browser | API destination | PostgreSQL on the host |
| --- | --- | --- | --- |
| Docker Compose | http://127.0.0.1:8088 | Nginx forwards to `api:8080` inside Docker | 127.0.0.1:15432 |
| Vite with Docker | http://127.0.0.1:5173 | Vite forwards to 127.0.0.1:8088 | 127.0.0.1:15432 |
| Vite with native Go | http://127.0.0.1:5173 | `start-local.cmd` selects 127.0.0.1:8080 | 127.0.0.1:55432 |

The two databases store **separate data**. A booking made in one will be absent from the other.

## 1. First setup

For Docker, install Docker Desktop with Linux containers and Compose v2. Start Docker Desktop. The first build needs internet access. For local development, use Node.js 22 with npm, Go 1.23 as specified in `backend/go.mod`, and PostgreSQL 16 for the parts you run outside Docker. Python 3 runs the HTTP tests.

Run this once before either setup. The helper creates an ignored root `.env` with three random passwords if it is missing. It preserves existing settings.

```powershell
Test-Path .\compose.yaml
. .\scripts\local-environment.ps1
```

The first command should return `True`. If the helper reports an empty setting, edit `.env` privately using [.env.example](.env.example) as a reference. Use separate URL-safe values without quotes or spaces.

| Variable | Purpose |
| --- | --- |
| `POSTGRES_PASSWORD` | Bootstrap password for the database owner `hms_owner` |
| `HMS_APP_PASSWORD` | Password for the restricted API role `hms_app` |
| `HMS_DEMO_PASSWORD` | Initial password for seeded demo users |
| `HMS_HOST_PORT` | Optional Compose web port, default 8088 |
| `VITE_ENABLE_DEMO_LOGIN` | Build-time demo email shortcuts, enabled by default in Compose |
| `HMS_MAIL_DRIVER` | Defaults to `none`. Use `outbox` for local reset delivery or configure SMTP using the example file |

Keep passwords and tokens out of Git, screenshots, logs and frontend variables. Existing databases retain their original credentials when you edit `.env`. Native scripts load only the three password settings. Set other native options in the API terminal environment.

## 2. Run the whole app with Docker

```powershell
docker version
docker compose version
docker compose config --quiet
docker compose up --build -d
docker compose ps
Invoke-RestMethod http://127.0.0.1:8088/api/health
```

Wait for `db` to become healthy and for `api` and `web` to run. The health response should show `status` equal to `ok`. Open [HotelHub](http://127.0.0.1:8088) and sign in with the demo password from your private `.env`.

| Seeded email | What to try |
| --- | --- |
| `owner@demo.local` | Select a hotel, then open Rooms and Reservations |
| `desk@demo.local` | Check the restricted reception workspace |
| `platform@demo.local` | Open platform administration |

After editing Go or the packaged frontend, rebuild the relevant service. Run only the commands you need.

```powershell
docker compose up -d --build api
docker compose up -d --build web
docker compose logs --tail=80 db api web
docker compose down
```

`down` stops the stack and retains the database volume. Adding `-v` deletes the volume and its hotel data.

## 3. Run React with live updates

Keep the Docker stack running for the default proxy. In another PowerShell terminal run the following commands.

```powershell
Set-Location .\frontend
npm.cmd ci
npm.cmd run dev
```

Open http://127.0.0.1:5173. Run `npm.cmd ci` on first setup and after lockfile changes. Stop Vite with Ctrl+C. If you changed the Compose web port, update the proxy in [vite.config.js](frontend/vite.config.js) to match.

## 4. Run PostgreSQL and Go without Docker

**Daily startup on Windows** — If the project already has a local database in `.local/postgres` and a matching `.env`, double-click [start-local.cmd](start-local.cmd) or run `.\start-local.cmd` from the repo root. It starts PostgreSQL if needed, builds and runs Go, and starts Vite. Keep the window open and visit http://127.0.0.1:5173. Run it once per session. This launcher does not require PowerShell scripts or Docker.

**DBeaver** — Edit the PostgreSQL connection named `hms`. Use host `127.0.0.1`, port `55432`, database `hms`, user `hms_owner` and the local database's original `POSTGRES_PASSWORD`. Click **Test Connection**, then **OK**. Port 15432 belongs to the separate Docker database. Use the PostgreSQL major version recorded in `.local/postgres/PG_VERSION` for an existing cluster.

**First setup or separate terminals** — Ensure PostgreSQL's `bin` directory is on PATH. In terminal 1, start the local database and API.

```powershell
Get-Command initdb, pg_ctl, psql, go
.\scripts\start-local-db.ps1
.\scripts\start-local-api.ps1
```

The first script initializes `.local/postgres` on first use and starts PostgreSQL in the background. The second runs `backend/cmd/api` in the foreground. Restart it after Go changes.

In terminal 2, check the API directly.

```powershell
Invoke-RestMethod http://127.0.0.1:8080/api/health
```

For manual startup, set the proxy in terminal 2 before running Vite.

```powershell
$env:HMS_API_TARGET = 'http://127.0.0.1:8080'
Set-Location .\frontend
npm.cmd ci
npm.cmd run dev
```

Use a fresh terminal for the default Docker proxy. Stop Go and Vite with Ctrl+C in their terminals. Stop the native database from the repo root with `pg_ctl stop -D .\.local\postgres -m fast`.

## 5. Find the code

| Area | Files and responsibilities |
| --- | --- |
| React shell | `frontend/src/main.jsx` mounts React. `app/App.jsx` manages the session and workspace selection. `app/Workspace.jsx` maps screens to data operations. |
| Frontend features | `frontend/src/features/` contains auth, platform, administration, dashboard, rooms, availability, reservations, guests, rates, billing, housekeeping, laundry, night-audit and audit. |
| Shared frontend | `frontend/src/shared/` holds HTTP requests, data loading, navigation, search, formatting and UI components. Global styles live in `frontend/src/style.css`. |
| Go entry point | `backend/cmd/api/main.go` starts the service. `backend/internal/config` reads `DATABASE_URL` and `HTTP_ADDR`. |
| Routing and access | Under `backend/internal/server/`, `server.go` defines routes, `tenant.go` manages request scope and transactions, and `operations.go` maps methods and operations to permissions and handlers. |
| Backend domains | `backend/internal/` groups services and SQL by domain. Examples include rooms, reservations, rates, guests, billing, housekeeping, laundry and nightaudit. Administration spans hotels, settings, members, roles, grants, modules, menus and navigation. |
| Shared backend | `auth`, `platform`, `access`, `audit`, `database`, `request` and `httpx` handle identity, platform operations, permissions, audit records, database helpers and HTTP input/output. |
| Database | [01-schema.sql](db/01-schema.sql) defines the current schema, roles and row-level security. [02-demo.sql](db/02-demo.sql) seeds demo data. |
| Platform finance | [Hotel revenue](docs/implementation/platform-revenue.md), [subscriptions](docs/implementation/platform-subscriptions.md), [invoices and receipts](docs/implementation/platform-invoices.md) and [commission and hybrid terms](docs/implementation/platform-commission.md) cover permissions, upgrades and tests. |
| Billing access and coverage | [Assign billing contacts, restrict owner access and schedule shared fees](docs/implementation/billing-access.md). Existing sites require migration 31 after 30. |
| Billing review | [Phase 5 setup](docs/implementation/billing-review.md) covers opt-in owner reminders, payer statements, annual estimates and manual transfer checks. |
| Future billing options | [Prepare country drafts](docs/implementation/billing-review.md#prepare-country-drafts) for eBirr, annual prepayment and grouped payments without activating them. |

**Trace a reservation** from `features/reservations/Reservations.jsx` through `shared/api.js` to `POST /api/hms/reservations`. The client sends a bearer token, `X-Tenant`, `X-Hotel` and, when applicable, `X-Management-Session`. The server resolves scope, checks permissions, invokes `reservations/service.go` and runs SQL from `reservations/queries.go`. The tenant handler records the write in the same transaction before commit.

### Adding or changing a feature

1. Define the operation, input, permission and expected error responses. Register tenant operations in `server/operations.go`. Check management-mode rules and audit target handling.
2. Keep SQL parameterized and scoped to the authorized tenant and hotel. Use the request transaction. Follow existing locking patterns for room inventory and money changes.
3. For schema changes, update the fresh schema and provide an upgrade script for existing databases. Both startup paths initialize with files 01 and 02 only. Review applicable numbered upgrades against the installed schema and test on a backup copy before applying them. Rebuilding containers does not migrate existing data.
4. Add the React feature and its data operations in `Workspace.jsx`. Check menu registration, module availability and permissions. Enforce permissions in Go even when the UI hides a button.
5. Test success, invalid input, denied access and switching hotels. For billing and rates, test retries, rounding and business-date changes.

## 6. Verify changes

Run from the repo root after installing frontend dependencies.

```powershell
Push-Location .\backend
go test ./...
go vet ./...
Pop-Location
Push-Location .\frontend
npm.cmd run build
Pop-Location
python .\tests\smoke.py --url http://127.0.0.1:8088
```

The production build writes `frontend/dist`. Use `npm.cmd test` in `frontend` to check calendar and reservation rendering. Check the changed screen in a browser. The smoke test only checks API and database connectivity. For native Go, use port 8080.

**Without Docker**, run `python tests/native.py all` from the repo root, or use `python tests/native.py long-stay` for a focused check. This builds a temporary Go API, initializes a disposable PostgreSQL database on a separate port, seeds fictional records and shuts down both services afterward. Put PostgreSQL tools and Go on PATH. Your existing hotel database is not used.

For browser testing, install the frontend dependencies with `npm --prefix frontend ci`. The optional browser suite also needs Microsoft Edge and `playwright-core` available to Node. Install the test dependency locally with `npm --prefix frontend install --no-save --package-lock=false playwright-core` if unavailable. Run `python tests/native.py browser` separately from the API suite. It uses isolated credentials, PostgreSQL, Go and Vite. It registers a business, checks both owner profiles, creates a room and guest, books a stay, and follows a separate seeded stay through check-in, manual payment, checkout and cleaning. It opens the permitted menus and checks for page overflow at 390, 700 and 1366 pixels.

**Compose regression tests modify data.** Run these only in a disposable Compose project. Some tests run SQL through `docker compose exec db` in the current project. Confirm the URL and Compose project point to the same disposable database. Changing the URL alone does not redirect those SQL commands.

```powershell
. .\scripts\local-environment.ps1
$env:HMS_DEMO_PASSWORD = $localSettings.HMS_DEMO_PASSWORD
try {
    python .\tests\regression.py all --url http://127.0.0.1:8088
} finally {
    Remove-Item Env:HMS_DEMO_PASSWORD
}
```

Replace `all` with `access`, `management`, `stays`, `modules`, `tariffs`, `laundry`, `extensions`, `long-stay`, `checkout-review` or `ledger` for a focused run.

### Stay extensions and occupancy

Apply [migration 22](db/22-phase10-stays.sql) and then [migration 23](db/23-stay-management.sql) to a backed-up existing database before starting the updated API. A fresh database initialized with the current schema already includes it. Restart the API after a backend change. The launcher reuses a running server.

- **New reservation** reads the hotel calendar date from the server each time the form opens. Arrival starts today or on the first open business date if later. Departure starts one night later. Moving arrival preserves the number of nights. Book up to 366 nights at a time. A clean, active, vacant room of adequate capacity can check in on hotel-local today even while accounting is behind. Check-in is also available on the open business date for historical reconciliation. Future dates remain blocked.
- The first room night is posted on arrival using the locked rate. While arrival is ahead of the open business date, guest payments, charges and checkout use hotel-local today. For stays already in the accounting cycle, those actions use the open business date. Review the displayed checkout date. Checkout previews missing room nights through the night before departure and posts them on confirmation. A missing charge on a closed date requires manager review. Closing an old day cannot duplicate a posted night.
- **Default nightly price** is set under **Room board ? Room type**. For a hotel with the same price every night, this is all you need.
- **Room board > Availability calendar** covers 14 upcoming nights including today. Choose a floor or filter for rooms open throughout the displayed period. Stars mark special prices. **Stay history** covers the previous 28 nights for users with room and reservation viewing rights. Guest names, posted charges and closing timestamps require their respective permissions. Historical rows use current room labels and floors. A missing stay on an unclosed night is unverified.
- **Special pricing** lets you schedule prices for specific dates in a month or year. Under **Settings ? Modules ? This branch**, turn off **Special pricing** to pause schedules and hide the pricing page. New bookings and extra nights then use default prices unless an authorized user overrides a booking. Existing booked nights retain their agreed prices. Turning the feature back on resumes saved schedules for that branch. This setting uses migration 32 and starts on. Editing starts at the later of today and the open business date. Base prices and CSV imports require positive rates. A complimentary override requires the relevant tariff write permission, `reservations.rate_override`, explicit approval and a reason. It applies to one date for the whole room type. The browser builds an editable CSV with blank rates and a separate worked example for users with `rates.import`. The room type ID takes precedence over the name. Keep both together when copying rows. Other pricing staff can download a fictional practice file. Preview records a batch, and only confirmation changes prices. Use `python tests/native.py operational-dates` and `python tests/native.py tariffs` for isolated checks.
- Overview starts with all-time totals and shows the current outstanding balance for open accounts. Reports opens on the last seven days through today at the hotel. **Activity date** uses the hotel-local time each entry was recorded and the paid date for expenses. **Business date** follows the accounting ledger. Select **Open business day** to review the date awaiting Night audit. A custom range includes both dates and can cover up to 366 days. The selected range carries across report tabs and exports.
- Changing dates or guest count clears the room selection. Confirm the room total again after refreshing availability. If a rate change affects the total during booking, the server rolls back the reservation.
- In Reservations enter the total number of occupants. Older reservations default to one because the earlier system did not collect the headcount.
- Select **Fixed departure** by default. For an uncertain stay, agree on the first departure with the guest and choose **Flexible**. Every occupied room remains unavailable for new bookings until staff check the guest out.
- Open **Stay Management** at `/stays` alongside Reservations. Its menu inherits Reservations visibility. View current guests, due or overdue departures, blocked rooms and previous stays. Room and billing information require the corresponding view permissions. **Blocked** lists unavailable rooms and rooms awaiting cleaning. **In house** includes all checked-in guests.
- **Stay history** shows original and revised departures, staff, ledger activity and actual checkout when recorded. Unrecorded historical departures remain unknown. Active nights count elapsed calendar nights in the hotel timezone. Posted charges follow the business date and may differ.
- Authorized staff with `stays.extend` can switch a confirmed or checked-in booking between fixed and flexible from Reservations. Only choose flexible with guest consent. A daily reminder alone never enables automatic billing.
- The API checks on startup and every five minutes while running. A flexible guest due on 28 December has the whole departure day to check out. If still checked in after midnight on 29 December in the hotel's time zone, the API extends departure to the 29th and posts the 28th at the applicable room price. Fixed stays and unoccupied bookings never renew.
- After downtime, each pass processes up to 31 elapsed extension nights per stay. A conflicting booking or unavailable room stops that stay at the first blocked night. Review **Stay Management > Overdue**. The room stays occupied until checkout. Switching to fixed stops future renewals and keeps posted nights.
- Renewal writes stay history, nightly rates and the guest charge together. The first background renewal creates an inactive **Automatic renewal** actor with no membership or usable password for attribution. The hotel lock and unique nightly references prevent duplicate charges across replicas and Night Audit.
- Continue Night Audit to post any outstanding original nights and close business dates. It can still renew due flexible stays. The worker never closes a day, checks anyone out or takes payment. The server must be running for timely renewals. It catches up after restart.
- Run `python tests/native.py automatic` for the isolated background renewal, overlapping worker, conflict and checkout checks.
- Run `python tests/native.py flexible` to exercise renewals and conflict handling in an isolated database.
- With `stays.extend`, open **Reservations > Extend stay**. Choose one night, seven nights or a later date. Check the additional cost and the amount due now before confirming. Existing bookings are preserved. If dates conflict, the desk must arrange any room transfer separately.
- **Due Today** shows checked-in guests whose departure is due or overdue. Open **Check out** from Reservations, Stay Management or Guest accounts. If **Receive payment** is the main action, open the adjacent more actions menu. Review the checkout date, room nights, extras and payments. Early departure excludes future unposted nights. The first night remains billable even for same-day checkout.
- **Fully paid** guests can check out immediately. An optional early departure reason is available. Checkout releases the room for housekeeping and stops renewal.
- **Receive payment** records the amount still due. Verify receipt in cash, the bank account or the mobile wallet first. Leave the reference blank to generate one. Payment and checkout commit together. A changed balance requires a refresh.
- **Pay later** and **Waive balance** require a manager or managing owner at the selected hotel with checkout and guest account access. Enter the collection plan or waiver reason. An authorized collector can record a partial payment in the same checkout. A waiver reduces charges without recording cash. For a deferred balance use **Guest accounts > Receive payment** after departure. The final payment closes the account. See **Reports > Outstanding balances**.
- **Refund guest** records money already returned. **Keep credit** requires guest consent and leaves the account open for a later refund. Both require refund access. The credit stays on the original folio. Review new adjustments in **Reports > Refunds & waivers**. Reversing a mistaken payment is a separate action under **Guest accounts > Details** before departure.
- Deploy the matching API and frontend together. These changes use the existing ledger and require no additional database migration. Run `python tests/native.py checkout-review` for the settlement scenarios and `node tests/cashier-access.mjs` from the frontend directory for desktop and mobile form checks.
- If the business date is behind, verify when the guest actually departed. Close active dates individually in Night audit. A separate confirmation can close up to 90 consecutive empty dates starting from the current business date. The server rechecks the range and records each close. No dates advance automatically.
- **Guest registration** in Guests and Reservations requires a full name and mobile number. Email, nationality and document details are optional. New guest forms suggest the company country. Staff can change or clear it. Existing profiles retain their nationality when edited. Profiles without a mobile number can still be selected for a reservation but require one when saved.
- **Guest accounts > Details** fetches the selected folio by ID. Printing is disabled until the entry amounts agree with the totals.

## 7. Troubleshooting

| Symptom | First check |
| --- | --- |
| Docker engine or named pipe missing | Start Docker Desktop in Linux container mode and wait until `docker version` shows a server. |
| Web returns 502 or health fails | Check `docker compose ps` and `docker compose logs --tail=80 api db`. For native PostgreSQL, inspect `.local/postgres.log`. |
| Vite opens but login fails or data differs | Test the proxy target's health endpoint directly. Confirm the proxy and database ports against the workflow table. |
| Missing table or column after an update | Check which upgrade scripts apply to the existing database. Preserve the volume and back up its data first. |
| Port 5173 is busy | Stop the previous Vite process or run `npm.cmd run dev -- --port 5174`. |
| A screen is missing or returns 403 | Check the selected hotel, active modules, menu visibility and effective permissions in `GET /api/hms/context`. |

## Hotel reports

Install frontend packages with `npm.cmd ci` in `frontend` after pulling dependency changes. The dashboard and report APIs need the updated Go server. No additional reporting migration is required after migration 23.

- Open `/dashboard` for hotel-local operations and business-date financial totals. Dashboard-only access excludes financial amounts.
- Open `/reports` to choose a report and period. Use the date inside a calendar week, month or year or enter a custom range. Ranges are inclusive and limited to 366 days. Weeks start on Monday.
- `GET /api/hms/reports?type=finance&from=2026-12-01&to=2026-12-31` checks `dashboard.view` and the corresponding permission in the scoped hotel. Finance, payments and balances require `folios.view`. Occupancy requires `rooms.view`, stays require `reservations.view`, housekeeping requires `housekeeping.view` and staff activity requires `audit.view`.
- Hotel users see only confirmed member actions in the Audit trail, staff reports and Team history. Hotel users need company-wide `audit.view` to open the Audit trail. A branch-only assignment does not qualify. Authorized platform auditors can review platform changes for the selected branch in its Audit trail. Unclassified events stay private. These filters preserve the original records.
- Revenue excludes separately posted tax. Net collections include signed reversals. Outstanding balances include earlier debt carried into the period and exclude guest credits. Historical occupancy is an estimate using current active capacity. Housekeeping groups tasks by creation date and current assignee. Staff activity uses the hotel time zone.
- Excel and PDF downloads are generated in the browser from the displayed report. Treat files containing guest or financial information as confidential.
