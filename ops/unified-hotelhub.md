# One HotelHub release for two sites

Run one web service and one existing PostgreSQL instance. Keep both database roles and
schemas. A release or outage of this web service affects both sites.

| Entry point | API | Database role | Schema |
| --- | --- | --- | --- |
| / | /api/ | hms_app | site_et |
| /so/ | /so/api/ | hms_so | site_so |

Use the existing ET service with HMS_ENV=production, HMS_COUNTRY=ET, its original
DATABASE_URL and HMS_DB_CA. Set HMS_SO_DATABASE_URL from the existing Somalia service's
database secret on the same PostgreSQL server. Both URLs require sslmode=verify-full.
The Somalia defaults are USD and Africa/Mogadishu. Verify the stored installation
defaults before rollout. Without the extra variable a standalone service still works.

Both login pages use the same app. Session keys differ by path, but both paths share
one browser origin. Serve only trusted application code on this host. Each API checks
its own credentials and permissions. Bookmarks on the old Somalia hostname need
updating. The old domain does not redirect automatically.

## Release and rollback

1. Verify backups and migrations through 039 on both schemas. Verify the Expenses
   permission assignments and menu visibility independently. Do not replay 039
   on an already migrated database.
2. Run the backend Go tests, frontend tests and production build. With local PostgreSQL,
   Edge and playwright-core available, run python tests/native.py shared-db with
   UNIFIED_BROWSER=1 to exercise both logins and expense categories.
3. Before merging to main, disconnect the second service's automatic deployments.
   Keep its current deployment available during the transition. Stage the extra
   secret with the unified release on the ET service. Check /api/health for both
   pools and /so/api/health for Somalia.
4. Verify sign-in, currency, time zone, Expenses navigation, dashboard and reports
   for each site. Restore missing Expenses menu entries only once the corresponding
   UI is available. Share the new Somalia URL before retiring the old service.
5. After cutover, keep one web service connected to main. For rollback, restore
   standalone Somalia at its old URL, remove HMS_SO_DATABASE_URL from ET and
   restore the previous compatible image and menu visibility. Keep both schemas.

## Cost checks

Compare equal periods of Railway usage before and after rollout. Track PostgreSQL
memory separately from app memory, CPU, egress and storage. Each unified pool
allows at most four connections, with no minimum and a two-minute idle threshold.
Watch request latency and pool waits at peak traffic. Background renewal checks run
every five minutes per country. Do not suspend these checks to reduce idle usage.
