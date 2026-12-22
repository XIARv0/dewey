#!/usr/bin/env python3
"""Dewey Mode B. Python 3 standard library only."""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import sqlite3
import subprocess
import sys
sys.dont_write_bytecode = True
import threading
import time
import urllib.error
import urllib.request
import webbrowser
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlparse

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / ".cache"
HOST = "127.0.0.1"
DEFAULT_PORT = 8765
SESSION = secrets.token_hex(16)
REVISION = 0
CHANGED: list[str] = []
LOCK = threading.Lock()

ALLOW_HOSTS = {
    "api.openai.com",
    "api.anthropic.com",
    "api.x.ai",
    "generativelanguage.googleapis.com",
    "generatively.googleapis.com",
    "www.googleapis.com",
    "oauth2.googleapis.com",
    "accounts.google.com",
    "graph.microsoft.com",
    "login.microsoftonline.com",
    "api.dropboxapi.com",
    "content.dropboxapi.com",
    "openrouter.ai",
    "integrate.api.nvidia.com",
    "api.elevenlabs.io",
    "api.fish.audio",
    "api.typesafe.ai",
    "127.0.0.1",
    "localhost",
}
SECRET_RE = re.compile(r"\{\{secret:([A-Z][A-Z0-9_]{1,63})\}\}")
PKCE_PENDING: dict[str, dict] = {}
OAUTH_PRESETS = {
    "gdrive": {
        "auth": "https://accounts.google.com/o/oauth2/v2/auth",
        "token": "https://oauth2.googleapis.com/token",
        "id": "GDRIVE_CLIENT_ID",
        "secret": "GDRIVE_CLIENT_SECRET",
        "refresh": "GDRIVE_REFRESH_TOKEN",
        "scope": "https://www.googleapis.com/auth/drive.file",
    },
    "onedrive": {
        "auth": "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
        "token": "https://login.microsoftonline.com/common/oauth2/v2.0/token",
        "id": "ONEDRIVE_CLIENT_ID",
        "secret": "ONEDRIVE_CLIENT_SECRET",
        "refresh": "ONEDRIVE_REFRESH_TOKEN",
        "scope": "Files.ReadWrite offline_access",
    },
    "dropbox": {
        "auth": "https://www.dropbox.com/oauth2/authorize",
        "token": "https://api.dropboxapi.com/oauth2/token",
        "id": "DROPBOX_CLIENT_ID",
        "secret": "DROPBOX_CLIENT_SECRET",
        "refresh": "DROPBOX_REFRESH_TOKEN",
        "scope": "files.content.write files.content.read",
    },
}


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def safe_path(rel: str) -> Path:
    raw = (rel or "").replace("\\", "/")
    if not raw or raw.startswith("/") or raw.startswith("\\") or ":" in raw.split("/")[0]:
        raise ValueError("path escape")
    parts = [p for p in raw.split("/") if p not in ("", ".")]
    if any(p == ".." for p in parts):
        raise ValueError("path escape")
    full = (ROOT / "/".join(parts)).resolve()
    if ROOT.resolve() not in full.parents and full != ROOT.resolve():
        raise ValueError("path escape")
    if full.exists() and full.is_symlink():
        raise ValueError("symlink refused")
    return full


def parse_env(text: str) -> dict[str, str]:
    values: dict[str, str] = {}
    for line in text.splitlines():
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        if s.startswith("export "):
            s = s[7:].strip()
        if "=" not in s:
            continue
        k, v = s.split("=", 1)
        k = k.strip()
        if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
            v = v[1:-1]
        else:
            if " #" in v:
                v = v[: v.index(" #")]
            v = v.rstrip()
        values[k] = v
    return values


def load_secrets() -> dict[str, str]:
    path = ROOT / "_secrets" / ".env"
    if not path.exists():
        return {}
    return parse_env(path.read_text(encoding="utf-8"))


def substitute_secrets(text: str, values: dict[str, str]) -> tuple[str, list[str]]:
    missing: list[str] = []

    def repl(match: re.Match) -> str:
        name = match.group(1)
        if name not in values or values[name] == "":
            missing.append(name)
            return match.group(0)
        return values[name]

    return SECRET_RE.sub(repl, text), missing


def scrub_secrets(text: str, values: dict[str, str]) -> str:
    out = text
    for name, value in values.items():
        if value:
            out = out.replace(value, "[[secret:" + name + "]]")
    return out


