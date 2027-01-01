"""Run HTTP regression tests against a disposable local PostgreSQL cluster, without Docker."""

import argparse
import os
from pathlib import Path
import secrets
import socket
import subprocess
from tempfile import TemporaryDirectory
import time
from urllib.request import urlopen

from regression import Demo, GROUPS, ROOT
import json
from subscription_checks import check_subscriptions


def automatic_stays(demo, api_path, api_env):
    from datetime import date, timedelta
    from regression import historical_property, test_phone, find_row
    scope = historical_property(demo, days=4)

    def hotel(op, body=None):
        return demo.call("hms/" + op, demo.owner, scope, body)

    start = date.fromisoformat(hotel("context")["info"]["business_date"])

    def day(n):
        return (start + timedelta(days=n)).isoformat()

    hotel("room-types", dict(name="Standard", rate="900", capacity=2))
    kind = hotel("room-types")[0]["id"]
    guest = hotel("guests", dict(phone=test_phone(), name="Renewal test"))["id"]
    stays = {}
    for number in ("201", "202", "203"):
        hotel("rooms", dict(type_id=kind, number=number))
        room = find_row(hotel("rooms"), "number", number)["id"]
        booking = dict(guest_id=guest, room_id=room, arrival=day(0), departure=day(1), flexible=number!="202")
        rid = hotel("reservations", booking)["id"]
        stays[number] = rid
        if number == "203":
            hotel("reservations", dict(booking, arrival=day(2), departure=day(5), flexible=False))
        hotel("check-in", dict(id=rid))

    def sweep():
        workers = [subprocess.Popen([api_path, "--renew-once"], env=api_env) for _ in range(2)]
        assert [p.wait(timeout=30) for p in workers] == [0, 0]

    sweep()
    rows = hotel("reservations")
    for number, expected in (("201", 4), ("202", 1), ("203", 2)):
        rid = stays[number]
        assert find_row(rows, "id", rid)["departure"] == day(expected)
        events = hotel("stay-history?id=" + rid)
        assert len(events) == expected - 1
        assert all(e["automatic"] and e["actor"] == "Automatic renewal" for e in events)
    assert hotel("context")["info"]["business_date"] == day(0)
    assert len(hotel("folio-entries")) == 7
    rid = stays["201"]
    folio = find_row(rows, "id", rid)["folio_id"]
    hotel("payment", dict(id=folio, category="CASH", amount="3600", description="Paid"))
    hotel("check-out", dict(id=rid))
    sweep()
    assert find_row(hotel("reservations"), "id", rid)["checkout_on"] == day(4)
    assert len(hotel("folio-entries")) == 8
    hotel("night-audit", dict(date=day(0)))
    assert len(hotel("folio-entries")) == 8


