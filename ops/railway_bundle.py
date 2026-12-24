"""Build a minimal Go/Railpack source directory without local hotel records or secrets."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def bundle():
    frontend = ROOT / "frontend"
    backend = ROOT / "backend"
    env = dict(os.environ, VITE_ENABLE_DEMO_LOGIN="false")
    subprocess.run(["npm.cmd" if os.name == "nt" else "npm", "run", "build"],
                   cwd=frontend, env=env, check=True)
    (ROOT / ".local").mkdir(exist_ok=True)
    target = Path(tempfile.mkdtemp(prefix="railway-", dir=ROOT / ".local"))
    for name in ("go.mod", "go.sum", "cmd/api/main.go"):
        shutil.copyfile(backend / name, target / Path(name).name)
    for src in (backend / "internal").rglob("*.go"):
        if src.name.endswith("_test.go"):
            continue
        dest = target / src.relative_to(backend)
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dest)
    for src in (frontend / "dist").rglob("*"):
        if src.is_dir():
            continue
        rel = src.relative_to(frontend / "dist")
        if rel.as_posix() == "branding/README.md":
            continue
        if (src.is_symlink() or rel.parts[0] not in {"assets", "branding", "index.html"}
                or src.suffix.lower() not in {".js", ".css", ".html", ".ico", ".jpg", ".png", ".svg", ".webp", ".woff2"}):
            raise RuntimeError(f"Unexpected build output {rel}")
        dest = target / "web" / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dest)
    (target / "embed.go").write_text('''package main

import (
    "embed"
    "io/fs"
)

//go:embed web
var files embed.FS

func init() {
    web, _ = fs.Sub(files, "web")
}
''', encoding="utf8")
    config = {"build": {"builder": "RAILPACK", "buildCommand": "go build -trimpath -o hotelhub ."},
              "deploy": {"startCommand": "./hotelhub", "healthcheckPath": "/api/health",
                         "healthcheckTimeout": 90, "restartPolicyType": "ON_FAILURE",
                         "restartPolicyMaxRetries": 3}}
    (target / "railway.json").write_text(json.dumps(config, indent=2), encoding="utf8")
    subprocess.run(["go", "build", "-o", os.devnull, "."], cwd=target, check=True,
                   env=dict(os.environ, CGO_ENABLED="0", GOOS="linux", GOARCH="amd64"))
    print(target)


if __name__ == "__main__":
    bundle()