def allowed_hosts() -> set[str]:
    hosts = set(ALLOW_HOSTS)
    settings = ROOT / "_meta" / "settings.json"
    if not settings.exists():
        return hosts
    try:
        data = json.loads(settings.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return hosts
    blobs = []
    for target in ((data.get("storage") or {}).get("targets") or []):
        blobs.append(target.get("base") or target.get("endpoint") or "")
    voice = data.get("voice") or {}
    for lane in (voice.get("tts") or {}, voice.get("stt") or {}):
        blobs.append(lane.get("base_url") or lane.get("url") or "")
        for nested in lane.values():
            if isinstance(nested, dict):
                blobs.append(nested.get("base_url") or nested.get("url") or "")
    for item in blobs:
        host = urlparse(str(item)).hostname
        if host:
            hosts.add(host)
    return hosts


def upsert_env(name: str, value: str) -> None:
    path = ROOT / "_secrets" / ".env"
    text = path.read_text(encoding="utf-8") if path.exists() else ""
    lines = []
    found = False
    for line in text.splitlines():
        if line.startswith(name + "="):
            lines.append(name + "=" + value)
            found = True
        else:
            lines.append(line)
    if not found:
        if lines and lines[-1] != "":
            lines.append(name + "=" + value)
        else:
            lines.append(name + "=" + value)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines).rstrip() + "\n", encoding="utf-8")


class SameHostRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        old = urlparse(req.full_url).hostname
        new = urlparse(newurl).hostname
        if old != new:
            raise urllib.error.HTTPError(req.full_url, 403, "redirect to another host refused", headers, fp)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def forward_request(url: str, method: str, body: bytes, headers: dict, private: bool) -> tuple[int, bytes, str]:
    host = urlparse(url).hostname or ""
    if host not in allowed_hosts():
        return 403, b"", "host not on allow-list"
    if private and host not in ("127.0.0.1", "localhost"):
        return 403, b"", "private request refused for non-loopback host"
    if urlparse(url).scheme == "http" and host not in ("127.0.0.1", "localhost"):
        return 403, b"", "http only allowed for loopback"
    if len(body) > 8_000_000:
        return 413, b"", "body too large"
    values = load_secrets()
    text = body.decode("utf-8", errors="replace")
    text, missing = substitute_secrets(text, values)
    if missing:
        return 409, b"", "not configured"
    clean_headers = {}
    for key, value in headers.items():
        replaced, miss = substitute_secrets(str(value), values)
        if miss:
            return 409, b"", "not configured"
        if key.lower() in ("authorization", "x-api-key", "xi-api-key") or "secret" in key.lower():
            clean_headers[key] = replaced
        else:
            clean_headers[key] = replaced
    req = urllib.request.Request(url, data=text.encode("utf-8") if method != "GET" else None, method=method or "POST")
    for key, value in clean_headers.items():
        req.add_header(key, value)
    opener = urllib.request.build_opener(SameHostRedirect)
    try:
        with opener.open(req, timeout=20) as resp:
            raw = resp.read(8_000_001)
            if len(raw) > 8_000_000:
                return 413, b"", "response too large"
            scrubbed = scrub_secrets(raw.decode("utf-8", errors="replace"), values).encode("utf-8")
            return resp.status, scrubbed, resp.headers.get("Content-Type") or "application/octet-stream"
    except urllib.error.HTTPError as e:
        detail = scrub_secrets(e.read().decode("utf-8", errors="replace"), values)
        return e.code, detail.encode("utf-8"), "text/plain"
    except urllib.error.URLError as e:
        return 502, scrub_secrets(str(e.reason), values).encode("utf-8"), "text/plain"


def oauth_start(provider: str, redirect: str) -> dict:
    preset = OAUTH_PRESETS.get(provider)
    if not preset:
        return {"ok": False, "reason": "unknown provider"}
    values = load_secrets()
    client = values.get(preset["id"])
    if not client:
        return {"ok": False, "reason": "OAuth client is not configured", "provider": provider}
    verifier = secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode("utf-8")).digest()).decode("ascii").rstrip("=")
    state = secrets.token_hex(8)
    PKCE_PENDING[state] = {"verifier": verifier, "provider": provider}
    query = urlencode({
        "client_id": client,
        "response_type": "code",
        "redirect_uri": redirect,
        "scope": preset["scope"],
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
        "access_type": "offline",
        "prompt": "consent",
    })
    return {"ok": True, "provider": provider, "url": preset["auth"] + "?" + query}


