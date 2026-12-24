# HotelHub production operations

These jobs target a fresh dedicated PostgreSQL cluster with Ethiopia and Somalia in separate private schemas. They have no effect until installed and scheduled. Keep the Windows development database separate. Never run the development launchers, Compose seed, or numbered legacy upgrades against this installation.

## 1. Create a clean installation

Use PostgreSQL 17 with pgcrypto, btree_gist, verified TLS, a dedicated database owner capable of creating roles, and an empty database named hotel_prod. Use a direct connection for administration. Supply secrets from the host's secret manager. Keep them out of Git, shell arguments and logs. Use Python 3.11+ and PostgreSQL client tools on PATH.

Set PGHOST, PGPORT, PGUSER, PGDATABASE, PGSSLMODE=verify-full, PGSSLROOTCERT and PGPASSFILE (mode 0600). Set HMS_CONTROL_EMAIL to the real private operator address. Generate four different random secrets of 32–64 ASCII characters for HMS_ET_DB_PASSWORD, HMS_SO_DB_PASSWORD, HMS_CONTROL_KEY and HMS_CONTROL_INITIAL. The last is the private operator login password. Remove bootstrap secrets from the job after initialization.

    python3 ops/hotelops.py init --confirm-new-database hotel_prod

The transaction creates only the catalogs, two platform registrations and the private operator. Use the private control portal to add platform admins. Create real businesses and hotels from those accounts. Confirm currency, timezone, opening day and access before creating bookings.

For a first platform administrator without a running control portal, set HMS_COUNTRY to ET or SO, HMS_ADMIN_EMAIL to the platform operator's email, and HMS_ADMIN_INITIAL to a unique random temporary password of 24–72 bytes in the owner's secure environment. Run `psql -X -w -f db/first-platform-admin.sql` once per site. The script refuses a second administrator. Clear the bootstrap values and change the temporary password at first login.

### Railway GitHub deployment

Connect the repository root on main. Clear old custom build and start commands. Railway uses the root Dockerfile and railway.json. The web image contains compiled React and Go and no database credentials, SQL seeds or control portal. No local Docker installation is required. The optional local railway_bundle.py output is separate and unnecessary for GitHub deployment.

Use one dedicated PostgreSQL service and one web service per country. Initialize the database once from a trusted owner workstation as described above. The database owner cannot be used as the web login. Each web service needs the settings below and its own restricted DATABASE_URL. Use the database's private hostname, a URL-encoded runtime password and the verified TLS option, for example `postgresql://hms_app:<encoded-password>@<private-host>:5432/railway?sslmode=verify-full`. For a private CA, set HMS_DB_CA to the trusted root certificate PEM for the database. Never supply a private key. Do not set HTTP_ADDR or PORT manually. Generate the public HTTPS domain after /api/health returns 200. Check /night-audit loads after sign-in. The health route verifies database access, while /api/live checks the process only.

The free allowance can run out. Set usage alerts and keep the off-host recovery jobs separate. A per-minute external check may prevent idle sleep. Do not depend on this tier for uninterrupted hotel operations.

| Process | Database role | Settings |
| --- | --- | --- |
| Ethiopia API | hms_app | HMS_ENV=production, HMS_COUNTRY=ET, HMS_CURRENCY=ETB, HMS_TIMEZONE=Africa/Addis_Ababa |
| Somalia API | hms_so | HMS_ENV=production, HMS_COUNTRY=SO, HMS_CURRENCY=USD, HMS_TIMEZONE=Africa/Mogadishu |
| Control | hms_control | HMS_CONTROL_URL with verified TLS, loopback only |

Give each API only its own DATABASE_URL with sslmode=verify-full and sslrootcert pointing at the trusted CA. Set HTTP_ADDR to the private service listen address. Build the frontend with VITE_ENABLE_DEMO_LOGIN=false. Serve each country on its own HTTPS hostname and route /api/ only to that country's backend. Keep port 8090 private via an authenticated tunnel to 127.0.0.1:8090. Do not publish PostgreSQL or the control portal.

## 2. Backups and alerts

Use a separate non-root operations worker with PostgreSQL 17 client and server tools, GnuPG 2.4, Python and enough encrypted scratch space for a dump plus restored cluster. The example uses Linux systemd. On hosted schedulers run the same Python commands with the same environment. The drill requires initdb and pg_ctl. A web service redeploy alone does not schedule jobs.

