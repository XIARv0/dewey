const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");
const Created = require("../src/created");
const Adapters = require("../src/adapters");
const Hash = require("../src/hash");
const Packs = require("../src/packs");
const Acl = require("../src/acl");

const results = [];
function record(id, ok, detail) {
  results.push({ id: id, ok: !!ok, detail: detail || "" });
  console.log((ok ? "PASS" : "FAIL") + " " + id + (detail ? " — " + detail : ""));
}

function startMock(kind, fail) {
  const files = {};
  const seen = [];
  const server = http.createServer(function (req, res) {
    const url = decodeURIComponent(req.url || "/");
    const chunks = [];
    req.on("data", function (c) { chunks.push(c); });
    req.on("end", function () {
      const body = Buffer.concat(chunks);
      seen.push({ method: req.method, url: url, auth: req.headers.authorization || "", headers: req.headers, body: body.toString() });
      if (fail === "cors") { res.writeHead(0); res.end(); return; }
      if (fail === "401") { res.writeHead(401); res.end("bad key"); return; }
      if (fail === "403") { res.writeHead(403); res.end("denied"); return; }
      if (fail === "404") { res.writeHead(404); res.end("NoSuchBucket"); return; }
      if (kind === "s3" && !(req.headers.authorization || "").startsWith("AWS4-HMAC-SHA256")) {
        res.writeHead(403); res.end("missing sig"); return;
      }
      if (kind === "s3" && (!(req.headers["x-amz-date"] || "") || !(req.headers["x-amz-content-sha256"] || ""))) {
        res.writeHead(403); res.end("missing amz headers"); return;
      }
      const key = url.split("?")[0];
      if (req.method === "PUT") { files[key] = body; res.writeHead(200); res.end("ok"); return; }
      if (req.method === "DELETE") { delete files[key]; res.writeHead(204); res.end(); return; }
      if (req.method === "GET" && files[key]) { res.writeHead(200); res.end(files[key]); return; }
      if (req.method === "GET" || req.method === "PROPFIND") {
        res.writeHead(200);
        res.end(JSON.stringify(Object.keys(files).map(function (k) { return { name: k.replace(/^\//, ""), size: files[k].length }; })));
        return;
      }
      if (req.method === "MOVE") {
        const dest = req.headers.destination || "";
        const destPath = dest.replace(/^https?:\/\/[^/]+/, "");
        files[destPath] = files[key];
        delete files[key];
        res.writeHead(201); res.end("moved"); return;
      }
      res.writeHead(404); res.end("missing");
    });
  });
  return new Promise(function (resolve) {
    server.listen(0, "127.0.0.1", function () {
      resolve({ server: server, port: server.address().port, files: files, seen: seen });
    });
  });
}

async function exercise(target) {
  await target.put("a.txt", "hello");
  const got = Hash.decodeUtf8(await target.get("a.txt"));
  const listed = await target.list("");
  await target.move("a.txt", "b.txt");
  const st = await target.stat("b.txt");
  const probe = await target.test();
  return got === "hello" && listed.length >= 1 && st.exists && probe.ok;
}

function req(opts) {
  return new Promise(function (resolve, reject) {
    const r = http.request(opts, function (res) {
      const chunks = [];
      res.on("data", function (c) { chunks.push(c); });
      res.on("end", function () { resolve({ status: res.statusCode, body: Buffer.concat(chunks), headers: res.headers }); });
    });
    r.on("error", reject);
    if (opts.body) {
      r.setHeader("Content-Length", Buffer.byteLength(opts.body));
      r.write(opts.body);
    }
    r.end();
  });
}

async function main() {
  const dewey = path.join(__dirname, "..", "dewey", "created");
  const cats = ["projects", "notes", "pdfs", "websites", "images", "audio", "video", "other"];
  record("S-01", fs.existsSync(path.join(dewey, "CONTEXT.md")) && fs.existsSync(path.join(dewey, "_index.jsonl")) && cats.every(function (c) { return fs.existsSync(path.join(dewey, c)); }), "created tree");

  const finished = await Created.finishRun({ category: "notes", filename: "20261221-report.md", content: "finished report", title: "Report", run_id: "20261221_abcd1234", files: {} });
  const scratch = "runs/20261221_abcd1234/notes.md";
  record("S-02", finished.ok && scratch.indexOf("runs/") === 0 && finished.saved.path.indexOf("created/notes/") === 0 && finished.runPointer.deliverable === finished.saved.path, finished.saved.path);

  const line = finished.saved.line;
  const needed = ["id", "title", "category", "business", "tags", "summary", "run_id", "sha256", "size", "storage"];
  record("S-03", needed.every(function (k) { return k in line; }) && line.storage.target && line.storage.type && line.storage.location, JSON.stringify(line.id));

  const catalog = JSON.stringify(line) + "\n" + JSON.stringify({
    id: "c_ext1", title: "Cloud PDF", category: "pdfs", business: "acme-studio", tags: ["pricing"], summary: "external", run_id: "r1",
    sha256: "abcdabcd", size: 12, storage: { target: "cloud-main", type: "external-cloud", location: "dewey/pdfs/cloud.pdf" }
  }) + "\n";
  const found = Created.searchCatalog(catalog, line.sha256.slice(0, 8), { includePrivate: true });
  const foundTitle = Created.searchCatalog(catalog, "report", { includePrivate: true });
  const foundExt = Created.searchCatalog(catalog, "dewey/pdfs/cloud.pdf", { includePrivate: true });
  record("S-04", found.length === 1 && foundTitle.length === 1 && foundExt.length === 1, "catalog search");

  const exported = Packs.selectProfile({ "created/_index.jsonl": catalog, "created/pdfs/big.pdf": "BINARY", "AGENTS.md": "a" }, "for-another-ai");
  record("S-05", exported["created/_index.jsonl"] && exported["created/_index.jsonl"].indexOf("dewey/pdfs/cloud.pdf") !== -1 && !exported["created/pdfs/big.pdf"], "catalog travels");

  const merged = Created.mergeCatalog('{"id":"c1","title":"a"}\n', '{"id":"c1","title":"b"}\n');
  const eye = Created.catalogNeedsEye('{"id":"c1","title":"a"}\n', '{"id":"c1","title":"b"}\n');
  record("S-06", merged.split("\n").filter(Boolean).length === 2 && eye.length === 1 && eye[0].tray === "Needs your eye", "catalog union");

  const denied = await Created.saveDeliverable({ actor: "run:1", category: "notes", filename: "x.md", content: "ok", files: {} });
  const coreDenied = Acl.canWrite("run:1", "core/soul.md");
  const escape = await Created.saveDeliverable({ actor: "run:1", category: "notes", filename: "../soul.md", content: "ok", files: {} });
  record("S-07", denied.ok && !coreDenied.ok && !escape.ok, "agent zone");

  const secretHit = await Created.saveDeliverable({ category: "notes", filename: "k.md", content: "sk-abcdefghijklmnopqrstuvwxyz123456", files: {} });
  const fenceHit = await Created.saveDeliverable({ category: "notes", filename: "f.md", content: "Northwind Bakery", fence: { terms: ["Northwind Bakery"], caseSensitive: false }, files: {} });
  record("S-08", !secretHit.ok && !fenceHit.ok && finished.saved.audit, "created checks");

  const again = await Created.saveDeliverable({ category: "notes", filename: "20261221-report.md", content: "second", files: { "created/notes/20261221-report.md": "finished report" }, existingId: line.id });
  record("S-09", again.ok && again.path !== finished.saved.path && again.line.supersedes === line.id, again.path);

  const settings = { storage: { default_target: "internal", category_targets: { pdfs: "cloud-main", images: "cloud-main", websites: "cloud-main", projects: "nas-office", audio: "cloud-main", notes: "internal" }, targets: [{ id: "internal", type: "internal" }, { id: "cloud-main", type: "external-cloud" }, { id: "nas-office", type: "external-local" }] } };
  record("S-10", Created.routeTarget(settings, "notes") === "internal" && Created.routeTarget(settings, "pdfs") === "cloud-main" && Created.routeTarget(settings, "projects") === "nas-office", "routing");

  const mem = new Adapters.MemoryTarget();
  await mem.put("created/notes/x.md", "offline");
  record("S-11", Hash.decodeUtf8(await mem.get("created/notes/x.md")) === "offline", "internal offline");

  const meter = Created.quotaState({ usage: 80, quota: 100 }, 70, 10);
  record("S-12", meter.banner && /iOS Safari/.test(meter.banner) && /External cloud storage/.test(meter.banner), "quota banner");

  const localDir = fs.mkdtempSync(path.join(os.tmpdir(), "dewey-nas-"));
  const local = new Adapters.FolderTarget(localDir);
  const localOk = await exercise(local);
  const hashLocal = (await local.stat("b.txt")).sha256 === await Hash.sha256Bytes("hello");
  record("S-13", localOk && hashLocal, "external local folder ops");

  const handle = { _files: {} };
  record("S-14", await exercise(new Adapters.HandleTarget(handle)), "chromium folder handle ops");

  const ios = Adapters.offersForDevice("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", true);
  record("S-15", ios.offersLocal === false && ios.offersCloud === true, "iOS storage offers");

  const settingsJson = { storage: { targets: [{ id: "nas", type: "external-local", label: "Office NAS" }] } };
  record("S-16", !Created.settingsHaveDevicePath(settingsJson), "no device paths in settings");

  const s3 = await startMock("s3");
  const s3t = new Adapters.HttpTarget({ adapter: "s3", base: "http://127.0.0.1:" + s3.port, host: "127.0.0.1:" + s3.port, region: "auto", access: "AKIA", secret: "secret" });
  const s3ok = await exercise(s3t);
  const signed = s3.seen.some(function (r) { return (r.auth || "").indexOf("AWS4-HMAC-SHA256") === 0 && r.headers["x-amz-date"] && r.headers["x-amz-content-sha256"]; });
  record("S-17", s3ok && signed, "s3 sigv4");
  s3.server.close();

  const dav = await startMock("webdav");
  const davt = new Adapters.HttpTarget({ adapter: "webdav", base: "http://127.0.0.1:" + dav.port, headers: { Authorization: "Bearer t" } });
  record("S-18", await exercise(davt), "webdav");
  dav.server.close();

  const rest = await startMock("rest");
  const restt = new Adapters.RestTarget({
    adapter: "rest",
    base: "http://127.0.0.1:" + rest.port,
    authHeader: "Authorization: Bearer rest-token",
    put: "/{path}",
    get: "/{path}",
    list: "/{prefix}"
  });
  record("S-19", await exercise(restt), "custom rest");
  rest.server.close();

  const oauth = await startMock("oauth");
  const pkce = await Adapters.pkcePair();
  const tokens = { GDRIVE_REFRESH_TOKEN: "tok", ONEDRIVE_REFRESH_TOKEN: "tok", DROPBOX_REFRESH_TOKEN: "tok" };
  const drive = new Adapters.OAuthTarget({ adapter: "google-drive", base: "http://127.0.0.1:" + oauth.port, accessToken: tokens.GDRIVE_REFRESH_TOKEN });
  const one = new Adapters.OAuthTarget({ adapter: "onedrive", base: "http://127.0.0.1:" + oauth.port, accessToken: tokens.ONEDRIVE_REFRESH_TOKEN });
  const drop = new Adapters.OAuthTarget({ adapter: "dropbox", base: "http://127.0.0.1:" + oauth.port, accessToken: tokens.DROPBOX_REFRESH_TOKEN });
  const oauthOk = pkce.method === "S256" && pkce.verifier && pkce.challenge && await exercise(drive) && await exercise(one) && await exercise(drop);
  record("S-20", oauthOk && Object.keys(tokens).every(function (k) { return /_REFRESH_TOKEN$/.test(k); }), "oauth pkce mock");
  oauth.server.close();

  const rclone = Adapters.rcloneStatus(false);
  record("S-21", rclone.bundled === false && rclone.available === false, "rclone optional");

  const probeTarget = new Adapters.MemoryTarget();
  const probe = await probeTarget.test();
  const badMock = await startMock("rest", "401");
  const badKey = await new Adapters.HttpTarget({ adapter: "rest", base: "http://127.0.0.1:" + badMock.port }).test();
  badMock.server.close();
  const deniedPerm = await (async function () {
    const m = await startMock("rest", "403");
    const t = await new Adapters.HttpTarget({ adapter: "rest", base: "http://127.0.0.1:" + m.port }).test();
    m.server.close();
    return t;
  })();
  const missing = await (async function () {
    const m = await startMock("rest", "404");
    const t = await new Adapters.HttpTarget({ adapter: "rest", base: "http://127.0.0.1:" + m.port }).test();
    m.server.close();
    return t;
  })();
  const cors = await new Adapters.HttpTarget({ adapter: "rest", base: "http://127.0.0.1:1" }, async function () { throw new Error("CORS blocked"); }).test();
  record("S-22", probe.ok && badKey.reason === "bad key" && deniedPerm.reason === "permission denied" && missing.reason === "wrong bucket or folder" && /CORS/.test(cors.reason), probe.step + " / " + badKey.reason);

  const pending = await Created.saveDeliverable({ category: "pdfs", filename: "a.pdf", content: "pdf", unreachable: true, target: "cloud-main", settings: settings, files: {} });
  const retried = await Created.retryPending(pending.line, mem, "pdf");
  record("S-23", pending.line.status === "pending-upload" && retried.ok && retried.line.status === "stored", pending.line.status);

  const priv = await Created.saveDeliverable({ category: "pdfs", filename: "p.pdf", content: "secret work", private: true, target: "cloud-main", settings: settings, files: {} });
  const localPriv = await Created.saveDeliverable({ category: "pdfs", filename: "n.pdf", content: "secret work", private: true, target: "nas-office", settings: settings, files: {} });
  const over = await Created.saveDeliverable({ category: "pdfs", filename: "o.pdf", content: "secret work", private: true, target: "cloud-main", settings: settings, override: true, files: {} });
  record("S-24", priv.line.storage.target === "internal" && /private/.test(priv.notice) && localPriv.line.storage.target === "nas-office" && over.line.override && over.line.storage.target === "cloud-main", priv.notice);

  const size = JSON.parse(require("child_process").execFileSync(process.execPath, [path.join(__dirname, "..", "scripts", "size-check.js")], { encoding: "utf8" }));
  record("S-25", size.under_5mb && "created_index_bytes" in size && "created_deliverables_bytes" in size, "size report");

  const tree = { "created/_index.jsonl": catalog, "created/pdfs/a.pdf": "HEAVY", "AGENTS.md": "a", "_secrets/.env.example": "" };
  const full = Packs.selectProfile(tree, "full");
  const backup = Packs.selectProfile(tree, "backup");
  const travel = Packs.selectProfile(tree, "for-another-ai");
  const oneBiz = Packs.selectProfile(tree, "one-business", "acme-studio");
  const sizes = Packs.profileSizes(tree, "for-another-ai");
  record("S-26", full["created/_index.jsonl"] && backup["created/_index.jsonl"] && travel["created/_index.jsonl"] && oneBiz["created/_index.jsonl"] && full["created/pdfs/a.pdf"] && !travel["created/pdfs/a.pdf"] && sizes.with_heavy >= sizes.without_heavy, "catalog in profiles");

  const leak = JSON.stringify(settings).indexOf("SECRET") === -1 && JSON.stringify(line).indexOf("SECRET") === -1 && JSON.stringify(settings).indexOf("S3_SECRET") === -1;
  record("S-27", leak, "no storage keys in settings or catalog");

  const failed = results.filter(function (r) { return !r.ok; });
  fs.writeFileSync(path.join(__dirname, "p6-last.json"), JSON.stringify({ date: new Date().toString(), results: results }, null, 2));
  if (failed.length) {
    console.error("Failed", failed.map(function (f) { return f.id + " " + f.detail; }).join("; "));
    process.exit(1);
  }
}

main().catch(function (e) { console.error(e); process.exit(1); });