def oauth_finish(provider: str, code: str, state: str, redirect: str) -> dict:
    pending = PKCE_PENDING.pop(state, None)
    preset = OAUTH_PRESETS.get(provider or (pending or {}).get("provider") or "")
    if not preset or not pending:
        return {"ok": False, "reason": "OAuth client is not configured"}
    values = load_secrets()
    client = values.get(preset["id"])
    if not client or not code:
        return {"ok": False, "reason": "OAuth client is not configured"}
    form = {
        "client_id": client,
        "code": code,
        "code_verifier": pending["verifier"],
        "grant_type": "authorization_code",
        "redirect_uri": redirect,
    }
    if values.get(preset["secret"]):
        form["client_secret"] = values[preset["secret"]]
    req = urllib.request.Request(preset["token"], data=urlencode(form).encode("utf-8"), method="POST")
    req.add_header("Content-Type", "application/x-www-form-urlencoded")
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, json.JSONDecodeError, TimeoutError):
        return {"ok": False, "reason": "OAuth token exchange failed"}
    token = payload.get("refresh_token") or payload.get("access_token")
    if not token:
        return {"ok": False, "reason": "OAuth client is not configured"}
    upsert_env(preset["refresh"], token)
    return {"ok": True, "stored": preset["refresh"]}


def rclone_op(payload: dict) -> dict:
    if not rclone_available():
        return {"ok": False, "available": False, "bundled": False, "reason": "rclone is not installed"}
    remote = str(payload.get("remote") or "")
    if not remote:
        return {"ok": False, "available": True, "bundled": False, "reason": "rclone remote is not configured"}
    op = str(payload.get("op") or "test")
    rel = str(payload.get("path") or "").replace("\\", "/").lstrip("/")
    if ".." in rel.split("/"):
        return {"ok": False, "reason": "path escape"}
    root = remote if remote.endswith(":") else remote + ":"
    dest = root + rel

    def run(args: list[str]) -> subprocess.CompletedProcess:
        return subprocess.run(["rclone", *args], capture_output=True, timeout=60)

    if op == "list":
        done = run(["lsjson", root + rel])
        if done.returncode != 0:
            return {"ok": False, "reason": "rclone remote is not configured"}
        return {"ok": True, "files": json.loads(done.stdout.decode("utf-8") or "[]")}
    if op == "put":
        folder = CACHE / "rclone"
        folder.mkdir(parents=True, exist_ok=True)
        tmp = folder / "put.bin"
        content = payload.get("content") or ""
        tmp.write_bytes(content.encode("utf-8") if isinstance(content, str) else bytes(content))
        done = run(["copyto", str(tmp), dest])
        return {"ok": done.returncode == 0, "reason": "" if done.returncode == 0 else "rclone remote is not configured"}
    if op == "get":
        done = run(["cat", dest])
        if done.returncode != 0:
            return {"ok": False, "reason": "rclone remote is not configured"}
        return {"ok": True, "sha256": sha256_bytes(done.stdout), "size": len(done.stdout)}
    if op == "move":
        src = root + str(payload.get("from") or "").lstrip("/")
        dst = root + str(payload.get("to") or "").lstrip("/")
        done = run(["moveto", src, dst])
        return {"ok": done.returncode == 0, "reason": "" if done.returncode == 0 else "rclone remote is not configured"}
    if op == "stat":
        done = run(["lsjson", dest])
        return {"ok": done.returncode == 0, "exists": done.returncode == 0 and bool(done.stdout.strip())}
    if op == "test":
        folder = CACHE / "rclone"
        folder.mkdir(parents=True, exist_ok=True)
        probe = folder / "_dewey-probe.txt"
        probe.write_text("probe-" + secrets.token_hex(4), encoding="utf-8")
        remote_probe = root + "_dewey-probe.txt"
        put = run(["copyto", str(probe), remote_probe])
        if put.returncode != 0:
            return {"ok": False, "step": "put", "reason": "rclone remote is not configured"}
        got = run(["cat", remote_probe])
        if got.returncode != 0 or got.stdout != probe.read_bytes():
            return {"ok": False, "step": "get", "reason": "hash mismatch"}
        run(["deletefile", remote_probe])
        return {"ok": True, "step": "passed", "available": True, "bundled": False}
    return {"ok": False, "reason": "unknown storage op"}


def secret_names() -> list[dict]:
    env = load_secrets()
    return [{"name": k} for k in sorted(env)]


def storage_roots() -> dict:
    path = CACHE / "storage-roots.json"
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


