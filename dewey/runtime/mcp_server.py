"""Dewey MCP server. Python 3 standard library only."""
from __future__ import annotations

import hashlib
import json
import os
import re
import sys
sys.dont_write_bytecode = True
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / ".cache"
PROTOCOL = "2024-11-05"

TOOLS = [
    {
        "name": "dewey_search",
        "description": "Search notes and created/_index.jsonl",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string"},
                "business_slug": {"type": "string"},
                "categories": {"type": "array", "items": {"type": "string"}},
                "limit": {"type": "integer"},
            },
            "required": ["query"],
        },
    },
    {
        "name": "dewey_read",
        "description": "Read one file",
        "inputSchema": {"type": "object", "properties": {"path": {"type": "string"}}, "required": ["path"]},
    },
    {
        "name": "dewey_list_roster",
        "description": "List Chiefs, teams, agents, skills and identity files",
        "inputSchema": {"type": "object", "properties": {"business_slug": {"type": "string"}}},
    },
    {
        "name": "dewey_list_created",
        "description": "List created catalog entries",
        "inputSchema": {
            "type": "object",
            "properties": {"business_slug": {"type": "string"}, "category": {"type": "string"}},
        },
    },
    {
        "name": "dewey_save_created",
        "description": "Save a new deliverable",
        "inputSchema": {
            "type": "object",
            "properties": {
                "category": {"type": "string"},
                "filename": {"type": "string"},
                "content": {"type": "string"},
                "business_slug": {"type": "string"},
                "title": {"type": "string"},
                "summary": {"type": "string"},
                "tags": {"type": "array", "items": {"type": "string"}},
            },
            "required": ["category", "filename", "content"],
        },
    },
    {
        "name": "dewey_propose_edit",
        "description": "Write a proposal for owner review",
        "inputSchema": {
            "type": "object",
            "properties": {
                "target_path": {"type": "string"},
                "proposed_content": {"type": "string"},
                "reason": {"type": "string"},
            },
            "required": ["target_path", "proposed_content", "reason"],
        },
    },
    {
        "name": "dewey_decide",
        "description": "Ask the decision-model-first router",
        "inputSchema": {
            "type": "object",
            "properties": {
                "question_id": {"type": "string"},
                "context": {"type": "string"},
                "business_slug": {"type": "string"},
            },
            "required": ["question_id", "context"],
        },
    },
]


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def load_policy() -> dict:
    path = ROOT / "_meta" / "external-access.json"
    default = {
        "access_level": "read-only",
        "allowed_businesses": "all",
        "allow_private": False,
        "allow_decision_tool": True,
        "local_only": False,
    }
    if not path.exists():
        return default
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return default
    profile = dict(default)
    profile.update(data.get("default_profile") or {})
    return {"default": profile, "clients": data.get("clients") or {}, "raw": data}


def profile_for(client_id: str | None) -> dict:
    policy = load_policy()
    if isinstance(policy, dict) and "default" not in policy:
        return policy
    profile = dict(policy["default"])
    if client_id and client_id in policy["clients"]:
        profile.update(policy["clients"][client_id])
    if profile.get("allow_private") and not profile.get("local_only"):
        profile["allow_private"] = False
    return profile


def load_clients() -> dict:
    path = CACHE / "mcp-clients.json"
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding="utf-8"))


def save_clients(data: dict) -> None:
    CACHE.mkdir(exist_ok=True)
    (CACHE / "mcp-clients.json").write_text(json.dumps(data, indent=2), encoding="utf-8")


def issue_token(client_id: str) -> str:
    import secrets as pysecrets

    clients = load_clients()
    token = pysecrets.token_hex(16)
    clients[client_id] = {"token": token, "revoked": False}
    save_clients(clients)
    return token


def revoke_token(client_id: str) -> None:
    clients = load_clients()
    if client_id in clients:
        clients[client_id]["revoked"] = True
        save_clients(clients)


def client_from_token(token: str) -> str | None:
    for cid, row in load_clients().items():
        if row.get("token") == token and not row.get("revoked"):
            return cid
    return None


def audit(entry: dict) -> None:
    log_dir = CACHE / "logs"
    log_dir.mkdir(parents=True, exist_ok=True)
    safe = {k: v for k, v in entry.items() if k not in ("secret", "value", "text")}
    with (log_dir / "mcp.jsonl").open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(safe) + "\n")


