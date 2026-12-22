# HotelHub HMS — Modular Go backend

Release 0.2.0. This is a source-compatible restructuring of the local MVP, not an implementation of the remaining ERP modules.

## Package boundaries

| Package | Responsibility |
|---|---|
| `cmd/api` | Process startup and HTTP server configuration |
| `internal/config` | Environment variables, default address |
| `internal/database` | Connection pool, transaction-local tenant context, shared query helpers, hotel lock |
| `internal/server` | HTTP routes, operation/permission registry, authenticated tenant transaction and audit recording |
| `internal/auth` | Login/logout, identity, hashed sessions and authorized workspaces |
| `internal/access` | Tenant and hotel membership checks, effective permissions, authorization |
| `internal/platform` | Platform-only tenant provisioning and activation |
| `internal/navigation` | Menu visibility and permissions, effective context |
| `internal/menus` | Tenant menu overrides |
| `internal/modules` | Tenant module enablement |
| `internal/roles` | Role editing, assignment and revocation |
| `internal/members` | Tenant user registration |
| `internal/settings` | Configuration read model |
| `internal/hotels` | Hotel creation |
| `internal/dashboard` | Hotel operational statistics |
| `internal/rooms` | Room types and rooms |
| `internal/guests` | Guest registry |
| `internal/reservations` | Booking, cancellation, arrival and departure |
| `internal/billing` | Folios, payments, reversals, nightly room charges |
| `internal/housekeeping` | Cleaning tasks and room-ready transitions |
| `internal/nightaudit` | Business date closure |
| `internal/audit` | Audit report |
| `internal/request` | Request parsing |
| `internal/httpx` | API responses and error translation |

Most business packages expose operation functions in `service.go` and SQL constants in `queries.go`. This is a modular monolith with transaction-aware services, not a microservice architecture or a full interface-based repository architecture. SQL is executed in domain services through pgx and shared helpers. The frontend is unchanged in this release.

## Tenant request lifecycle

1. `server.Handler` matches a supported route.
2. `auth.Identity` authenticates the bearer token against an active session.
3. `server.tenant` begins a database transaction.
4. `access.Resolve` sets transaction-local tenant context and checks membership, hotel assignment, active modules and effective permissions.
5. `server.dispatch` matches the operation and checks its required permission.
6. The appropriate domain service uses the same transaction and validated scope.
7. Successful POST operations record an audit event before commit. Errors roll back.

Do not accept a tenant or hotel ID from a JSON request as a substitute for the validated scope. Do not start a new unscoped transaction inside a tenant service.

## Extending a module

Add a domain operation in its package; use parameterized SQL in its query file; register the method, operation code and required permission in `internal/server/operations.go`. Add a migration for any new permission or module, register its supported frontend page and menu, and test permission denial, cross-tenant access, transaction behavior and business invariants. Existing installations need explicit migrations; do not edit initialization SQL expecting it to update an existing volume.

## Validation

- All original SQL statements were compared byte-for-byte as a multiset and preserved.
- All 32 tenant operation keys and associated permission mappings were retained.
- Original DB schema, demo seed, frontend, smoke test and Compose file are unchanged.
- `gofmt` and the real standard-library configuration test passed.
- All packages and unit tests passed with an isolated temporary pgx API stub (not distributed). This is only a static/type and non-database logic check.
- `go mod tidy` against the real pgx dependency failed because the dependency server could not be resolved in the authoring environment. No real-driver build, Docker runtime or PostgreSQL integration test has been completed here.

Run `go test ./...` from this directory for backend checks. From the project root, `python tests/smoke.py --url <app-url>` checks a running instance. Use `python tests/regression.py access --url <disposable-demo-url>` for the access scenarios. See the [README testing section](../README.md#141-run-existing-checks) for the other groups and demo credentials.