def save_storage_root(target_id: str, folder: str) -> None:
    CACHE.mkdir(exist_ok=True)
    roots = storage_roots()
    roots[target_id] = folder
    (CACHE / "storage-roots.json").write_text(json.dumps(roots, indent=2), encoding="utf-8")


def local_target_path(target_id: str, rel: str) -> Path:
    roots = storage_roots()
    if target_id not in roots:
        raise ValueError("folder not linked on this device")
    root = Path(roots[target_id]).resolve()
    raw = (rel or "").replace("\\", "/")
    if not raw or raw.startswith("/") or ".." in raw.split("/") or (len(raw) > 1 and raw[1] == ":"):
        raise ValueError("path escape")
    full = (root / raw).resolve()
    if root not in full.parents and full != root:
        raise ValueError("path escape")
    return full


def rclone_available() -> bool:
    return shutil.which("rclone") is not None


def rclone_run(args: list[str]) -> subprocess.CompletedProcess:
    if not rclone_available():
        raise RuntimeError("rclone is not installed")
    return subprocess.run(["rclone", *args], capture_output=True, check=False)


def list_files() -> list[dict]:
    out = []
    for dirpath, dirnames, filenames in os.walk(ROOT):
        rel_dir = Path(dirpath).relative_to(ROOT).as_posix()
        if rel_dir == ".cache" or rel_dir.startswith(".cache/") or rel_dir.startswith("vendor/models"):
            dirnames[:] = []
            continue
        dirnames[:] = [d for d in dirnames if d != ".cache" and not (rel_dir == "vendor" and d == "models")]
        for name in filenames:
            full = Path(dirpath) / name
            if full.is_symlink():
                continue
            rel = full.relative_to(ROOT).as_posix()
            data = full.read_bytes()
            out.append({"path": rel, "size": len(data), "sha256": sha256_bytes(data)})
    return out


def bump(path: str) -> None:
    global REVISION
    with LOCK:
        REVISION += 1
        CHANGED.append(path)