def normalize(rel: str) -> str:
    raw = (rel or "").replace("\\", "/")
    if raw.startswith("./"):
        raw = raw[2:]
    parts = []
    for part in raw.split("/"):
        if part in ("", "."):
            continue
        if part == "..":
            raise ValueError("path escape")
        parts.append(part)
    if not parts:
        raise ValueError("path escape")
    if raw.startswith("/") or (len(raw) > 1 and raw[1] == ":"):
        raise ValueError("path escape")
    return "/".join(parts)


def is_secret_path(rel: str) -> bool:
    low = rel.replace("\\", "/").lower()
    return low == "_secrets/.env" or low.endswith("/_secrets/.env") or low.startswith(".cache/") or low == ".cache"


def file_private(text: str) -> bool:
    return bool(re.search(r"(?m)^private:\s*true\s*$", text or ""))


def file_business(path: str, text: str) -> str | None:
    if path.startswith("core/business/"):
        bits = path.split("/")
        return bits[2] if len(bits) > 2 else None
    m = re.search(r"(?m)^business:\s*(\S+)\s*$", text or "")
    return m.group(1) if m else None


def allowed_business(profile: dict, business: str | None) -> bool:
    allowed = profile.get("allowed_businesses", "all")
    if allowed == "all" or not business or business == "shared":
        return True
    return business in allowed


def fence_terms(business: str | None) -> list[str]:
    if not business:
        return []
    path = ROOT / "core" / "business" / business / "fence.md"
    if not path.exists():
        return []
    text = path.read_text(encoding="utf-8")
    m = re.search(r"fenced_terms:\s*\[([^\]]*)\]", text)
    if not m:
        return []
    return [t.strip().strip("'\"") for t in m.group(1).split(",") if t.strip()]


SECRET_RE = re.compile(r"\bsk-[A-Za-z0-9_\-]{20,}\b")


def scan_secret(text: str) -> bool:
    return bool(SECRET_RE.search(text or ""))


def scrub(text: str) -> str:
    env_path = ROOT / "_secrets" / ".env"
    if not env_path.exists():
        return text
    out = text
    for line in env_path.read_text(encoding="utf-8").splitlines():
        if "=" not in line or line.strip().startswith("#"):
            continue
        name, value = line.split("=", 1)
        value = value.strip().strip("\"'")
        if value:
            out = out.replace(value, "[[secret:" + name.strip() + "]]")
    return out


def catalog_lines() -> list[dict]:
    path = ROOT / "created" / "_index.jsonl"
    if not path.exists():
        return []
    latest = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        obj = json.loads(line)
        latest[obj.get("id")] = obj
    return list(latest.values())


def tool_search(args: dict, profile: dict) -> dict:
    query = str(args.get("query") or "").lower()
    business = args.get("business_slug")
    categories = args.get("categories") or []
    limit = int(args.get("limit") or 20)
    hits = []
    for dirpath, dirnames, filenames in os.walk(ROOT):
        rel_dir = Path(dirpath).relative_to(ROOT).as_posix()
        if rel_dir.startswith(".cache") or rel_dir.startswith("vendor/models") or rel_dir.startswith("_secrets"):
            dirnames[:] = []
            continue
        for name in filenames:
            full = Path(dirpath) / name
            rel = full.relative_to(ROOT).as_posix()
            if not rel.endswith((".md", ".txt", ".jsonl")):
                continue
            text = full.read_text(encoding="utf-8", errors="replace")
            if file_private(text) and not profile.get("allow_private"):
                continue
            b = file_business(rel, text)
            if business and b and b != business and b != "shared":
                continue
            if not allowed_business(profile, b):
                continue
            if query and query not in text.lower() and query not in rel.lower():
                continue
            hits.append({"path": rel, "kind": "note", "snippet": text[:160]})
    for item in catalog_lines():
        if item.get("private") and not profile.get("allow_private"):
            continue
        if business and item.get("business") and item.get("business") != business:
            continue
        if not allowed_business(profile, item.get("business")):
            continue
        if categories and item.get("category") not in categories:
            continue
        blob = json.dumps(item).lower()
        if query and query not in blob:
            continue
        hits.append({"path": "created/_index.jsonl", "kind": "created", "item": item})
    return {"mode": "hybrid", "results": hits[:limit]}


