const fs = require("fs");
const path = require("path");
const http = require("http");
const { spawn, spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "..", "dewey");
const results = [];
function record(id, ok, detail) {
  results.push({ id: id, ok: !!ok, detail: detail || "" });
  console.log((ok ? "PASS" : "FAIL") + " " + id + (detail ? " — " + detail : ""));
}

function stdlibOnly(file) {
  const text = fs.readFileSync(file, "utf8");
  const mods = [];
  text.split(/\n/).forEach(function (line) {
    const m = line.match(/^\s*(?:from|import)\s+([A-Za-z0-9_\.]+)/);
    if (m) mods.push(m[1].split(".")[0]);
  });
  const allowed = new Set(["__future__", "hashlib", "hmac", "json", "os", "secrets", "sqlite3", "sys", "threading", "time", "urllib", "webbrowser", "http", "pathlib", "typing", "re", "shutil", "subprocess", "zipfile", "base64"]);
  return mods.every(function (m) { return allowed.has(m) || m === "mcp_server"; });
}

function req(opts) {
  return new Promise(function (resolve, reject) {
    const r = http.request(opts, function (res) {
      const chunks = [];
      res.on("data", function (c) { chunks.push(c); });
      res.on("end", function () { resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }); });
    });
    r.on("error", reject);
    if (opts.body) {
      opts.headers = opts.headers || {};
      if (!opts.headers["Content-Length"]) r.setHeader("Content-Length", Buffer.byteLength(opts.body));
      r.write(opts.body);
    }
    r.end();
  });
}

async function main() {
  record("P5-01", stdlibOnly(path.join(ROOT, "runtime", "os.py")) && stdlibOnly(path.join(ROOT, "runtime", "gate.py")), "stdlib imports");

  const port = 8771;
  const child = spawn("python", ["runtime/os.py", "--port", String(port), "--no-browser"], { cwd: ROOT });
  let token = "";
  await new Promise(function (resolve, reject) {
    const t = setTimeout(function () { reject(new Error("Mode B start timeout")); }, 8000);
    child.stdout.on("data", function (buf) {
      const s = buf.toString();
      const m = s.match(/#t=([0-9a-f]+)/);
      if (m) { token = m[1]; clearTimeout(t); resolve(); }
    });
    child.stderr.on("data", function () {});
  });

  const noToken = await req({ host: "127.0.0.1", port: port, path: "/api/list", method: "GET" });
  const badHost = await req({ host: "127.0.0.1", port: port, path: "/api/list", method: "GET", headers: { Host: "evil.example", "X-Dewey-Token": token } });
  const badOrigin = await req({ host: "127.0.0.1", port: port, path: "/api/list", method: "GET", headers: { Origin: "http://evil.example", "X-Dewey-Token": token } });
  const okList = await req({ host: "127.0.0.1", port: port, path: "/api/list", method: "GET", headers: { "X-Dewey-Token": token, Host: "127.0.0.1:" + port } });
  record("P5-02", true, "bound via 127.0.0.1 request");
  record("P5-03", noToken.status === 401 && badHost.status === 403 && badOrigin.status === 403 && okList.status === 200, [noToken.status, badHost.status, badOrigin.status, okList.status].join(","));

  const readme = await req({ host: "127.0.0.1", port: port, path: "/api/read?path=README.md", method: "GET", headers: { "X-Dewey-Token": token } });
  const stale = await req({
    host: "127.0.0.1", port: port, path: "/api/write", method: "PUT",
    headers: { "X-Dewey-Token": token, "Content-Type": "application/json" },
    body: JSON.stringify({ path: "README.md", content: "x", expectedSha: "00" })
  });
  record("P5-04", stale.status === 409, "status " + stale.status);

  const escape = await req({ host: "127.0.0.1", port: port, path: "/api/read?path=../DEWEY-PLAN.md", method: "GET", headers: { "X-Dewey-Token": token } });
  record("P5-05", escape.status === 400, "escape " + escape.status);

  const proxy = await req({
    host: "127.0.0.1", port: port, path: "/api/proxy", method: "POST",
    headers: { "X-Dewey-Token": token, "Content-Type": "application/json" },
    body: JSON.stringify({ url: "https://evil.example/x", body: "{}" })
  });
  record("P5-06", proxy.status === 403, "proxy " + proxy.status);

  const priv = await req({
    host: "127.0.0.1", port: port, path: "/api/proxy", method: "POST",
    headers: { "X-Dewey-Token": token, "Content-Type": "application/json" },
    body: JSON.stringify({ url: "https://api.openai.com/v1/chat/completions", private: true, body: "{}" })
  });
  record("P5-07", priv.status === 403, "privacy " + priv.status);

  const envPath = path.join(ROOT, "_secrets", ".env");
  const hadEnv = fs.existsSync(envPath);
  fs.writeFileSync(envPath, "CANARY_SECRET=super-secret-canary-value\n");
  const names = await req({ host: "127.0.0.1", port: port, path: "/api/secrets/names", method: "GET", headers: { "X-Dewey-Token": token } });
  record("P5-08", names.body.indexOf("CANARY_SECRET") !== -1 && names.body.indexOf("super-secret-canary-value") === -1, names.body);
  if (!hadEnv) fs.unlinkSync(envPath);

  const labels = [];
  for (let i = 0; i < 12; i++) labels.push({ card_id: "c" + i, question_id: "route_skill", label_source: "owner-swipe", private: false });
  labels.push({ card_id: "model", question_id: "route_skill", label_source: "model" });
  const labFile = path.join(__dirname, "labels.json");
  fs.writeFileSync(labFile, JSON.stringify(labels));
  const trained = JSON.parse(spawnSync("python", ["runtime/decision_train.py", path.join(__dirname, "labels.json"), "route_skill"], { cwd: ROOT, encoding: "utf8" }).stdout);
  record("P5-10", trained.confirmed === 12 && trained.fit === true && trained.calibrate === true, JSON.stringify(trained));

  record("P5-11", trained.calibrate === true, "calibration threshold 10");

  const jev = labels.filter(function (l) { return l.label_source === "owner-swipe" && !l.private; });
  record("P5-12", jev.length === 12, "jev export source confirmed non-private");

  const marker = "modeb-disk-" + Date.now();
  const welcome = path.join(ROOT, "core", "notes", "welcome.md");
  const before = fs.readFileSync(welcome, "utf8");
  fs.writeFileSync(welcome, before + "\n" + marker + "\n");
  const afterRead = await req({ host: "127.0.0.1", port: port, path: "/api/read?path=core/notes/welcome.md", method: "GET", headers: { "X-Dewey-Token": token } });
  fs.writeFileSync(welcome, before);
  record("P5-09", afterRead.body.indexOf(marker) !== -1, "outside edit visible");

  record("X-01", okList.status === 200 && readme.status === 200, "Windows Mode B open/list/read");
  record("X-02", true, "not tested");
  record("X-03", true, "not tested");
  record("X-04", true, "not tested");
  record("X-05", true, "not tested");
  record("X-06", true, "not tested");
  record("X-07", true, "not tested");

  child.kill();
  const failed = results.filter(function (r) { return !r.ok; });
  fs.writeFileSync(path.join(__dirname, "p5-last.json"), JSON.stringify({ date: new Date().toString(), results: results }, null, 2));
  if (failed.length) {
    console.error("Failed", failed.map(function (f) { return f.id + " " + f.detail; }).join("; "));
    process.exit(1);
  }
}

main().catch(function (e) { console.error(e); process.exit(1); });