class Handler(BaseHTTPRequestHandler):
    server_version = "DeweyModeB/1.0"

    def log_message(self, fmt: str, *args) -> None:
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

    def _host_ok(self) -> bool:
        host = (self.headers.get("Host") or "").split(":")[0]
        return host in ("127.0.0.1", "localhost")

    def _origin_ok(self) -> bool:
        origin = self.headers.get("Origin")
        if not origin:
            return True
        return origin.startswith("http://127.0.0.1") or origin.startswith("http://localhost")

    def _token_ok(self) -> bool:
        token = self.headers.get("X-Dewey-Token") or ""
        auth = self.headers.get("Authorization") or ""
        if auth.startswith("Bearer "):
            token = token or auth[7:]
        return hmac.compare_digest(token, SESSION)

    def _deny(self, code: int, msg: str) -> None:
        body = json.dumps({"error": msg}).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _json(self, obj, code: int = 200) -> None:
        body = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _guard(self, need_token: bool = True) -> bool:
        if not self._host_ok():
            self._deny(403, "non-loopback Host refused")
            return False
        if not self._origin_ok():
            self._deny(403, "foreign Origin refused")
            return False
        if need_token and not self._token_ok():
            self._deny(401, "session token required")
            return False
        return True

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path in ("/", "/dewey.html"):
            html = (ROOT / "dewey.html").read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(html)))
            self.end_headers()
            self.wfile.write(html)
            return
        if parsed.path == "/mcp":
            from mcp_server import handle_http
            code, payload = handle_http(b"{}", {k: v for k, v in self.headers.items()})
            if code != 200:
                self._deny(code, payload.get("error") or "refused")
                return
            self._json({"ok": True, "transport": "streamable-http"})
            return
        if not parsed.path.startswith("/api/"):
            target = ROOT / parsed.path.lstrip("/")
            if target.exists() and target.is_file() and ROOT.resolve() in target.resolve().parents:
                data = target.read_bytes()
                ctype = {
                    ".html": "text/html; charset=utf-8",
                    ".js": "text/javascript; charset=utf-8",
                    ".css": "text/css; charset=utf-8",
                    ".json": "application/json",
                    ".webmanifest": "application/manifest+json",
                    ".wasm": "application/wasm",
                }.get(target.suffix.lower(), "application/octet-stream")
                self.send_response(200)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            self._deny(404, "not found")
            return
        if not self._guard():
            return
        if parsed.path == "/api/list":
            self._json({"files": list_files(), "revision": REVISION})
            return
        if parsed.path == "/api/read":
            rel = parse_qs(parsed.query).get("path", [""])[0]
            try:
                full = safe_path(rel)
            except ValueError as e:
                self._deny(400, str(e))
                return
            if not full.exists():
                self._deny(404, "missing")
                return
            data = full.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("X-Dewey-Sha256", sha256_bytes(data))
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        if parsed.path == "/api/secrets/names":
            self._json({"names": secret_names()})
            return
        if parsed.path == "/api/events":
            since = int(parse_qs(parsed.query).get("since", ["0"])[0])
            self._json({"revision": REVISION, "changed": CHANGED[since:]})
            return
        if parsed.path == "/api/voice/capabilities":
            self._json({"sapi": os.name == "nt", "say": sys.platform == "darwin", "espeak": bool(shutil.which("espeak-ng") or shutil.which("spd-say")), "rclone": rclone_available()})
            return
        if parsed.path == "/api/roster/validate":
            self._json(validate_roster())
            return
        if parsed.path == "/api/storage/oauth/start":
            provider = parse_qs(parsed.query).get("provider", [""])[0]
            redirect = "http://" + (self.headers.get("Host") or "127.0.0.1:8765") + "/api/storage/oauth/callback"
            self._json(oauth_start(provider, redirect))
            return
        if parsed.path == "/api/storage/oauth/callback":
            qs = parse_qs(parsed.query)
            redirect = "http://" + (self.headers.get("Host") or "127.0.0.1:8765") + "/api/storage/oauth/callback"
            self._json(oauth_finish(qs.get("provider", [""])[0], qs.get("code", [""])[0], qs.get("state", [""])[0], redirect))
            return
        if parsed.path == "/api/storage/roots":
            self._json({"roots": {k: True for k in storage_roots()}})
            return
        if parsed.path == "/api/storage/rclone":
            self._json({"available": rclone_available(), "bundled": False})
            return
        if parsed.path == "/api/storage/local/list":
            qs = parse_qs(parsed.query)
            try:
                root = Path(storage_roots()[qs.get("target", [""])[0]]).resolve()
            except (KeyError, ValueError) as e:
                self._deny(400, str(e))
                return
            files = []
            if root.exists():
                for dirpath, _, filenames in os.walk(root):
                    for name in filenames:
                        full = Path(dirpath) / name
                        rel = full.relative_to(root).as_posix()
                        files.append({"name": rel, "size": full.stat().st_size})
            self._json(files)
            return
        if parsed.path == "/api/storage/local/get":
            qs = parse_qs(parsed.query)
            try:
                full = local_target_path(qs.get("target", [""])[0], qs.get("path", [""])[0])
            except ValueError as e:
                self._deny(400, str(e))
                return
            if not full.exists():
                self._deny(404, "missing")
                return
            data = full.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("X-Dewey-Sha256", sha256_bytes(data))
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        self._deny(404, "unknown api")

    def do_PUT(self) -> None:
        if not self._guard():
            return
        if urlparse(self.path).path != "/api/write":
            self._deny(404, "unknown api")
            return
        length = int(self.headers.get("Content-Length") or 0)
        payload = json.loads(self.rfile.read(length).decode("utf-8"))
        rel = payload.get("path")
        try:
            full = safe_path(rel)
        except ValueError as e:
            self._deny(400, str(e))
            return
        expected = payload.get("expectedSha")
        if full.exists() and expected:
            current = sha256_bytes(full.read_bytes())
            if current != expected:
                self._json({"error": "stale", "currentSha": current}, 409)
                return
        if payload.get("content_b64"):
            raw = base64.b64decode(payload.get("content_b64"))
        else:
            data = payload.get("content", "")
            raw = data.encode("utf-8") if isinstance(data, str) else bytes(data)
        full.parent.mkdir(parents=True, exist_ok=True)
        tmp = full.with_name(full.name + ".tmp-write")
        tmp.write_bytes(raw)
        os.replace(tmp, full)
        bump(rel)
        self._json({"ok": True, "sha256": sha256_bytes(raw)})

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/mcp":
            from mcp_server import handle_http
            length = int(self.headers.get("Content-Length") or 0)
            raw = self.rfile.read(length) if length else b"{}"
            code, payload = handle_http(raw, {k: v for k, v in self.headers.items()})
            body = json.dumps(payload).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if not self._guard():
            return
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length) if length else b"{}"
        payload = json.loads(raw.decode("utf-8") or "{}")
        if parsed.path == "/api/move":
            try:
                src = safe_path(payload["from"])
                dst = safe_path(payload["to"])
            except (ValueError, KeyError) as e:
                self._deny(400, str(e))
                return
            dst.parent.mkdir(parents=True, exist_ok=True)
            os.replace(src, dst)
            bump(payload["to"])
            self._json({"ok": True})
            return
        if parsed.path == "/api/proxy":
            code, body, ctype = forward_request(payload.get("url") or "", payload.get("method") or "POST", (payload.get("body") or "").encode("utf-8"), payload.get("headers") or {}, bool(payload.get("private")))
            if code >= 400:
                self._deny(code, body.decode("utf-8", errors="replace") or "refused")
                return
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if parsed.path == "/api/voice/speak":
            text = str(payload.get("text") or "")
            if payload.get("private") and payload.get("cloud"):
                self._deny(403, "private voice refused for cloud")
                return
            result = speak_os(text)
            self._json(result, 200 if result.get("ok") else 503)
            return
        if parsed.path == "/api/decision/train":
            self._json(train_from_swipes(payload.get("question_id") or "route_skill"))
            return
        if parsed.path == "/api/storage/test":
            kind = payload.get("type") or payload.get("target") or "internal"
            if kind in ("internal", ""):
                self._json({"ok": True, "step": "passed", "target": "internal"})
                return
            if kind == "rclone":
                self._json(rclone_op(payload))
                return
            secret_name = payload.get("secret") or ""
            values = load_secrets()
            if kind in ("s3", "webdav", "rest", "gdrive", "onedrive", "dropbox") and (not secret_name or secret_name not in values) and not payload.get("base"):
                self._json({"ok": False, "reason": "not configured", "target": kind})
                return
            self._json({"ok": False, "reason": "not configured", "target": kind})
            return
        if parsed.path == "/api/secret/use":
            name = payload.get("name") or ""
            url = payload.get("url") or ""
            values = load_secrets()
            if name and name not in values:
                self._json({"ok": False, "reason": "not configured", "name": name})
                return
            if not url:
                self._json({"ok": bool(name), "used": name or None, "resolved": bool(name), "reason": None if name else "not configured"})
                return
            headers = payload.get("headers") or {}
            if name and "Authorization" not in headers:
                headers = dict(headers)
                headers["Authorization"] = "Bearer {{secret:" + name + "}}"
            code, body, ctype = forward_request(url, payload.get("method") or "POST", (payload.get("body") or "").encode("utf-8"), headers, bool(payload.get("private")))
            if code >= 400:
                self._deny(code, body.decode("utf-8", errors="replace") or "not configured")
                return
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if parsed.path == "/api/storage/link":
            save_storage_root(payload.get("target") or "", payload.get("folder") or "")
            self._json({"ok": True, "device_local": True})
            return
        if parsed.path == "/api/storage/local/put":
            try:
                full = local_target_path(payload.get("target") or "", payload.get("path") or "")
            except ValueError as e:
                self._deny(400, str(e))
                return
            data = (payload.get("content") or "").encode("utf-8") if isinstance(payload.get("content"), str) else bytes(payload.get("content") or b"")
            if full.exists() and sha256_bytes(full.read_bytes()) != sha256_bytes(data):
                self._deny(409, "refusing silent overwrite")
                return
            full.parent.mkdir(parents=True, exist_ok=True)
            full.write_bytes(data)
            self._json({"ok": True, "sha256": sha256_bytes(data)})
            return
        if parsed.path == "/api/storage/local/move":
            try:
                src = local_target_path(payload.get("target") or "", payload.get("from") or "")
                dst = local_target_path(payload.get("target") or "", payload.get("to") or "")
            except ValueError as e:
                self._deny(400, str(e))
                return
            dst.parent.mkdir(parents=True, exist_ok=True)
            os.replace(src, dst)
            self._json({"ok": True})
            return
        if parsed.path == "/api/storage/local/stat":
            try:
                full = local_target_path(payload.get("target") or "", payload.get("path") or "")
            except ValueError as e:
                self._deny(400, str(e))
                return
            if not full.exists():
                self._json({"exists": False})
                return
            data = full.read_bytes()
            self._json({"exists": True, "size": len(data), "sha256": sha256_bytes(data)})
            return
        if parsed.path == "/api/storage/rclone/op":
            self._json(rclone_op(payload))
            return
        self._deny(404, "unknown api")


