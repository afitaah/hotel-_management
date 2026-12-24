"""HotelHub production jobs. PostgreSQL clients use standard PG* environment variables."""
import argparse
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import tempfile
import time
from urllib.parse import urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, Request

DB = Path(__file__).resolve().parents[1] / "db"
SQL = ["psql", "-X", "-w", "-q", "-v", "ON_ERROR_STOP=1"]


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def run(*args, env=None, **kwargs):
    subprocess.run(args, check=True, env=env, timeout=3600, **kwargs)


def check_database(env):
    run(*SQL, "-f", DB / "production-check.sql", env=env)


def encrypt_args():
    key = Path(os.environ["HMS_BACKUP_KEY_FILE"])
    require(key.is_file() and len(key.read_bytes().splitlines()[0]) >= 32, "Invalid backup key file")
    return ["gpg", "--batch", "--no-symkey-cache", "--pinentry-mode", "loopback",
            "--passphrase-file", key]


def storage():
    folder = Path(os.environ["HMS_BACKUP_DIR"])
    require(folder.is_absolute() and (folder / ".hotelhub-vault").is_file(), "Backup vault unavailable")
    return folder


def latest():
    file = max(storage().glob("hotelhub-*.dump.gpg"), key=lambda p: p.stat().st_mtime, default=None)
    require(file and 0 <= time.time() - file.stat().st_mtime < 2 * 3600, "Missing or stale backup")
    return file


def backup(env):
    check_database(env)
    name = time.strftime("hotelhub-%Y%m%dT%H%M%SZ-", time.gmtime()) + secrets.token_hex(6)
    final = storage() / (name + ".dump.gpg")
    pending = final.with_suffix(".partial")
    try:
        with tempfile.TemporaryDirectory() as tmp:
            archive = Path(tmp) / "db.dump"
            run("pg_dump", "-w", "-Fc", "--file", archive, "--dbname", env["PGDATABASE"], env=env)
            run("pg_restore", "--list", archive, stdout=subprocess.DEVNULL)
            run(*encrypt_args(), "--output", pending, "--symmetric", "--cipher-algo", "AES256",
                "--compress-algo", "none", archive)
            with pending.open("rb+") as f:
                os.fsync(f.fileno())
            pending.rename(final)
    finally:
        pending.unlink(missing_ok=True)
    return final


def restore(file, env):
    # Restoring into an existing installation is forbidden, including after a partial restore.
    with tempfile.TemporaryDirectory() as tmp:
        archive = Path(tmp) / "db.dump"
        run(*encrypt_args(), "--output", archive, "--decrypt", file)
        run("pg_restore", "--list", archive, stdout=subprocess.DEVNULL)
        run(*SQL, "-1", "-f", DB / "recovery-roles.sql", env=env)
        run("pg_restore", "-w", "--exit-on-error", "--single-transaction", "--no-owner",
            "--dbname", env["PGDATABASE"], archive, env=env)
        run(*SQL, "-1", "-f", DB / "production-access.sql", "-f", DB / "production-check.sql",
            "-f", DB / "recovery-sessions.sql", env=env)


def drill():
    file = latest()
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        password = secrets.token_hex(32)
        key = work / "bootstrap"
        key.write_text(password, encoding="ascii")
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = str(sock.getsockname()[1])
        # Never inherit a production PGHOSTADDR, service name or connection string.
        env = {k:v for k,v in os.environ.items() if not k.startswith(("PG", "HMS_", "DATABASE_"))}
        env.update(PGUSER="drill_owner", PGPASSWORD=password, PGDATABASE="drill",
                   PGHOST="127.0.0.1", PGPORT=port, PGSSLMODE="disable")
        db = work / "pg"
        run("initdb", "-D", db, "-E", "UTF8", "-U", env["PGUSER"], "-A", "scram-sha-256",
            "--pwfile", key, env=env, stdout=subprocess.DEVNULL)
        run("pg_ctl", "-D", db, "-l", work / "postgres.log", "-o",
            "-h 127.0.0.1 -p " + port, "-w", "start", env=env)
        try:
            run("createdb", "-w", "drill", env=env)
            restore(file, env)
        finally:
            run("pg_ctl", "-D", db, "-m", "fast", "-w", "stop", env=env)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def request(url, heartbeat=False):
    require(urlsplit(url).scheme == "https", "HTTPS required")
    req = Request(url, data=b"" if heartbeat else None)
    with build_opener(NoRedirect()).open(req, timeout=8) as res:
        require(200 <= res.status < 300, "Unexpected HTTP status")
        if not heartbeat:
            require(json.loads(res.read(4096)).get("status") == "ok", "Unhealthy API")


def monitor():
    urls = [os.environ["HMS_ET_URL"], os.environ["HMS_SO_URL"]]
    require(len(set(urlsplit(u).hostname for u in urls)) == 2, "Separate country hosts required")
    failed = []
    for site, url in zip(("ET", "SO"), urls):
        try:
            request(url.rstrip("/") + "/api/health")
        except Exception:
            failed.append(site)
    if failed:
        print("Health check failed for " + ", ".join(failed), file=sys.stderr)
        raise RuntimeError("Failed health check")


def database():
    env = os.environ.copy()
    require(all(env.get(k) for k in ("PGHOST","PGDATABASE","PGUSER")), "Explicit database required")
    require(env.get("PGSSLMODE") == "verify-full", "Verified database TLS required")
    require(env["PGDATABASE"].replace("-", "_").isidentifier(), "Use a plain database name")
    return env


def job(name):
    ping = os.environ["HMS_" + name.upper() + "_PING"].rstrip("/")
    require(bool(urlsplit(ping).hostname) and urlsplit(ping).scheme == "https", "Invalid alert endpoint")
    try:
        if name == "backup":
            backup(database())
        elif name == "drill":
            drill()
        else:
            monitor()
    except Exception:
        request(ping + "/fail", True)
        raise
    request(ping, True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=("backup","drill","monitor","restore","init"))
    parser.add_argument("--archive", type=Path)
    parser.add_argument("--confirm-new-database")
    args = parser.parse_args()
    os.umask(0o077)
    try:
        if args.command in ("restore","init"):
            target = database()
            require(args.confirm_new_database == target["PGDATABASE"], "Confirm the exact fresh database name")
            if args.command == "init":
                run(*SQL, "-f", DB / "production.sql", env=target)
            else:
                require(args.archive and args.archive.is_file(), "Supply an encrypted archive")
                restore(args.archive, target)
        else:
            job(args.command)
        print("HotelHub", args.command, "OK")
    except Exception as error:
        # URLs may contain heartbeat tokens. Never print raw exception text.
        print("HotelHub", args.command, "FAILED", type(error).__name__, file=sys.stderr)
        sys.exit(1)