def tool_read(args: dict, profile: dict) -> dict:
    rel = normalize(args.get("path") or "")
    if is_secret_path(rel) or rel.lower() == "_secrets/.env":
        raise PermissionError("refused")
    full = (ROOT / rel).resolve()
    if ROOT.resolve() not in full.parents and full != ROOT.resolve():
        raise PermissionError("path escape")
    if not full.exists():
        raise FileNotFoundError(rel)
    text = full.read_text(encoding="utf-8", errors="replace")
    if file_private(text) and not profile.get("allow_private"):
        raise PermissionError("private")
    b = file_business(rel, text)
    if not allowed_business(profile, b):
        raise PermissionError("business not allowed")
    return {"path": rel, "content": scrub(text), "sha256": sha256_text(text)}


def tool_roster(args: dict, profile: dict) -> dict:
    business = args.get("business_slug")
    agents = []
    teams = []
    skills = []
    for path in (ROOT / "agents").glob("*/agent.md") if (ROOT / "agents").exists() else []:
        agents.append(path.parent.name)
    for path in (ROOT / "teams").glob("*/team.md") if (ROOT / "teams").exists() else []:
        teams.append(path.parent.name)
    for path in (ROOT / "skills").glob("*/SKILL.md") if (ROOT / "skills").exists() else []:
        skills.append(path.parent.name)
    identity = ["core/soul.md"]
    biz_root = ROOT / "core" / "business"
    if biz_root.exists():
        for folder in biz_root.iterdir():
            if folder.is_dir() and allowed_business(profile, folder.name) and (not business or folder.name == business):
                identity.append(f"core/business/{folder.name}/business.md")
                identity.append(f"core/business/{folder.name}/bindings.json")
    return {"agents": agents, "teams": teams, "skills": skills, "identity": identity}


def tool_created(args: dict, profile: dict) -> dict:
    business = args.get("business_slug")
    category = args.get("category")
    out = []
    for item in catalog_lines():
        if item.get("private") and not profile.get("allow_private"):
            continue
        if business and item.get("business") and item.get("business") != business:
            continue
        if not allowed_business(profile, item.get("business")):
            continue
        if category and item.get("category") != category:
            continue
        out.append(item)
    return {"items": out}


def tool_save(args: dict, profile: dict) -> dict:
    if profile.get("access_level") != "propose-and-create":
        raise PermissionError("access level")
    category = args.get("category") or "notes"
    filename = args.get("filename") or "item.md"
    content = args.get("content") or ""
    business = args.get("business_slug")
    if scan_secret(content):
        raise PermissionError("secret-scan")
    hits = [t for t in fence_terms(business) if t.lower() in content.lower()]
    if hits:
        raise PermissionError("fence:" + ",".join(hits))
    rel = normalize(f"created/{category}/{filename}")
    if not rel.startswith("created/"):
        raise PermissionError("path escape")
    full = ROOT / rel
    if full.exists():
        stem = Path(filename).stem
        ext = Path(filename).suffix
        filename = stem + "-2" + ext
        rel = f"created/{category}/{filename}"
        full = ROOT / rel
    full.parent.mkdir(parents=True, exist_ok=True)
    full.write_text(content, encoding="utf-8")
    line = {
        "schema": 1,
        "id": "c_" + hashlib.sha256(rel.encode()).hexdigest()[:8],
        "created": datetime.now(timezone.utc).isoformat(),
        "title": args.get("title") or filename,
        "category": category,
        "kind": "file",
        "business": business,
        "tags": args.get("tags") or [],
        "summary": args.get("summary") or "",
        "sha256": sha256_text(content),
        "size": len(content.encode("utf-8")),
        "storage": {"target": "internal", "type": "internal", "location": rel},
        "local_path": rel,
        "status": "stored",
        "source": "mcp",
    }
    with (ROOT / "created" / "_index.jsonl").open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(line) + "\n")
    audit({"tool": "dewey_save_created", "path": rel, "sha256": line["sha256"], "result": "allowed"})
    return {"path": rel, "line": line}