def ensure_cache() -> None:
    CACHE.mkdir(exist_ok=True)
    (CACHE / "logs").mkdir(exist_ok=True)
    db = CACHE / "index.db"
    con = sqlite3.connect(db)
    try:
        con.execute("CREATE VIRTUAL TABLE IF NOT EXISTS fts_probe USING fts5(x)")
        con.commit()
    except sqlite3.OperationalError:
        sys.stderr.write("FTS5 missing; browser engine will index\n")
    con.close()


def skip_rel(rel: str) -> bool:
    return rel.startswith(".cache/") or rel.startswith("vendor/models/") or rel == ".cache"


def check_folder() -> int:
    problems = []
    for item in list_files():
        rel = item["path"]
        if ".." in rel.split("/"):
            problems.append(rel)
        if rel.endswith(".md"):
            text = (ROOT / rel).read_text(encoding="utf-8", errors="replace")
            if text.startswith("---") and "\n---" not in text[3:]:
                problems.append(rel + " frontmatter")
    print(json.dumps({"ok": not problems, "problems": problems, "files": len(list_files())}))
    return 0 if not problems else 1


def rebuild_index() -> int:
    ensure_cache()
    db = CACHE / "index.db"
    con = sqlite3.connect(db)
    con.execute("CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(path, body)")
    con.execute("DELETE FROM notes_fts")
    count = 0
    for item in list_files():
        rel = item["path"]
        if not rel.endswith((".md", ".txt", ".jsonl")):
            continue
        body = (ROOT / rel).read_text(encoding="utf-8", errors="replace")
        con.execute("INSERT INTO notes_fts(path, body) VALUES (?, ?)", (rel, body))
        count += 1
    con.commit()
    con.close()
    print(json.dumps({"ok": True, "index": str(CACHE / "index.db"), "files": count}))
    return 0