def browser_roles(demo):
    demo.sql("""
      INSERT INTO billing_access_events(tenant_id,hotel_id,user_id,level,reason)
        SELECT tenant_id,hotel_id,user_id,'manager','Browser setup' FROM billing_members WHERE email='owner@demo.local';
      INSERT INTO invoice_settings(issuer,tax_percent,due_days,enabled) VALUES ('Test issuer',5,0,true);
      INSERT INTO invoice_pilots SELECT tenant_id,id,true FROM hotels WHERE code='JIG';
      WITH p AS (INSERT INTO subscription_plans(country,currency,name,amount,created_by)
        SELECT 'ET','ETB','Browser pilot',1000,id FROM users WHERE platform_admin RETURNING *)
      INSERT INTO hotel_agreements(tenant_id,hotel_id,plan_id,payer,property_name,timezone,starts,ends,acceptance,created_by)
      SELECT t.id,h.id,p.id,t.name,h.name,t.timezone,'2024-01-01','2024-02-01','Trial 123',p.created_by
      FROM tenants t JOIN hotels h ON h.tenant_id=t.id CROSS JOIN p WHERE h.code='JIG';
      INSERT INTO subscription_drafts(tenant_id,hotel_id,agreement_id,service_month,payer,property_name,plan_name,currency,amount,created_by)
      SELECT tenant_id,hotel_id,a.id,starts,payer,property_name,p.name,p.currency,p.amount,a.created_by
      FROM hotel_agreements a JOIN subscription_plans p ON a.plan_id=p.id;
      WITH p AS (INSERT INTO subscription_plans(country,currency,name,amount,commission_rate,created_by)
        SELECT 'ET','ETB','Hybrid pilot',200,5,id FROM users WHERE platform_admin RETURNING *)
      INSERT INTO hotel_agreements(tenant_id,hotel_id,plan_id,payer,property_name,timezone,starts,ends,acceptance,created_by)
      SELECT t.id,h.id,p.id,t.name,h.name,t.timezone,'2024-02-01','2024-03-01','Pilot 456',p.created_by
      FROM tenants t JOIN hotels h ON h.tenant_id=t.id CROSS JOIN p WHERE h.code='ADD';
      INSERT INTO night_audits(tenant_id,hotel_id,business_date,closed_by)
      SELECT h.tenant_id,h.id,d::date,u.id FROM hotels h CROSS JOIN users u
      CROSS JOIN generate_series(date '2024-02-01',date '2024-02-29',interval '1 day') d
      WHERE h.code='ADD' AND u.platform_admin;
    """)
    if not demo.call("hms/context", demo.owner, demo.jigjiga)["permissions"].get("rates.import"):
        owner = next(m for m in demo.settings()["members"] if m["email"] == "owner@demo.local")
        demo.manage_access("user-grant", {
            "user_id": owner["id"], "hotel_id": demo.jigjiga[1], "permission_code": "rates.import",
            "reason": "Disposable browser fixture for CSV imports",
        })
    users = {name: [name + "@demo.local", demo.password]
             for name in ("platform", "owner", "desk")}
    for number, name in enumerate(("manager", "cashier", "housekeeping", "auditor"), 3):
        user, email = demo.member(name, name.title())
        demo.assign(user, f"30000000-0000-4000-8000-{number:012}", demo.jigjiga[1])
        users[name] = [email, demo.fixture_password]
    subprocess.run(["node", "tests/roles.mjs"], cwd=ROOT / "frontend", check=True,
                   input=json.dumps(users), text=True,
                   env=dict(os.environ, HMS_API_TARGET=demo.api_url.removesuffix("/api/")))


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return str(sock.getsockname()[1])


def shared_database(demo, api_path, env, run, sql):
    run(*sql, "-1", "-f", ROOT / "db/local-somalia.sql")
    address = "127.0.0.1:" + free_port()
    other = dict(env, HTTP_ADDR=address, HMS_COUNTRY="ET",
                 HMS_SO_DATABASE_URL=env["DATABASE_URL"].replace("://hms_app:", "://hms_so:"))
    api = subprocess.Popen([api_path], env=other)
    try:
        for _ in range(60):
            if api.poll() is not None:
                raise RuntimeError("Second API stopped")
            try:
                with urlopen("http://" + address + "/api/health", timeout=2):
                    break
            except OSError:
                time.sleep(0.2)
        base = "http://" + address
        et = Demo(base, demo.password)
        so = Demo(base + "/so", demo.password)
        assert et.call("health")["status"] == so.call("health")["status"] == "ok"
        assert et.call("hms/context", et.owner, et.jigjiga)["info"]["country"] == "ET"
        so.call("workspaces", et.owner, expected=401)
        token = so.login("platform.so@demo.local", demo.password)
        et.call("platform/overview", token, expected=401)
        info = so.call("platform/overview", token)
        assert not info["businesses"] and info["defaults"] == {"currency":"USD","timezone":"Africa/Mogadishu"}
        so.call("platform/overview", demo.platform, expected=401)
        demo.call("platform/overview", token, expected=401)
        so.call("platform/business-detail", token, payload={"id":demo.jigjiga[0]}, expected=403)
        form = dict(defaults_revision=info["defaults"].get("revision"),tenant_name="Test business",code="MOG",hotel_name="Test Hotel",tax_rate="0",
                    name="Test owner",email="owner.so@demo.local",password=demo.fixture_password)
        created = so.call("platform/tenants", token, payload=form)
        assert so.call("platform/overview",token)["businesses"][0]["currency"] == "USD"
        so.call("platform/subscription-plan", token, payload={"name":"Mogadishu","amount":"15.00","currency":"USD"})
        plans = so.call("platform/subscriptions", token)["plans"]
        assert len(plans) == 1 and plans[0]["currency"] == "USD"
        assert not demo.call("platform/subscriptions", demo.platform)["plans"]
        so.call("platform/subscriptions",demo.platform,expected=401)
        demo.call("platform/business-detail",demo.platform,payload={"id":created["id"]},expected=403)
        assert all(t["code"]!="MOG" for t in demo.call("platform/overview",demo.platform)["businesses"])
        owner = so.login(form["email"],demo.fixture_password)
        assert so.call("hms/context",owner,(created["id"],created["hotel_id"]))["info"]["timezone"]=="Africa/Mogadishu"
        so.call("hms/context",owner,demo.jigjiga,expected=403)
        so_scope = (created["id"], created["hotel_id"])
        so_day = so.call("hms/context",owner,so_scope)["info"]["business_date"]
        so_listing = f"hms/expenses?from={so_day}&to={so_day}"
        so.call("hms/expense-category", owner, so_scope, {"name":"Mogadishu supplies"})
        assert "Mogadishu supplies" in so.call(so_listing,owner,so_scope)["categories"]
        assert "Mogadishu supplies" not in et.call(so_listing,et.owner,et.jigjiga)["categories"]
        from uuid import uuid4
        for site, user, scope, expected in [(et, et.owner, et.jigjiga, 400), (so, owner, so_scope, 200)]:
            info = site.call("hms/context", user, scope)["info"]
            day = info["business_date"]
            listing = f"hms/expenses?from={day}&to={day}"
            payer = site.call(listing, user, scope)["current_user_id"]
            payment = dict(id=str(uuid4()), business_date=day, paid_date=info["hotel_today"],
                           amount="1.00", payer=payer, reason="Delivery", payee="Supplier",
                           category="Fuel", method="EVC Plus", country="SO")
            site.call("hms/expenses", user, scope, payment, expected=expected)
            entries = site.call(listing, user, scope)["entries"]
            assert any(row["id"] == payment["id"] for row in entries) == (expected == 200)
        if os.getenv("UNIFIED_BROWSER"):
            subprocess.run(["node", "tests/unified.mjs"], cwd=ROOT / "frontend", check=True,
                           input=json.dumps([demo.password, demo.fixture_password]), text=True,
                           env=dict(os.environ, HMS_API_TARGET=base))
        control_test(api_path,env,run,sql,demo,so,token,form)
    finally:
        api.terminate()
        api.wait()


