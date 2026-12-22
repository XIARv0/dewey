const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = path.resolve(__dirname, "..");
const DEWEY = path.join(ROOT, "dewey");
const SRC = path.join(ROOT, "src");

function read(p) { return fs.readFileSync(p, "utf8"); }

function walk(dir, prefix, out) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (ent) {
    const rel = prefix ? prefix + "/" + ent.name : ent.name;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (rel === ".cache" || rel === "vendor/models" || rel === "__pycache__" || rel.endsWith("/__pycache__")) return;
      walk(full, rel, out);
    } else out.push(rel.replace(/\\/g, "/"));
  });
}

function isText(rel) {
  return !/\.(wasm|png|jpg|jpeg|gif|webp|zip)$/i.test(rel);
}

const wasm = fs.readFileSync(path.join(DEWEY, "vendor", "sqlite3.wasm"));
const wasmSha = crypto.createHash("sha256").update(wasm).digest("hex");
const wasmB64 = wasm.toString("base64");

const settingsPath = path.join(DEWEY, "_meta", "settings.json");
const settings = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
settings.sqlite_wasm_sha256 = wasmSha;
settings.sqlite_wasm_version = "3.55.0";
fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + "\n");

const files = [];
walk(DEWEY, "", files);
const template = {};
files.sort().forEach(function (rel) {
  if (rel === "dewey.html" || rel === "vendor/sqlite3.wasm") return;
  if (rel.startsWith("vendor/models/")) return;
  if (!isText(rel)) return;
  template[rel] = fs.readFileSync(path.join(DEWEY, rel), "utf8");
});

const modules = [
  "names.js", "hash.js", "frontmatter.js", "chunk.js", "vectors.js",
  "search.js", "schema.js", "zip.js", "import-safety.js", "markdown.js",
  "storage.js", "db.js",
  "secrets.js", "prompt.js", "privacy.js", "decisions.js", "providers.js", "engine.js",
  "acl.js", "gate.js", "workflow.js", "swipe.js", "improve.js",
  "merge.js", "fences.js", "packs.js", "lock.js",
  "created.js", "adapters.js", "voice.js", "roster.js", "outside.js",
  "questionnaire-data.js", "questionnaire.js", "llmclient.js", "skillbuilder.js",
  "screens.js", "app.js"
].map(function (f) { return read(path.join(SRC, f)); }).join("\n");

function inline(html, token, value) {
  const i = html.indexOf(token);
  if (i < 0) throw new Error("missing token " + token);
  return html.slice(0, i) + value + html.slice(i + token.length);
}

function safeScript(js) {
  return String(js).replace(/<\/script/gi, "<\\/script");
}

let html = read(path.join(SRC, "dewey.shell.html"));
html = inline(html, "/* DEWEY_CSS */", read(path.join(SRC, "app.css")));
html = inline(html, "/* SQLITE3_JS */", safeScript(read(path.join(SRC, "sqlite3.js"))));
html = inline(html, "/* WASM_SHA */", wasmSha);
html = inline(html, "/* WASM_B64 */", wasmB64);
html = inline(html, "/* TEMPLATE_JSON */", JSON.stringify(template).replace(/</g, "\\u003c"));
html = inline(html, "/* APP_JS */", safeScript(modules));

fs.writeFileSync(path.join(DEWEY, "dewey.html"), html);
console.log("built dewey.html", html.length, "bytes; wasm", wasmSha);