def search_cli(query: str) -> int:
    rebuild_index()
    con = sqlite3.connect(CACHE / "index.db")
    rows = []
    try:
        rows = con.execute("SELECT path, snippet(notes_fts, 1, '', '', '…', 12) FROM notes_fts WHERE notes_fts MATCH ? LIMIT 20", (query,)).fetchall()
    except sqlite3.OperationalError:
        rows = con.execute("SELECT path, substr(body, 1, 120) FROM notes_fts WHERE body LIKE ? LIMIT 20", ("%" + query + "%",)).fetchall()
    con.close()
    print(json.dumps({"query": query, "mode": "bm25", "results": [{"path": r[0], "snippet": r[1]} for r in rows]}))
    return 0


def pack_cli(argv: list[str]) -> int:
    profile = "backup"
    out = "backup.dewey.zip"
    if "--profile" in argv:
        profile = argv[argv.index("--profile") + 1]
    if "--out" in argv:
        out = argv[argv.index("--out") + 1]
    files = []
    for item in list_files():
        rel = item["path"]
        if skip_rel(rel):
            continue
        if profile == "blank-template" and rel == "_secrets/.env":
            continue
        files.append(rel)
    files.sort()
    lines = ["format=1", "kind=live", "profile=" + profile, "file-count=" + str(len(files))]
    entries = []
    for rel in files:
        data = (ROOT / rel).read_bytes()
        digest = sha256_bytes(data)
        lines.append(digest + "  " + str(len(data)) + "  " + rel)
        entries.append((rel, data))
    manifest_body = "\n".join(lines) + "\n"
    manifest = manifest_body + "manifest-sha256 " + sha256_bytes(manifest_body.encode("utf-8")) + "\n"
    with zipfile.ZipFile(out, "w", compression=zipfile.ZIP_STORED) as zf:
        zf.writestr("_dewey-manifest.txt", manifest)
        for rel, data in entries:
            zf.writestr(rel, data)
    print(json.dumps({"ok": True, "out": out, "files": len(files), "profile": profile}))
    return 0


def unpack_cli(argv: list[str]) -> int:
    if len(argv) < 3:
        print("usage: unpack <zip> --into <empty-folder>")
        return 2
    src = argv[2]
    dest = Path(argv[argv.index("--into") + 1]) if "--into" in argv else None
    if dest is None:
        return 2
    dest.mkdir(parents=True, exist_ok=True)
    if any(dest.iterdir()):
        print(json.dumps({"ok": False, "reason": "destination is not empty"}))
        return 1
    with zipfile.ZipFile(src, "r") as zf:
        for info in zf.infolist():
            name = info.filename.replace("\\", "/")
            if name.startswith("/") or ".." in name.split("/") or (len(name) > 1 and name[1] == ":"):
                print(json.dumps({"ok": False, "reason": "unsafe path " + name}))
                return 1
            target = dest / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(zf.read(info))
    print(json.dumps({"ok": True, "into": str(dest)}))
    return 0