Mount a durable off-host filesystem at /mnt/hotelhub-vault. Check the mount identity before placing an empty .hotelhub-vault marker there. Configure storage-side immutable snapshots, capacity alerts and retention, for example 30 days of hourly archives. The jobs never prune backups. Generate a high-entropy, single-line passphrase file of at least 32 characters outside the vault, readable only by the worker. Escrow a second copy separately. Loss of this key prevents recovery. Keep provider point-in-time recovery enabled when available. An hourly dump can lose up to the interval since the last successful snapshot.

Create three independent HTTPS heartbeat checks that accept POST to the success URL and its /fail suffix. Configure missed-run alerts to a monitored on-call destination. Use unique private URLs without query strings. The systemd files read one root-owned mode 0600 file per job in /etc/hotelhub. Use one NAME=value per line.

| File | Variables | Schedule and missed-run alert |
| --- | --- | --- |
| monitor.env | HMS_ET_URL and HMS_SO_URL as distinct HTTPS site origins, HMS_MONITOR_PING | Every minute, alert after 3 minutes |
| backup.env | PG variables above for a dedicated complete database reader with RLS bypass, HMS_BACKUP_DIR=/mnt/hotelhub-vault, HMS_BACKUP_KEY_FILE, HMS_BACKUP_PING | Hourly at minute 05, alert after 90 minutes |
| drill.env | HMS_BACKUP_DIR, HMS_BACKUP_KEY_FILE, HMS_DRILL_PING | Daily at 03:35 UTC, alert after 26 hours |

Never give the web API a backup credential. Verify that pg_dump can read all tables and sequences, including security records. PostgreSQL refuses incomplete dumps when RLS restricts the backup reader. Use a separate trusted worker to limit access to plaintext scratch files. Restrict vault writes to the backup job and allow read-only access for drills.

For systemd, install the repo read-only at /opt/hotelhub, create the hotelops service user and group, and grant them access to the mount, key and client credential files. Set PATH in the unit for the installed PostgreSQL version. Use an encrypted volume for /var/lib/hotelops. Then run as the host administrator.

    install -m 0644 ops/systemd/* /etc/systemd/system/
    systemctl daemon-reload
    systemctl start hotelhub@monitor.service
    systemctl start hotelhub@backup.service
    systemctl start hotelhub@drill.service
    systemctl enable --now hotelhub-monitor.timer hotelhub-backup.timer hotelhub-drill.timer
    systemctl list-timers 'hotelhub-*'

Verify all three successes and a controlled failure notification before accepting guests. Check journalctl -u hotelhub@backup.service for errors. Monitor /api/live for process availability and /api/health for database readiness. Configure the hosting platform separately for CPU, memory, disk, request errors and latency alerts. Confirm the recipient receives missed-run notifications even if the worker stops.

## 3. Restore after an incident

1. Stop writes and preserve the original database. Choose the last trusted archive before the incident. Review provider recovery points for a more recent consistent backup.
2. Provision an isolated fresh cluster with an empty database and no HotelHub roles. Keep it unreachable from application instances. Use the original PostgreSQL major version and extensions.
3. Load only the new database's owner PG settings and HMS_BACKUP_KEY_FILE. Verify the target and the archive provenance. Run the command below with the exact archive path.

       python3 ops/hotelops.py restore --archive /mnt/hotelhub-vault/FILE.dump.gpg --confirm-new-database hotel_recovered

4. The process restores the database, reapplies search paths, verifies roles and country boundaries, and clears old sessions and reset tokens. All three runtime roles start NOLOGIN. If anything fails, quarantine the target and retry on a fresh cluster. Never run init before restore.
5. Reconcile room occupancy, payments, guest balances and last closed dates against independent records. Review recent user and permission changes. Set fresh role passwords through the secret manager or psql's interactive password command, then enable LOGIN on hms_app, hms_so and hms_control. Switch the services to the verified target, test each site and take a new backup. Keep the previous database isolated for rollback.

## Verification

Run python tests/production.py for isolated TLS, bootstrap, backup and recovery checks. It requires PostgreSQL tools, Go, OpenSSL and GPG. Windows tests use Git for Windows usr/bin on PATH. Run python tests/test_hotelops.py for simulated heartbeat failures. No live alert or production target is used by these tests.