def tool_propose(args: dict, profile: dict) -> dict:
    if profile.get("access_level") not in ("propose-only", "propose-and-create"):
        raise PermissionError("access level")
    target = normalize(args.get("target_path") or "")
    content = args.get("proposed_content") or ""
    reason = args.get("reason") or ""
    live = ROOT / target
    base = sha256_bytes(live.read_bytes()) if live.exists() else ""
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    pid = hashlib.sha256((target + content).encode()).hexdigest()[:8]
    rel = f"_proposed/{stamp}_{pid}.md"
    body = f"# Proposal\n\ntarget: {target}\nbase_sha256: {base}\n\n## Reason\n{reason}\n\n## Proposed content\n{content}\n"
    (ROOT / "_proposed").mkdir(exist_ok=True)
    (ROOT / rel).write_text(body, encoding="utf-8")
    return {"proposal": rel, "target": target, "base_sha256": base}


def tool_decide(args: dict, profile: dict) -> dict:
    if not profile.get("allow_decision_tool", True):
        raise PermissionError("decision tool not allowed")
    context = args.get("context") or ""
    private = "private: true" in context or args.get("private")
    if private:
        backend = "rules"
    else:
        backend = "rules"
    question = args.get("question_id") or "route_skill"
    answer = "shared" if question == "business_scope" else "none"
    return {
        "question": question,
        "answer": answer,
        "confidence": 1,
        "band": "act",
        "backend": backend,
        "label": False,
    }


HANDLERS = {
    "dewey_search": tool_search,
    "dewey_read": tool_read,
    "dewey_list_roster": tool_roster,
    "dewey_list_created": tool_created,
    "dewey_save_created": tool_save,
    "dewey_propose_edit": tool_propose,
    "dewey_decide": tool_decide,
}


def list_tools(profile: dict) -> list[dict]:
    tools = list(TOOLS)
    if not profile.get("allow_decision_tool", True):
        tools = [t for t in tools if t["name"] != "dewey_decide"]
    return tools


def handle_rpc(msg: dict, client_id: str | None) -> dict | None:
    mid = msg.get("id")
    method = msg.get("method")
    params = msg.get("params") or {}
    profile = profile_for(client_id)
    if method == "initialize":
        return {"jsonrpc": "2.0", "id": mid, "result": {"protocolVersion": PROTOCOL, "serverInfo": {"name": "dewey", "version": "1.0"}, "capabilities": {"tools": {}}}}
    if method == "ping":
        return {"jsonrpc": "2.0", "id": mid, "result": {}}
    if method == "notifications/initialized":
        return None
    if method == "tools/list":
        return {"jsonrpc": "2.0", "id": mid, "result": {"tools": list_tools(profile)}}
    if method == "tools/call":
        name = params.get("name")
        args = params.get("arguments") or {}
        try:
            if name not in HANDLERS:
                raise ValueError("unknown tool")
            result = HANDLERS[name](args, profile)
            audit({"client": client_id or "default", "tool": name, "business": args.get("business_slug"), "result": "allowed"})
            return {"jsonrpc": "2.0", "id": mid, "result": {"content": [{"type": "text", "text": scrub(json.dumps(result))}]}}
        except Exception as e:
            audit({"client": client_id or "default", "tool": name, "result": "refused", "reason": str(e)})
            return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32000, "message": str(e)}}
    if mid is None:
        return None
    return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": "unknown method"}}


def run_stdio(client_id: str | None = None) -> int:
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            sys.stdout.write(json.dumps({"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "parse error"}}) + "\n")
            sys.stdout.flush()
            continue
        reply = handle_rpc(msg, client_id)
        if reply is not None:
            sys.stdout.write(json.dumps(reply) + "\n")
            sys.stdout.flush()
    return 0


def handle_http(body: bytes, headers: dict, client_id: str | None = None) -> tuple[int, dict]:
    host = (headers.get("Host") or headers.get("host") or "").split(":")[0]
    origin = headers.get("Origin") or headers.get("origin")
    if host not in ("127.0.0.1", "localhost"):
        return 403, {"error": "non-loopback Host refused"}
    if origin and not (origin.startswith("http://127.0.0.1") or origin.startswith("http://localhost")):
        return 403, {"error": "foreign Origin refused"}
    auth = headers.get("Authorization") or headers.get("authorization") or ""
    token = auth[7:] if auth.startswith("Bearer ") else ""
    cid = client_from_token(token) if token else None
    if not cid:
        return 401, {"error": "token required"}
    msg = json.loads(body.decode("utf-8") or "{}")
    reply = handle_rpc(msg, cid)
    return 200, reply or {}