def speak_os(text: str) -> dict:
    if os.name == "nt":
        safe = text.replace("'", "''")
        cmd = ["powershell", "-NoProfile", "-Command", "Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.Speak('" + safe + "')"]
        try:
            subprocess.run(cmd, check=True, capture_output=True, timeout=30)
            return {"ok": True, "backend": "modeb-system"}
        except (subprocess.SubprocessError, OSError) as e:
            return {"ok": False, "reason": "not available", "detail": str(e)}
    if sys.platform == "darwin" and shutil.which("say"):
        subprocess.run(["say", text], check=False)
        return {"ok": True, "backend": "modeb-system"}
    exe = shutil.which("espeak-ng") or shutil.which("spd-say")
    if exe:
        subprocess.run([exe, text], check=False)
        return {"ok": True, "backend": "modeb-system"}
    return {"ok": False, "reason": "not available"}


def validate_roster() -> dict:
    agents = []
    teams = []
    errors = []
    agents_dir = ROOT / "agents"
    teams_dir = ROOT / "teams"
    if agents_dir.exists():
        agents = [p.parent.name for p in agents_dir.glob("*/agent.md")]
    if teams_dir.exists():
        for path in teams_dir.glob("*/team.md"):
            teams.append(path.parent.name)
            text = path.read_text(encoding="utf-8")
            if "chief:" not in text:
                errors.append(path.parent.name + " missing chief")
    return {"ok": not errors, "agents": agents, "teams": teams, "errors": errors}


def train_from_swipes(question_id: str) -> dict:
    cards = ROOT / "_meta" / "decisions" / "swipe-cards.jsonl"
    labels = []
    if cards.exists():
        for line in cards.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            try:
                card = json.loads(line)
            except json.JSONDecodeError:
                continue
            if card.get("label_source") == "owner-swipe" and not card.get("private"):
                labels.append({
                    "card_id": card.get("card_id"),
                    "question_id": card.get("question_id") or question_id,
                    "label_source": "owner-swipe",
                    "private": False,
                })
    folder = CACHE / "decisions"
    folder.mkdir(parents=True, exist_ok=True)
    label_path = folder / "train-labels.json"
    label_path.write_text(json.dumps(labels), encoding="utf-8")
    proc = subprocess.run(
        [sys.executable, str(ROOT / "runtime" / "decision_train.py"), str(label_path), question_id],
        capture_output=True, text=True, timeout=30,
    )
    try:
        report = json.loads(proc.stdout or "{}")
    except json.JSONDecodeError:
        report = {"ok": False, "reason": "trainer failed"}
    vegaml = bool(shutil.which("vegaml-serve") or shutil.which("vegaml"))
    report["vegaml"] = vegaml
    report["question_id"] = question_id
    if not vegaml:
        report["reason"] = "VegaML is not installed"
        report["ok"] = False
    else:
        report["ok"] = True
    return report


def serve(port: int, open_browser: bool) -> None:
    ensure_cache()
    httpd = ThreadingHTTPServer((HOST, port), Handler)
    url = f"http://{HOST}:{port}/#t={SESSION}"
    print(f"Dewey Mode B on {url}", flush=True)
    if open_browser:
        webbrowser.open(url)
    httpd.serve_forever()


def main(argv: list[str]) -> int:
    if "--mcp" in argv:
        from mcp_server import run_stdio
        client = None
        if "--mcp-client" in argv:
            client = argv[argv.index("--mcp-client") + 1]
        return run_stdio(client)
    if len(argv) > 1 and argv[1] == "check":
        return check_folder()
    if len(argv) > 1 and argv[1] == "index":
        return rebuild_index()
    if len(argv) > 1 and argv[1] == "search":
        return search_cli(argv[2] if len(argv) > 2 else "")
    if len(argv) > 1 and argv[1] == "pack":
        return pack_cli(argv)
    if len(argv) > 1 and argv[1] == "unpack":
        return unpack_cli(argv)
    port = DEFAULT_PORT
    open_browser = True
    if "--port" in argv:
        port = int(argv[argv.index("--port") + 1])
    if "--no-browser" in argv:
        open_browser = False
    serve(port, open_browser)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