def control_test(api_path,env,run,sql,demo,so,token,form):
    port=free_port()
    exe=api_path.with_name("control"+api_path.suffix)
    run("go","build","-o",exe,"./cmd/control",cwd=ROOT/"backend")
    cfg=dict(env,HMS_CONTROL_KEY=demo.password,HMS_CONTROL_INITIAL=demo.fixture_password,
             HMS_CONTROL_PORT=port,HMS_CONTROL_URL=env["DATABASE_URL"].replace("://hms_app:","://hms_control:"))
    subprocess.run([*sql,"-1","-f",ROOT/"db/25-control.sql"],env=cfg,check=True)
    url="http://127.0.0.1:"+port
    process=subprocess.Popen([exe],env=cfg)
    try:
        for _ in range(60):
            if process.poll() is not None:
                raise RuntimeError("Control API stopped")
            try:
                with urlopen(url,timeout=2):
                    break
            except OSError:
                time.sleep(.2)
        portal=Demo(url,demo.password)
        portal.api_url=url+"/"
        root=portal.login("super@local.test",demo.fixture_password)
        portal.call("overview",token,payload={},expected=401)
        so.call("platform/overview",root,expected=401)
        portal.call("hms/guests",root,payload={},expected=403)
        info=portal.call("overview",root,payload={})
        # Registration must roll back across schemas without naming another site.
        for existing in (" Owner@DEMO.local ", "SUPER@local.test", "owner.so@demo.local"):
            duplicate = dict(form,email=existing,code="DUPLICATE",defaults_revision=1)
            response = so.call("platform/tenants",token,payload=duplicate,expected=409)
            assert "email is already in use" in response["error"], response
            portal.call("admin",root,payload=dict(country="ET",name="Duplicate",email=existing,password=demo.fixture_password),expected=409)
        assert len(so.call("platform/overview",token)["businesses"])==1
        demo.manage_access("member",dict(name="Duplicate", email="OWNER.SO@demo.local",password=demo.fixture_password), expected=409)
        assert len(info["sites"])==2 and "SOS" in info["currencies"]
        site=next(s for s in info["sites"] if s["country"]=="SO")
        status=dict(country="SO",id=site["admins"][0]["id"],active=False,confirm=True)
        portal.call("status",root,payload=status,expected=409)
        portal.call("admin",root,payload=dict(country="SO",name="New admin",email="local@example.org",password=demo.fixture_password))
        new=so.login("local@example.org",demo.fixture_password)
        so.call("platform/overview",new,expected=403)
        so.call("account/password",new,payload=dict(current_password=demo.fixture_password,password=demo.fixture_password),expected=400)
        so.call("account/password",new,payload=dict(current_password=demo.fixture_password,password=secrets.token_hex(16)))
        assert so.call("platform/overview",new)["businesses"]
        portal.call("status",root,payload=status)
        so.call("platform/overview",token,expected=401)
        portal.call("status",root,payload=dict(status,active=True))
        change=dict(country="SO",currency="SOS",previous="USD",revision=1,confirm=True)
        portal.call("currency",root,payload=change)
        portal.call("currency",root,payload=change,expected=409)
        state=so.call("platform/overview",new)
        assert state["defaults"]["currency"]=="SOS" and state["businesses"][0]["currency"]=="USD"
        assert demo.call("platform/overview",demo.platform)["defaults"]["currency"]=="ETB"
        second=dict(form,email="another@example.org",code="SECOND",defaults_revision=1)
        so.call("platform/tenants",new,payload=second,expected=409)
        so.call("platform/tenants",new,payload=dict(second,defaults_revision=2))
        assert so.call("platform/overview",new)["businesses"][0]["currency"]=="SOS"
        portal.call("create",root,payload=dict(country="KE",currency="KES",timezone="Africa/Nairobi"))
        assert len(portal.call("overview",root,payload={})["sites"])==3
        run(*sql,"-1","-v","site_code=KE","-v","app_role=hms_ke","-v","app_schema=site_ke","-f",ROOT/"db/local-platform.sql")
        ke=next(s for s in portal.call("overview",root,payload={})["sites"] if s["country"]=="KE")
        assert ke["web_port"]==5200 and not ke["admins"]
        portal.call("admin",root,payload=dict(country="KE",name="New admin",email="new@example.org",password=demo.fixture_password))
        portal.call("logout",root,payload={})
        portal.call("overview",root,payload={},expected=401)
        print("PASS control")
    finally:
        process.terminate()
        process.wait()


