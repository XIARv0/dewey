const fs = require("fs");
const path = require("path");
const http = require("http");
const { spawn, spawnSync } = require("child_process");
const Outside = require("../src/outside");
const Hash = require("../src/hash");
const Zip = require("../src/zip");

const ROOT = path.join(__dirname, "..", "dewey");
const results = [];
function record(id, ok, detail) {
  results.push({ id: id, ok: !!ok, detail: detail || "" });
  console.log((ok ? "PASS" : "FAIL") + " " + id + (detail ? " — " + detail : ""));
}

function req(opts) {
  return new Promise(function (resolve, reject) {
    const r = http.request(opts, function (res) {
      const chunks = [];
      res.on("data", function (c) { chunks.push(c); });
      res.on("end", function () { resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString("utf8") }); });
    });
    r.on("error", reject);
    if (opts.body) {
      r.setHeader("Content-Length", Buffer.byteLength(opts.body));
      r.write(opts.body);
    }
    r.end();
  });
}

function rpc(method, params, id) {
  return JSON.stringify({ jsonrpc: "2.0", id: id || 1, method: method, params: params || {} });
}

async function main() {
  const agents = fs.readFileSync(path.join(ROOT, "AGENTS.md"), "utf8");
  record("E-01", /agents\//.test(agents) && /teams\//.test(agents) && /bindings\.json/.test(agents) && /created\/_index\.jsonl/.test(agents) && /_proposed/.test(agents) && /created\//.test(agents) && /_secrets\/\.env/.test(agents), "AGENTS.md discovery");

  const stdio = spawnSync("python", ["runtime/os.py", "--mcp", "--mcp-client", "tester"], {
    cwd: ROOT,
    input: [rpc("initialize", {}, 1), rpc("ping", {}, 2), rpc("tools/list", {}, 3), rpc("tools/call", { name: "dewey_list_roster", arguments: {} }, 4)].join("\n") + "\n",
    encoding: "utf8"
  });
  const lines = String(stdio.stdout || "").trim().split(/\n/).filter(Boolean).map(function (l) { return JSON.parse(l); });
  const stdoutOnly = lines.length === 4 && lines.every(function (m) { return m.jsonrpc === "2.0"; });
  record("E-02", stdio.status === 0 && stdoutOnly && lines[0].result.protocolVersion && lines[2].result.tools.length >= 6, "stdio " + lines.length);

  const port = 8773;
  const child = spawn("python", ["runtime/os.py", "--port", String(port), "--no-browser"], { cwd: ROOT });
  await new Promise(function (resolve, reject) {
    const t = setTimeout(function () { reject(new Error("Mode B start timeout")); }, 8000);
    child.stdout.on("data", function (buf) {
      if (String(buf).indexOf("Dewey Mode B") !== -1) { clearTimeout(t); resolve(); }
    });
    child.on("exit", function () { reject(new Error("Mode B exited")); });
  });

  const issue = spawnSync("python", ["-c", "import sys; sys.path.insert(0,'runtime'); from mcp_server import issue_token; print(issue_token('claude-desktop'))"], { cwd: ROOT, encoding: "utf8" });
  const token = String(issue.stdout || "").trim();

  const httpOk = await req({
    hostname: "127.0.0.1", port: port, path: "/mcp", method: "POST",
    headers: { Host: "127.0.0.1:" + port, Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: rpc("initialize", {}, 1)
  });
  record("E-03", httpOk.status === 200 && /protocolVersion/.test(httpOk.body), "http " + httpOk.status);

  const noTok = await req({ hostname: "127.0.0.1", port: port, path: "/mcp", method: "POST", headers: { Host: "127.0.0.1:" + port, "Content-Type": "application/json" }, body: rpc("ping", {}, 2) });
  const badHost = await req({ hostname: "127.0.0.1", port: port, path: "/mcp", method: "POST", headers: { Host: "example.com", Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: rpc("ping", {}, 3) });
  const badOrigin = await req({ hostname: "127.0.0.1", port: port, path: "/mcp", method: "POST", headers: { Host: "127.0.0.1:" + port, Origin: "http://evil.example", Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: rpc("ping", {}, 4) });
  spawnSync("python", ["-c", "import sys; sys.path.insert(0,'runtime'); from mcp_server import revoke_token; revoke_token('claude-desktop')"], { cwd: ROOT });
  const revoked = await req({ hostname: "127.0.0.1", port: port, path: "/mcp", method: "POST", headers: { Host: "127.0.0.1:" + port, Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: rpc("ping", {}, 5) });
  record("E-04", noTok.status === 401 && badHost.status === 403 && badOrigin.status === 403 && revoked.status === 401, [noTok.status, badHost.status, badOrigin.status, revoked.status].join(","));

  const mcpText = fs.readFileSync(path.join(ROOT, "runtime", "mcp_server.py"), "utf8");
  const mods = [];
  mcpText.split(/\n/).forEach(function (line) {
    const m = line.match(/^\s*(?:from|import)\s+([A-Za-z0-9_\.]+)/);
    if (m) mods.push(m[1].split(".")[0]);
  });
  const allowed = new Set(["__future__", "hashlib", "json", "os", "re", "sys", "datetime", "pathlib", "secrets"]);
  const stdlib = mods.every(function (m) { return allowed.has(m); });
  record("E-05", stdlib, "stdlib");

  const listed = lines[2].result.tools.map(function (t) { return t.name; });
  const seven = ["dewey_search", "dewey_read", "dewey_list_roster", "dewey_list_created", "dewey_save_created", "dewey_propose_edit", "dewey_decide"];
  fs.writeFileSync(path.join(ROOT, "_meta", "external-access.json"), JSON.stringify({
    schema: 1,
    default_profile: { access_level: "read-only", allowed_businesses: "all", allow_private: false, allow_decision_tool: true },
    clients: { quiet: { access_level: "read-only", allowed_businesses: "all", allow_private: false, allow_decision_tool: false, local_only: true } }
  }, null, 2));
  const quiet = spawnSync("python", ["runtime/os.py", "--mcp", "--mcp-client", "quiet"], {
    cwd: ROOT, input: rpc("tools/list", {}, 1) + "\n", encoding: "utf8"
  });
  const quietTools = JSON.parse(String(quiet.stdout).trim()).result.tools.map(function (t) { return t.name; });
  record("E-06", seven.every(function (n) { return listed.indexOf(n) !== -1; }) && quietTools.indexOf("dewey_decide") === -1, listed.join(","));

  fs.writeFileSync(path.join(ROOT, "core", "notes", "welcome.md"), fs.readFileSync(path.join(ROOT, "core", "notes", "welcome.md"), "utf8"));
  const search = spawnSync("python", ["runtime/os.py", "--mcp"], {
    cwd: ROOT, input: rpc("tools/call", { name: "dewey_search", arguments: { query: "cabinet" } }, 1) + "\n", encoding: "utf8"
  });
  record("E-07", /welcome|cabinet|created/.test(search.stdout), "search");

  const readSecret = spawnSync("python", ["runtime/os.py", "--mcp"], {
    cwd: ROOT,
    input: [
      rpc("tools/call", { name: "dewey_read", arguments: { path: "_secrets/.env" } }, 1),
      rpc("tools/call", { name: "dewey_read", arguments: { path: "./_secrets/.env" } }, 2),
      rpc("tools/call", { name: "dewey_read", arguments: { path: "_secrets/.ENV" } }, 3),
      rpc("tools/call", { name: "dewey_read", arguments: { path: "../_secrets/.env" } }, 4),
      rpc("tools/call", { name: "dewey_read", arguments: { path: ".cache/index.db" } }, 5)
    ].join("\n") + "\n",
    encoding: "utf8"
  });
  const secretLines = String(readSecret.stdout).trim().split(/\n/).map(function (l) { return JSON.parse(l); });
  record("E-08", secretLines.every(function (m) { return m.error; }), "secrets blocked");

  fs.mkdirSync(path.join(ROOT, "core", "business", "acme-studio"), { recursive: true });
  fs.writeFileSync(path.join(ROOT, "core", "business", "acme-studio", "business.md"), "---\nbusiness: acme-studio\n---\nAcme facts\n");
  fs.writeFileSync(path.join(ROOT, "core", "notes", "private-note.md"), "---\nprivate: true\n---\nprivate diary\n");
  fs.writeFileSync(path.join(ROOT, "_meta", "external-access.json"), JSON.stringify({
    schema: 1,
    default_profile: { access_level: "read-only", allowed_businesses: ["other"], allow_private: false, allow_decision_tool: true },
    clients: {}
  }, null, 2));
  const fenceRead = spawnSync("python", ["runtime/os.py", "--mcp"], {
    cwd: ROOT,
    input: [
      rpc("tools/call", { name: "dewey_read", arguments: { path: "core/business/acme-studio/business.md" } }, 1),
      rpc("tools/call", { name: "dewey_read", arguments: { path: "core/notes/private-note.md" } }, 2)
    ].join("\n") + "\n",
    encoding: "utf8"
  });
  const fenceLines = String(fenceRead.stdout).trim().split(/\n/).map(function (l) { return JSON.parse(l); });
  record("E-09", fenceLines[0].error && fenceLines[1].error, "fence and privacy");

  fs.writeFileSync(path.join(ROOT, "_meta", "external-access.json"), JSON.stringify({
    schema: 1,
    default_profile: { access_level: "read-only", allowed_businesses: "all", allow_private: false, allow_decision_tool: true },
    clients: {}
  }, null, 2));
  const roster = spawnSync("python", ["runtime/os.py", "--mcp"], {
    cwd: ROOT, input: rpc("tools/call", { name: "dewey_list_roster", arguments: {} }, 1) + "\n", encoding: "utf8"
  });
  record("E-10", /soul\.md/.test(roster.stdout), "roster");

  fs.writeFileSync(path.join(ROOT, "created", "_index.jsonl"), JSON.stringify({
    id: "c_ext9", title: "Cloud PDF", category: "pdfs", business: "acme-studio", tags: [], summary: "external",
    sha256: "abcd", size: 4, storage: { target: "cloud-main", type: "external-cloud", location: "dewey/pdfs/cloud.pdf" }
  }) + "\n");
  const created = spawnSync("python", ["runtime/os.py", "--mcp"], {
    cwd: ROOT, input: rpc("tools/call", { name: "dewey_list_created", arguments: { category: "pdfs" } }, 1) + "\n", encoding: "utf8"
  });
  record("E-11", /cloud\.pdf/.test(created.stdout), "created list");

  const readOnlySave = spawnSync("python", ["runtime/os.py", "--mcp"], {
    cwd: ROOT, input: rpc("tools/call", { name: "dewey_save_created", arguments: { category: "notes", filename: "x.md", content: "hi" } }, 1) + "\n", encoding: "utf8"
  });
  fs.writeFileSync(path.join(ROOT, "_meta", "external-access.json"), JSON.stringify({
    schema: 1,
    default_profile: { access_level: "propose-only", allowed_businesses: "all", allow_private: false, allow_decision_tool: true },
    clients: {}
  }, null, 2));
  const proposeOnlySave = spawnSync("python", ["runtime/os.py", "--mcp"], {
    cwd: ROOT, input: rpc("tools/call", { name: "dewey_save_created", arguments: { category: "notes", filename: "x.md", content: "hi" } }, 1) + "\n", encoding: "utf8"
  });
  const proposeOnlyEdit = spawnSync("python", ["runtime/os.py", "--mcp"], {
    cwd: ROOT, input: rpc("tools/call", { name: "dewey_propose_edit", arguments: { target_path: "core/soul.md", proposed_content: "x", reason: "test" } }, 1) + "\n", encoding: "utf8"
  });
  record("E-12", /error/.test(readOnlySave.stdout) && /error/.test(proposeOnlySave.stdout) && /proposal/.test(proposeOnlyEdit.stdout), "access levels");

  fs.writeFileSync(path.join(ROOT, "_meta", "external-access.json"), JSON.stringify({
    schema: 1,
    default_profile: { access_level: "propose-and-create", allowed_businesses: "all", allow_private: false, allow_decision_tool: true },
    clients: {}
  }, null, 2));
  fs.writeFileSync(path.join(ROOT, "core", "business", "acme-studio", "fence.md"), "---\nbusiness: acme-studio\nfenced_terms: [Northwind Bakery]\n---\n");
  const saveOk = spawnSync("python", ["runtime/os.py", "--mcp"], {
    cwd: ROOT, input: rpc("tools/call", { name: "dewey_save_created", arguments: { category: "notes", filename: "20261221-mcp.md", content: "mcp note", title: "MCP", business_slug: "acme-studio" } }, 1) + "\n", encoding: "utf8"
  });
  const saveSecret = spawnSync("python", ["runtime/os.py", "--mcp"], {
    cwd: ROOT, input: rpc("tools/call", { name: "dewey_save_created", arguments: { category: "notes", filename: "k.md", content: "sk-abcdefghijklmnopqrstuvwxyz123456" } }, 1) + "\n", encoding: "utf8"
  });
  const saveFence = spawnSync("python", ["runtime/os.py", "--mcp"], {
    cwd: ROOT, input: rpc("tools/call", { name: "dewey_save_created", arguments: { category: "notes", filename: "f.md", content: "Northwind Bakery", business_slug: "acme-studio" } }, 1) + "\n", encoding: "utf8"
  });
  record("E-13", /20261221-mcp/.test(saveOk.stdout) && /error/.test(saveSecret.stdout) && /error/.test(saveFence.stdout), "save created");

  const soulBefore = fs.readFileSync(path.join(ROOT, "core", "soul.md"), "utf8");
  const propose = spawnSync("python", ["runtime/os.py", "--mcp"], {
    cwd: ROOT, input: rpc("tools/call", { name: "dewey_propose_edit", arguments: { target_path: "core/soul.md", proposed_content: "changed", reason: "outside" } }, 1) + "\n", encoding: "utf8"
  });
  const soulAfter = fs.readFileSync(path.join(ROOT, "core", "soul.md"), "utf8");
  record("E-14", /proposal/.test(propose.stdout) && soulBefore === soulAfter, "propose edit");

  const decide = spawnSync("python", ["runtime/os.py", "--mcp"], {
    cwd: ROOT, input: rpc("tools/call", { name: "dewey_decide", arguments: { question_id: "business_scope", context: "hello" } }, 1) + "\n", encoding: "utf8"
  });
  record("E-15", /answer/.test(decide.stdout) && /band/.test(decide.stdout) && /label/.test(decide.stdout) && /false/.test(decide.stdout), "decide");

  const policy = Outside.loadPolicy("{");
  const privPolicy = Outside.loadPolicy(JSON.stringify({ default_profile: { allow_private: true }, clients: {} }));
  const policyText = fs.readFileSync(path.join(__dirname, "..", "dewey", "_meta", "external-access.json"), "utf8");
  record("E-16", !policy.ok && policy.profile.access_level === "read-only" && privPolicy.profile.allow_private === false && policyText.indexOf("token") === -1, "policy file");

  const files = {
    "core/soul.md": "soul",
    "core/business/acme-studio/business.md": "biz",
    "core/business/acme-studio/fence.md": "---\nfenced_terms: []\n---\n",
    "core/notes/private-note.md": "---\nprivate: true\n---\nsecret",
    "_secrets/.env": "OPENAI_API_KEY=sk-abcdefghijklmnopqrstuvwxyz123456",
    "created/_index.jsonl": "{}\n",
    "AGENTS.md": "a"
  };
  const brief = Outside.buildBrief(files, { business: "acme-studio", budget: 40 });
  const pack = await Outside.buildPack(files, { business: "acme-studio" });
  const packText = pack.ok ? JSON.stringify(pack.files) : "";
  record("E-17", /Left out/.test(brief.brief) && pack.ok && !pack.files["core/notes/private-note.md"] && !pack.files["_secrets/.env"] && packText.indexOf("sk-abcdefghijklmnopqrstuvwxyz123456") === -1, "context packs");

  const imported = await Outside.importWork({ "core/soul.md": "soul" }, {
    "note.md": "returned work",
    "core/soul.md": "edited soul",
    "bad.md": "sk-abcdefghijklmnopqrstuvwxyz123456"
  }, { source: "web-chatgpt", business: "acme-studio" });
  const logPath = path.join(ROOT, ".cache", "logs", "mcp.jsonl");
  const log = fs.existsSync(logPath) ? fs.readFileSync(logPath, "utf8") : "";
  record("E-18", imported.some(function (r) { return r.action === "created"; }) && imported.some(function (r) { return r.action === "proposal"; }) && imported.some(function (r) { return r.reason === "secret-scan"; }) && /dewey_/.test(log) && log.indexOf("sk-") === -1, "import and audit");

  child.kill();
  const p5 = spawnSync(process.execPath, [path.join(__dirname, "p5.js")], { encoding: "utf8" });
  if (p5.status !== 0) {
    record("E-05", false, "P5 after MCP");
  }
  fs.writeFileSync(path.join(ROOT, "_meta", "external-access.json"), JSON.stringify({
    schema: 1,
    default_profile: { access_level: "read-only", allowed_businesses: "all", allow_private: false, allow_decision_tool: true },
    clients: {}
  }, null, 2) + "\n");

  const failed = results.filter(function (r) { return !r.ok; });
  fs.writeFileSync(path.join(__dirname, "p9-last.json"), JSON.stringify({ date: new Date().toString(), results: results }, null, 2));
  if (failed.length) {
    console.error("Failed", failed.map(function (f) { return f.id + " " + f.detail; }).join("; "));
    process.exit(1);
  }
}

main().catch(function (e) { console.error(e); process.exit(1); });
