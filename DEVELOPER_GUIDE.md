# HotelHub developer guide

Run the PowerShell commands from the **hotel-platform** folder containing `compose.yaml`. Start with Docker for the whole app. Add Vite for live React updates. Use the native setup if you want to debug Go or work without Docker.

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

The production build writes `frontend/dist`. There is no frontend unit-test script. Check the changed screen in a browser. The smoke test only checks API and database connectivity. For native Go, use port 8080.

**Regression tests modify data.** Run these only in a disposable Compose project. Some tests run SQL through `docker compose exec db` in the current project. Confirm the URL and Compose project point to the same disposable database. Changing the URL alone does not redirect those SQL commands.

```powershell
. .\scripts\local-environment.ps1
$env:HMS_DEMO_PASSWORD = $localSettings.HMS_DEMO_PASSWORD
try {
    python .\tests\regression.py all --url http://127.0.0.1:8088
} finally {
    Remove-Item Env:HMS_DEMO_PASSWORD
}
```

Replace `all` with `access`, `management`, `stays`, `modules`, `tariffs` or `laundry` for a focused run.

## 7. Troubleshooting

| Symptom | First check |
| --- | --- |
| Docker engine or named pipe missing | Start Docker Desktop in Linux container mode and wait until `docker version` shows a server. |
| Web returns 502 or health fails | Check `docker compose ps` and `docker compose logs --tail=80 api db`. For native PostgreSQL, inspect `.local/postgres.log`. |
| Vite opens but login fails or data differs | Test the proxy target's health endpoint directly. Confirm the proxy and database ports against the workflow table. |
| Missing table or column after an update | Check which upgrade scripts apply to the existing database. Preserve the volume and back up its data first. |
| Port 5173 is busy | Stop the previous Vite process or run `npm.cmd run dev -- --port 5174`. |
| A screen is missing or returns 403 | Check the selected hotel, active modules, menu visibility and effective permissions in `GET /api/hms/context`. |