def finance_checks(demo):
    from uuid import uuid4
    scope = demo.jigjiga
    def desk(op, body=None, **kw):
        return demo.call("hms/"+op, demo.desk, scope, body, **kw)
    def grant(code):
        demo.sql(f"INSERT INTO role_permissions VALUES ('10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000002','{code}')")
    ctx = desk("context")
    assert ctx["finance"]["split"] and ctx["permissions"]["folios.view"]
    info = ctx["info"]
    day = info["business_date"]
    query = f"from={day}&to={day}"
    listing = "expenses?" + query
    grant("expenses.view")
    assert desk("dashboard").get("collections") is None
    for kind in ("finance","balances","payments","expenses"):
        desk(f"reports?type={kind}&"+query, expected=403)
    grant("reports.financial.view")
    for kind in ("finance","balances","payments","expenses"):
        path = f"reports?type={kind}&"+query
        desk(path)
        desk(path+"&export=Excel", expected=403)
    grant("reports.financial.export")
    desk(path+"&export=PDF")
    desk("reports?type=finance&"+query+"&export=Excel")
    row = dict(id=str(uuid4()), business_date=day, paid_date=info["hotel_today"],
               amount="22", payer=desk(listing)["current_user_id"], reason="Delivery",
               payee="Vendor", category="Water", method="Cash")
    demo.call("hms/expenses",demo.owner,scope,row)
    desk("expense-update",row, expected=403)
    grant("expenses.edit")
    entry = next(e for e in desk(listing)["entries"] if e["id"]==row["id"])
    desk("expense-update",dict(row,amount="23",revision=entry["revision"]))
    desk("expenses",dict(row,id=str(uuid4())),expected=403)
    desk("expense-void",dict(id=row["id"],reason="Duplicate"),expected=403)
    rename = dict(original="Water",name="Water utility")
    desk("expense-rename",rename,expected=403)
    grant("expenses.rename")
    desk("expense-rename",rename)
    assert "Water utility" in desk(listing)["categories"]


