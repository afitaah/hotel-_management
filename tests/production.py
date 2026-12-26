"""Exercise the real bootstrap and recovery path on disposable PostgreSQL clusters."""
import os
from pathlib import Path
import secrets
import subprocess
import tempfile
import shutil
import sys
import time
from urllib.parse import urlencode
from urllib.request import urlopen
from unittest.mock import patch
from native import free_port, ROOT
sys.path.insert(0, str(ROOT / "ops"))
import hotelops


def check_apis(work, env):
    api = work / ("api.exe" if os.name == "nt" else "api")
    source = work / "source"
    shutil.copytree(ROOT / "backend", source, ignore=shutil.ignore_patterns("*.exe", ".env*", "web"))
    web = source / "cmd/api/web"
    web.mkdir()
    (web / "index.html").write_text("HotelHub test", encoding="utf8")
    subprocess.run(["go","build","-tags","hotelweb","-o",api,"./cmd/api"], check=True, cwd=source)
    for country, role in [("ET","hms_app"),("SO","hms_so")]:
        address = "127.0.0.1:" + free_port()
        password = env["HMS_" + country + "_DB_PASSWORD"]
        dsn = f"postgres://{role}:{password}@127.0.0.1:{env['PGPORT']}/hotel_prod?" + urlencode(
            {"sslmode":"verify-full"})
        settings = dict(env, HMS_ENV="production", HMS_COUNTRY=country, HTTP_ADDR="", PORT=address.split(":")[1],
                        HMS_DB_CA=Path(env["PGSSLROOTCERT"]).read_text(encoding="ascii"),
                        DATABASE_URL=dsn, HMS_TIMEZONE="", HMS_CURRENCY="")
        settings.pop("PGSSLROOTCERT")
        proc = subprocess.Popen([api], env=settings)
        try:
            for _ in range(60):
                if proc.poll() is not None:
                    raise RuntimeError("Production API exited")
                try:
                    for path in ("/api/live","/api/health","/night-audit"):
                        with urlopen("http://" + address + path, timeout=3) as response:
                            assert response.status == 200
                            if path == "/night-audit":
                                assert response.read() == b"HotelHub test"
                    break
                except OSError:
                    time.sleep(.2)
            else:
                raise RuntimeError("Production readiness failed")
            print("PASS verified TLS and readiness", country, flush=True)
        finally:
            proc.terminate()
            proc.wait()


def main(work):
    pw = secrets.token_hex(24)
    env = dict(os.environ, PGHOST="127.0.0.1", PGPORT=free_port(), PGUSER="owner",
               PGPASSWORD=pw, PGDATABASE="hotel_prod", PGSSLMODE="disable",
               HMS_CONTROL_EMAIL="operator@example.org")
    for name in ("HMS_ET_DB_PASSWORD", "HMS_SO_DB_PASSWORD", "HMS_CONTROL_KEY", "HMS_CONTROL_INITIAL"):
        env[name] = secrets.token_hex(24)

    def run(*args, **opts):
        return subprocess.run(args, env=env, check=True, **opts)

    key = work / "key"
    key.write_text(pw, encoding="ascii")
    db = work / "cluster"
    run("initdb", "-D", db, "-U", "owner", "-E", "UTF8", "-A", "scram-sha-256", "--pwfile", key,
        stdout=subprocess.DEVNULL)
    run("openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
        "-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1",
        "-keyout", db / "server.key", "-out", db / "server.crt",
        stderr=subprocess.DEVNULL)
    (db / "server.key").chmod(0o600)
    env.update(PGSSLMODE="verify-full", PGSSLROOTCERT=str(db / "server.crt"))
    run("pg_ctl", "-D", db, "-l", work / "db.log", "-o", "-c ssl=on -h 127.0.0.1 -p " + env["PGPORT"], "-w", "start")
    try:
        run("createdb", "hotel_prod")
        sql = ["psql", "-X", "-qAtw", "-v", "ON_ERROR_STOP=1"]
        run(*sql, "-f", ROOT / "db/production.sql")
        for script in ("production.sql", "02-demo.sql"):
            assert subprocess.run([*sql, "-f", ROOT / "db" / script], env=env, capture_output=True).returncode
        for role, site, password in [("hms_app","site_et","HMS_ET_DB_PASSWORD"), ("hms_so","site_so","HMS_SO_DB_PASSWORD")]:
            result = subprocess.check_output([*sql, "-c", "SELECT current_schema(),count(*) FROM users"],
                env=dict(env, PGUSER=role, PGPASSWORD=env[password]), text=True)
            assert result.strip() == site + "|0"
        print("PASS production bootstrap, demo rejection and separate logins", flush=True)
        # Concurrent requests must contend on one database key even though the
        # two services have separate search paths and no cross-schema grants.
        attempts = []
        for role, password in [("hms_app","HMS_ET_DB_PASSWORD"), ("hms_so","HMS_SO_DB_PASSWORD")]:
            attempts.append(subprocess.Popen([*sql, "-c",
                "INSERT INTO users(email,name,password_hash) VALUES ('race@example.org','Race','disabled')"],
                env=dict(env, PGUSER=role, PGPASSWORD=env[password]), stderr=subprocess.PIPE))
        for attempt in attempts:
            attempt.communicate(timeout=15)
        assert sorted(p.returncode == 0 for p in attempts) == [False,True]
        run(*sql,"-c","DELETE FROM site_et.users WHERE email='race@example.org'; DELETE FROM site_so.users WHERE email='race@example.org'")
        assert subprocess.check_output([*sql,"-c","SELECT count(*) FROM control.login_emails WHERE email='race@example.org'"],env=env,text=True).strip()=="0"
        print("PASS concurrent country email reservation and release", flush=True)
        for country in ("ET", "SO"):
            setup = dict(env, HMS_COUNTRY=country, HMS_ADMIN_EMAIL=country.lower()+"@example.org",
                         HMS_ADMIN_INITIAL=secrets.token_hex(20))
            cmd = [*sql, "-f", ROOT / "db/first-platform-admin.sql"]
            subprocess.run(cmd, env=setup, check=True)
            assert subprocess.run(cmd, env=setup, capture_output=True).returncode
        check_apis(work, env)
        vault = work / "vault"
        vault.mkdir()
        (vault / ".hotelhub-vault").touch()
        backup_key = work / "backup-key"
        backup_key.write_text(secrets.token_hex(32), encoding="ascii")
        gpg = work / "gnupg"
        gpg.mkdir(mode=0o700)
        home = subprocess.check_output(["cygpath","-u",gpg], text=True).strip() if os.name == "nt" else str(gpg)
        with patch.dict(os.environ, HMS_BACKUP_DIR=str(vault), HMS_BACKUP_KEY_FILE=str(backup_key),
                        GNUPGHOME=home):
            archive = hotelops.backup(env)
            assert hotelops.latest() == archive
            hotelops.drill()
            print("PASS encrypted archive and isolated recovery", flush=True)
            os.utime(archive, (1,1))
            try:
                hotelops.latest()
            except RuntimeError:
                print("PASS stale archive rejection", flush=True)
            else:
                raise AssertionError("stale archive accepted")
    finally:
        run("pg_ctl", "-D", db, "-m", "fast", "-w", "stop")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        main(Path(folder))
