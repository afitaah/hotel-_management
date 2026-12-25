"""Package the production SQL for Railway's Postgres browser terminal."""
import base64
import gzip
import hashlib
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]


def expand(name):
    sql = (ROOT / "db" / name).read_text(encoding="utf8")
    return re.sub(r"^\\ir ([\w.-]+)$", lambda m: expand(m[1]), sql, flags=re.M)


def setup_sql():
    schema = expand("production.sql").rstrip()
    admin = expand("first-platform-admin.sql")
    if not schema.endswith("COMMIT;") or admin.count("BEGIN;") != 1:
        raise ValueError("Check transaction boundaries before packaging")
    return schema.removesuffix("COMMIT;") + "\n" + admin.replace("BEGIN;", "", 1)


def console():
    data = setup_sql().encode()
    digest = hashlib.sha256(data).hexdigest()
    payload = base64.encodebytes(gzip.compress(data, mtime=0)).decode().strip()
    return r"""bash <<'HOTELHUB_SETUP'
set -euo pipefail
umask 077
tmp=$(mktemp)
trap 'rm -f -- "$tmp"' EXIT
base64 -d <<'HOTELHUB_SCHEMA' | gzip -dc > "$tmp"
PAYLOAD
HOTELHUB_SCHEMA
printf '%s  %s\n' 'DIGEST' "$tmp" | sha256sum -c - >/dev/null
db() { psql -X -w -qAt -P pager=off -v ON_ERROR_STOP=1 -U postgres -d railway "$@"; }
if [[ $(db -c "SELECT EXISTS(SELECT FROM pg_namespace WHERE nspname NOT IN ('public','information_schema') AND nspname !~ '^pg_') OR EXISTS(SELECT FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p','v','m','S','f')) OR EXISTS(SELECT FROM pg_roles WHERE rolname IN ('hms_app','hms_so','hms_control'))") != f ]]; then
  echo "STOPPED. Database unavailable, nonempty or roles already exist. No changes made."
  exit 1
fi
echo "Empty railway database. Create Ethiopia and Somalia schemas and the first Ethiopia administrator."
read -r -p "Type SETUP to continue: " ok </dev/tty
[[ $ok == SETUP ]] || exit 1
email() {
  local value
  while true; do
    read -rs -p "$2 email (hidden): " value </dev/tty
    echo
    value=$(printf '%s' "$value" | tr '[:upper:]' '[:lower:]')
    if [[ $value =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ && ! $value =~ \.(local|test|invalid|example)$ ]]; then
      export "$1=$value"
      echo "$2 email format accepted."
      return
    fi
    echo "Invalid $2 email. Enter a complete email address you control, including @ and a domain such as gmail.com."
  done
}
email HMS_CONTROL_EMAIL "Private Super Admin"
email HMS_ADMIN_EMAIL "Ethiopia platform administrator"
export HMS_COUNTRY=ET
echo "Save five different random passwords of 32-64 letters and digits in your password manager. Input is hidden."
declare -a used=()
secret() {
  local value previous
  while true; do
    read -rs -p "$2: " value </dev/tty
    echo
    [[ $value =~ ^[a-zA-Z0-9]{32,64}$ ]] || { echo "Use 32-64 letters and digits. Retry this password."; continue; }
    for previous in "${used[@]}"; do
      [[ $value != "$previous" ]] || { echo "Password already used. Retry this password."; continue 2; }
    done
    break
  done
  used+=("$value")
  export "$1=$value"
}
secret HMS_ET_DB_PASSWORD "1. Ethiopia database (hms_app)"
secret HMS_SO_DB_PASSWORD "2. Somalia database (hms_so)"
secret HMS_CONTROL_KEY "3. Control database (hms_control)"
secret HMS_CONTROL_INITIAL "4. Private Super Admin login"
secret HMS_ADMIN_INITIAL "5. Ethiopia administrator temporary login"
db -f "$tmp" >/dev/null
echo "HotelHub setup complete. Ethiopia administrator created. No demo data."
HOTELHUB_SETUP
""".replace("PAYLOAD", payload).replace("DIGEST", digest)


if __name__ == "__main__":
    target = ROOT / ".local" / "Railway-Setup.txt"
    target.parent.mkdir(exist_ok=True)
    target.write_text(console(), encoding="ascii", newline="\n")
    print(target)