def exercise(work, groups):
    api_path = work / ("api.exe" if os.name == "nt" else "api")
    password = secrets.token_hex(20)
    password_file = work / "bootstrap"
    password_file.write_text(password, encoding="ascii")
    env = dict(os.environ, PGPASSWORD=password, HMS_APP_PASSWORD=password,
               HMS_DEMO_PASSWORD=password, HMS_MAIL_DRIVER="none")

    def run(*args, **kwargs):
        subprocess.run(args, check=True, env=env, **kwargs)

    run("go", "build", "-o", api_path, "./cmd/api", cwd=ROOT / "backend")
    db = work / "db"
    run("initdb", "-D", db, "-U", "hms_owner", "--encoding=UTF8",
        "--auth=scram-sha-256", f"--pwfile={password_file}", stdout=subprocess.DEVNULL)
    db_port = free_port()
    run("pg_ctl", "start", "-D", db, "-l", work / "postgres.log",
        "-o", f"-h 127.0.0.1 -p {db_port}", "-w")
    try:
        sql = ["psql", "-X", "-q", "-w", "-h", "127.0.0.1", "-p", db_port,
               "-U", "hms_owner", "-d", "postgres", "-v", "ON_ERROR_STOP=1"]
        if "release-upgrade" in groups:
            # Exact schema and fixtures from the last pre-billing main commit.
            def previous(name):
                return subprocess.check_output(["git","show","b3cf442:db/"+name],cwd=ROOT).decode("utf8")
            run(*sql, input="CREATE SCHEMA site_et;\n" + r"""
\set app_schema site_et
\set app_role hms_app
""" + previous("01-schema.sql") + """
ALTER TABLE site_et.tenants ADD CONSTRAINT country_et CHECK(country='ET');
ALTER ROLE hms_app IN DATABASE postgres SET search_path TO site_et,public;
""" + previous("02-demo.sql"), text=True)
            # Bring non-billing columns up to the current hotel schema before the API starts.
            for migration in ("32-branch-services.sql","34-room-type-codes.sql","36-login-hotel-access.sql"):
                run(*sql,"-1","-v","site=site_et","-f",ROOT/"db"/migration)
            run(*sql, "-v", "app_schema=site_et", "-v", "app_role=hms_app", "-f", ROOT / "db/39-expenses.sql")
            run(*sql, "-v", "app_schema=site_et", "-v", "app_role=hms_app", "-f", ROOT / "db/40-expense-edits.sql")
        elif "subscriptions" in groups:
            # Rehearse upgrading a populated pre-subscription schema. Only the
            # disposable cluster gets the explicit test operator grant.
            base = (ROOT / "db/01-schema.sql").read_text(encoding="utf8")
            seed = (ROOT / "db/02-demo.sql").read_text(encoding="utf8")
            run(*sql, input=base.replace(r"\ir subscriptions.inc","").replace(r"\ir invoices.inc","").replace(r"\ir commission.inc","").replace(r"\ir reminders.inc","").replace(r"\ir billing-access.inc","") +
                seed.replace("('subscriptions.manage'),","").replace("('invoices.view'),('invoices.issue'),('invoices.collect'),('invoices.approve'),",""), text=True)
            run(*sql, "-1", "-v", "site=public", "-f", ROOT / "db/27-subscriptions.sql")
            run(*sql, "-1", "-v", "site=public", "-f", ROOT / "db/28-invoices.sql")
            run(*sql, "-1", "-v", "site=public", "-f", ROOT / "db/29-commission.sql")
            run(*sql, "-1", "-v", "site=public", "-f", ROOT / "db/30-reminders.sql")
            run(*sql, "-1", "-v", "site=public", "-f", ROOT / "db/31-billing-access.sql")
            run(*sql, input="""DO $$ BEGIN
              IF EXISTS (SELECT FROM platform_capabilities WHERE capability='subscriptions.manage')
                OR EXISTS (SELECT FROM hotel_agreements) OR EXISTS (SELECT FROM subscription_drafts)
                OR has_table_privilege('hms_app','subscription_drafts','UPDATE,DELETE')
                OR has_table_privilege('hms_app','subscription_plans','UPDATE,DELETE')
              THEN RAISE EXCEPTION 'Unexpected subscription grants or records'; END IF;
            END $$;
            INSERT INTO platform_capabilities SELECT id,'subscriptions.manage' FROM users WHERE platform_admin;
            """, text=True)
        else:
            run(*sql, "-f", ROOT / "db/01-schema.sql", "-f", ROOT / "db/02-demo.sql")
            if "finance" in groups:
                for _ in range(2):
                    run(*sql, "-v", "app_schema=public", "-f", ROOT / "db/41-financial-permissions.sql")
            if "expenses" in groups:
                run(*sql, "-v", "app_schema=public", "-v", "app_role=hms_app", "-f", ROOT / "db/39-expenses.sql")
                run(*sql, "-v", "app_schema=public", "-v", "app_role=hms_app", "-f", ROOT / "db/40-expense-edits.sql")

        class LocalDemo(Demo):
            def sql(self, statement):
                if "release-upgrade" in groups:
                    statement = "SET search_path TO site_et,public;\n" + statement
                run(*sql, input=statement, text=True)

        address = "127.0.0.1:" + free_port()
        url = "http://" + address
        api_env = dict(env, HTTP_ADDR=address, HMS_COUNTRY="ET", HMS_CURRENCY="", HMS_TIMEZONE="",
                       DATABASE_URL=f"postgres://hms_app:{password}@127.0.0.1:{db_port}/postgres?sslmode=disable")
        api_env["HMS_SPLIT_FINANCE_TENANTS"] = "10000000-0000-4000-8000-000000000001" if "finance" in groups else ""
        if "countries" in groups or "somalia" in groups:
            mismatch = subprocess.run([api_path], env=dict(api_env, HMS_COUNTRY="SO"),
                                      timeout=10, capture_output=True, text=True)
            assert mismatch.returncode and "does not match HMS_COUNTRY" in mismatch.stderr
        if "somalia" in groups:
            # Only the temporary cluster is changed. No local installation is reused.
            run(*sql, "-c", "UPDATE tenants SET country='SO',currency='USD',timezone='Africa/Mogadishu'")
            api_env.update(HMS_COUNTRY="SO", HMS_CURRENCY="USD")
        with (work / "api.log").open("w") as log:
            api = subprocess.Popen([api_path], env=api_env, stderr=log)
            try:
                for _ in range(60):
                    if api.poll() is not None:
                        raise RuntimeError("Temporary API stopped before startup")
                    try:
                        with urlopen(url + "/api/health", timeout=2):
                            break
                    except OSError:
                        time.sleep(0.2)
                else:
                    raise RuntimeError("Temporary API failed its health check")
                demo = LocalDemo(url, password)
                for group in groups:
                    print("RUN", group, flush=True)
                    if group == "release-upgrade":
                        from regression import check_monitoring_owner
                        check_monitoring_owner(demo)
                        GROUPS["expenses"](demo)
                        assert not demo.call("platform/overview",demo.platform)["subscriptions"]
                        assert not demo.call("hms/context",demo.owner,demo.jigjiga)["owner_invoices"]
                        demo.call("platform/subscriptions",demo.platform,expected=403)
                        demo.call("hms/owner-invoices",demo.owner,demo.jigjiga,expected=403)
                        demo.call("hms/dashboard",demo.owner,demo.jigjiga)
                        run(*sql,"-1","-v","site=site_et","-f",ROOT/"db/railway-billing-upgrade.sql")
                        assert not demo.call("platform/overview",demo.platform)["subscriptions"]
                        demo.sql("INSERT INTO site_et.platform_capabilities SELECT id,'subscriptions.manage' FROM site_et.users WHERE platform_admin")
                        assert demo.call("platform/overview",demo.platform)["subscriptions"]
                        assert not demo.call("platform/subscriptions",demo.platform)["plans"]
                        demo.call("hms/dashboard",demo.owner,demo.jigjiga)
                    elif group == "shared-db":
                        shared_database(demo,api_path,api_env,run,sql)
                    elif group == "somalia":
                        GROUPS["countries"](demo,"SO")
                    elif group == "finance":
                        finance_checks(demo)
                    elif group == "automatic":
                        automatic_stays(demo, api_path, api_env)
                    elif group == "expenses" and os.getenv("EXPENSE_BROWSER"):
                        GROUPS[group](demo)
                        subprocess.run(["node", "tests/expenses.mjs"], cwd=ROOT / "frontend", check=True,
                                       input=password, text=True, env=dict(os.environ, HMS_API_TARGET=url))
                    elif group == "browser":
                        browser_roles(demo)
                    elif group == "subscriptions":
                        check_subscriptions(demo)
                    else:
                        GROUPS[group](demo)
                    print("PASS", group, flush=True)
            finally:
                api.terminate()
                api.wait()
    finally:
        run("pg_ctl", "stop", "-D", db, "-m", "fast", "-w")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("group", choices=(*GROUPS, "finance", "automatic", "browser", "somalia", "shared-db", "subscriptions", "release-upgrade", "all"), default="all", nargs="?")
    group = parser.parse_args().group
    local = ROOT / ".local"
    local.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=local) as folder:
        exercise(Path(folder), [*GROUPS, "automatic"] if group == "all" else [group])
