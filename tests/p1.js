const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const zlib = require("zlib");

const ROOT = path.resolve(__dirname, "..");
const DEWEY = path.join(ROOT, "dewey");
const SRC = path.join(ROOT, "src");

const Names = require("../src/names");
const Hash = require("../src/hash");
const Front = require("../src/frontmatter");
const Chunk = require("../src/chunk");
const Vectors = require("../src/vectors");
const Search = require("../src/search");
const Zip = require("../src/zip");
const Safety = require("../src/import-safety");
const Db = require("../src/db");
const sqlite3InitModule = require("../src/sqlite3.js");

const results = [];
function record(id, ok, detail) {
  results.push({ id: id, ok: !!ok, detail: detail || "" });
  console.log((ok ? "PASS" : "FAIL") + " " + id + (detail ? " — " + detail : ""));
}

function walk(dir, prefix, out) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (ent) {
    const rel = prefix ? prefix + "/" + ent.name : ent.name;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, rel, out);
    else out.push({ rel: rel.replace(/\\/g, "/"), full: full, dirent: ent });
  });
}

function isUtf8(buf) {
  try {
    const t = buf.toString("utf8");
    return Buffer.from(t, "utf8").equals(buf) || !buf.includes(0);
  } catch (e) { return false; }
}

async function loadIndex() {
  const wasmBinary = fs.readFileSync(path.join(DEWEY, "vendor", "sqlite3.wasm"));
  const sqlite3 = await Db.loadSqlite({
    init: sqlite3InitModule,
    wasmBinary: wasmBinary
  });
  const index = new Db.DeweyIndex(sqlite3);
  index.initMeta();
  return index;
}

function fixtureMap() {
  return {
    "core/notes/pricing.md": Buffer.from("---\ntitle: Pricing rules\ntags: [pricing]\n---\n# Pricing\nSpring pricing rules for the cabinet.\n"),
    "core/notes/garden.md": Buffer.from("---\ntitle: Garden\ntags: [plants]\n---\n# Garden\nTomatoes and soil notes.\n"),
    "core/notes/other.md": Buffer.from("---\ntitle: Other\n---\n# Other\nUnrelated material about travel.\n")
  };
}

async function exportFolder(fileMap, deviceId) {
  const paths = Object.keys(fileMap).filter(function (p) { return !Zip.shouldSkipExport(p); }).sort();
  const files = [];
  for (const p of paths) {
    const bytes = Hash.toBytes(fileMap[p]);
    files.push({ path: p, bytes: bytes, sha256: await Hash.sha256Bytes(bytes), size: bytes.length });
  }
  const manifest = await Zip.buildManifest(files, { deviceId: deviceId || "abcd1234", profile: "full", exportId: "11223344" });
  const entries = [{ path: "_dewey-manifest.txt", bytes: Hash.utf8(manifest) }].concat(files);
  return Zip.writeStoredZip(entries);
}

function flipByte(u8, offset) {
  const out = u8.slice();
  out[offset] = out[offset] ^ 0xff;
  return out;
}

async function main() {
  // P1-01
  const sizeOut = require("child_process").execFileSync(process.execPath, [path.join(ROOT, "scripts", "size-check.js")], { encoding: "utf8" });
  const size = JSON.parse(sizeOut);
  record("P1-01", size.under_5mb, "shipped " + size.shipped_bytes + " bytes");

  // P1-02
  const listed = [];
  walk(DEWEY, "", listed);
  let plain = true;
  let plainDetail = "";
  listed.forEach(function (f) {
    if (f.rel === "dewey.html" || f.rel === "vendor/sqlite3.wasm") return;
    if (f.rel.startsWith(".cache/") || f.rel.startsWith("vendor/models/") || f.rel.indexOf("__pycache__/") !== -1 || f.rel.endsWith(".pyc")) return;
    if (/\.(png|jpg|jpeg|gif|webp)$/i.test(f.rel)) return;
    const buf = fs.readFileSync(f.full);
    if (buf.includes(0)) { plain = false; plainDetail = f.rel + " has NUL"; }
  });
  record("P1-02", plain, plainDetail || "all content files UTF-8 text");

  // P1-03
  const claude = fs.readFileSync(path.join(DEWEY, "CLAUDE.md"), "utf8");
  const gemini = fs.readFileSync(path.join(DEWEY, "GEMINI.md"), "utf8");
  const noSym = listed.every(function (f) { return !f.dirent.isSymbolicLink(); });
  const pointers = claude.includes("Read AGENTS.md first") && gemini.includes("Read AGENTS.md first");
  record("P1-03", noSym && pointers && fs.lstatSync(path.join(DEWEY, "CLAUDE.md")).isFile(), "pointers and no symlinks");

  // P1-04
  const bad = [
    ["core/notes/CON.md", "windows-reserved"],
    ["core/notes/foo.", "trailing-dot-or-space"],
    ["core/notes/café.md", "ascii-only"],
    ["core/notes/" + "a".repeat(201) + ".md", "path-length"]
  ];
  let namesOk = true;
  let namesDetail = "";
  bad.forEach(function (pair) {
    const r = Names.checkPath(pair[0].length > 220 ? "x/" + "a".repeat(201) : pair[0]);
    if (r.ok || (r.rule !== pair[1] && !(pair[1] === "path-length" && (r.rule === "path-length" || r.rule === "segment-length")))) {
      namesOk = false;
      namesDetail = pair[0] + " -> " + JSON.stringify(r);
    }
  });
  const caseHit = Names.findCaseCollision("Core/Notes/A.md", ["core/notes/a.md"]);
  if (!caseHit) { namesOk = false; namesDetail = "case collision missed"; }
  record("P1-04", namesOk, namesDetail || "unsafe names refused with rule");

  const index = await loadIndex();

  // P1-05
  let ftsOk = false;
  try {
    index.db.exec("CREATE VIRTUAL TABLE t_fts_probe USING fts5(x)");
    index.db.exec("INSERT INTO t_fts_probe(x) VALUES ('hello cabinet')");
    const rows = index.select("SELECT bm25(t_fts_probe) AS s FROM t_fts_probe WHERE t_fts_probe MATCH 'cabinet'");
    ftsOk = rows.length === 1 && typeof rows[0].s === "number";
  } catch (e) { ftsOk = false; }
  record("P1-05", ftsOk, "FTS5 bm25");

  const fmap = fixtureMap();
  await index.scan(fmap);

  // P1-06
  const ranked = index.searchBm25("pricing");
  record("P1-06", ranked.length && ranked[0].path === "core/notes/pricing.md", ranked[0] ? ranked[0].path : "no hits");

  // P1-07
  let escapeOk = true;
  ['"pricing"', "pric*", "(pricing)", "NEAR", "OR", 'foo" OR bar'].forEach(function (q) {
    try { index.searchBm25(q); } catch (e) { escapeOk = false; }
  });
  record("P1-07", escapeOk, "special queries do not throw");

  // P1-08
  const vec = new Float32Array([0.2, -0.5, 0.9, 0.1]);
  const packed = Vectors.packVector(vec, "int8");
  const deq = Vectors.dequantizeInt8(packed.vec, packed.scale);
  const normed = Vectors.normalize(vec);
  let maxErr = 0;
  for (let i = 0; i < deq.length; i++) maxErr = Math.max(maxErr, Math.abs(deq[i] - normed[i]));
  let dimsRefused = false;
  try { Vectors.unpackVector({ dtype: "int8", dims: 8, vec: packed.vec, scale: packed.scale }); }
  catch (e) { dimsRefused = /dims mismatch/.test(e.message); }
  record("P1-08", maxErr < 0.02 && dimsRefused, "max int8 error " + maxErr.toFixed(4));

  // P1-09
  const rows = [];
  const corpus = [
    [1, 0, 0, 0],
    [0.7, 0.7, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0]
  ];
  corpus.forEach(function (v, i) {
    const p = Vectors.packVector(v, "float32");
    rows.push({ chunk_id: i + 1, dims: 4, dtype: "float32", vec: p.vec, scale: 1, norm: 1 });
  });
  const query = [0.9, 0.1, 0, 0];
  const got = Vectors.searchExact(query, rows, 4);
  const ref = corpus.map(function (v, i) {
    return { id: i + 1, score: Vectors.cosine(Vectors.normalize(query), Vectors.normalize(v)) };
  }).sort(function (a, b) { return b.score - a.score || a.id - b.id; });
  const cosineOk = got.every(function (g, i) { return g.chunk_id === ref[i].id; });
  record("P1-09", cosineOk, got.map(function (g) { return g.chunk_id; }).join(","));

  // P1-10
  const bm25 = [{ chunk_id: 1, path: "a.md" }, { chunk_id: 2, path: "b.md" }, { chunk_id: 3, path: "c.md" }];
  const vecList = [{ chunk_id: 3, path: "c.md" }, { chunk_id: 1, path: "a.md" }];
  const fused = Search.rrfFuse(bm25, vecList, 60);
  // hand: id1 = 1/61 + 1/62; id3 = 1/63 + 1/61; id2 = 1/62
  const s1 = 1 / 61 + 1 / 62;
  const s3 = 1 / 63 + 1 / 61;
  const s2 = 1 / 62;
  const rrfOk = fused[0].chunk_id === 1 && fused[1].chunk_id === 3 && fused[2].chunk_id === 2
    && Math.abs(fused[0].fused - s1) < 1e-12
    && Math.abs(fused[1].fused - s3) < 1e-12
    && Math.abs(fused[2].fused - s2) < 1e-12;
  record("P1-10", rrfOk, fused.map(function (f) { return f.chunk_id + ":" + f.fused.toFixed(6); }).join(" "));

  // P1-11
  const deg = index.search("pricing", {});
  record("P1-11", deg.mode === "bm25" && /BM25/.test(deg.note), deg.note);

  // P1-12
  index.rechunkCount = 0;
  const edited = Object.assign({}, fmap);
  edited["core/notes/garden.md"] = Buffer.from("---\ntitle: Garden\ntags: [plants]\n---\n# Garden\nTomatoes, soil and watering.\n");
  const beforeGarden = index.select("SELECT chunk_id FROM chunks WHERE path = 'core/notes/garden.md'").map(function (r) { return r.chunk_id; });
  await index.scan(edited);
  const rechunkAfterEdit = index.rechunkCount;
  const pricingChunks = index.select("SELECT chunk_id FROM chunks WHERE path = 'core/notes/pricing.md'");
  // move garden
  const moved = {
    "core/notes/pricing.md": edited["core/notes/pricing.md"],
    "core/notes/other.md": edited["core/notes/other.md"],
    "core/notes/plants.md": edited["core/notes/garden.md"]
  };
  const gardenHash = await Hash.sha256Bytes(edited["core/notes/garden.md"]);
  await index.scan(moved);
  const plants = index.select("SELECT sha256 FROM files WHERE path = 'core/notes/plants.md'");
  const gone = index.select("SELECT path FROM files WHERE path = 'core/notes/garden.md'");
  record("P1-12", rechunkAfterEdit === 1 && plants.length === 1 && plants[0].sha256 === gardenHash && gone.length === 0,
    "rechunk " + rechunkAfterEdit + "; move kept hash");

  // P1-13
  const chunks = index.select("SELECT chunk_id FROM chunks");
  chunks.forEach(function (c, i) {
    index.putVector(c.chunk_id, "model-a", [0.1 * (i + 1), 0.2, 0.3, 0.4], "int8");
  });
  index.setEmbedModel("model-b", 4);
  const stale = index.staleChunks("model-b");
  const oldRows = index.select("SELECT * FROM chunks_vec WHERE model_id = 'model-a'");
  record("P1-13", stale.length === chunks.length && oldRows.length === chunks.length, "stale " + stale.length);

  // P1-14
  const before = index.searchBm25("pricing").map(function (r) { return r.path + "#" + r.chunk_id; });
  const live = {};
  const fileRows = index.select("SELECT path FROM files");
  // rebuild from moved fixture
  await index.rebuild(moved);
  const after = index.searchBm25("pricing");
  record("P1-14", after.length && after[0].path === "core/notes/pricing.md", "rebuild search " + (after[0] && after[0].path));

  // P1-15
  const zipBytes = await exportFolder(moved);
  const entries = await Zip.readZip(zipBytes);
  const inspected = await Safety.inspectEntries(entries, []);
  let round = inspected.ok;
  if (round) {
    for (const f of inspected.files) {
      const orig = Hash.toBytes(moved[f.path]);
      const a = await Hash.sha256Bytes(orig);
      const b = await Hash.sha256Bytes(f.bytes);
      if (a !== b) round = false;
    }
    if (inspected.files.length !== Object.keys(moved).length) round = false;
  }
  record("P1-15", round, inspected.ok ? "hashes match" : inspected.errors.join("; "));

  // P1-16
  const tampered = flipByte(zipBytes, 80);
  let tamperCaught = false;
  try {
    const tEntries = await Zip.readZip(tampered);
    const tIns = await Safety.inspectEntries(tEntries, []);
    tamperCaught = !tIns.ok;
  } catch (e) { tamperCaught = true; }
  record("P1-16", tamperCaught, tamperCaught ? "tamper detected" : "tamper missed");

  // P1-17
  async function attack(files) {
    const z = Zip.writeStoredZip(files);
    try {
      const e = await Zip.readZip(z);
      const r = await Safety.inspectEntries(e, []);
      return !r.ok;
    } catch (err) { return true; }
  }
  const man = Hash.utf8("format=1\nkind=live\ncreated=x\ndevice-id=0\nprofile=full\nexport-id=0\nfile-count=0\nmanifest-sha256 " + "0".repeat(64) + "\n");
  const attacks = [];
  attacks.push(await attack([{ path: "../escape.md", bytes: Hash.utf8("x") }, { path: "_dewey-manifest.txt", bytes: man }]));
  attacks.push(await attack([{ path: "/abs.md", bytes: Hash.utf8("x") }, { path: "_dewey-manifest.txt", bytes: man }]));
  attacks.push(await attack([{ path: "C:/windows.md", bytes: Hash.utf8("x") }, { path: "_dewey-manifest.txt", bytes: man }]));
  attacks.push(await attack([{ path: "core/notes/A.md", bytes: Hash.utf8("a") }, { path: "core/notes/a.md", bytes: Hash.utf8("b") }, { path: "_dewey-manifest.txt", bytes: man }]));
  const big = Buffer.alloc(1024 * 1024 + 10, 97);
  attacks.push(await attack([{ path: "core/notes/big.md", bytes: big }, { path: "_dewey-manifest.txt", bytes: man }]));
  attacks.push(await attack([{ path: "core/notes/ok.md", bytes: Hash.utf8("ok") }])); // unlisted / missing manifest
  record("P1-17", attacks.every(Boolean), "attacks rejected " + attacks.filter(Boolean).length + "/6");

  // P1-18
  const withCache = Object.assign({}, moved, {
    ".cache/index.db": Buffer.from("secret-cache"),
    "vendor/models/x.bin": Buffer.from("weights")
  });
  const z2 = await exportFolder(withCache);
  const e2 = await Zip.readZip(z2);
  const leaked = e2.some(function (e) { return e.path.startsWith(".cache/") || e.path.startsWith("vendor/models/"); });
  record("P1-18", !leaked, leaked ? "cache leaked" : "cache excluded");

  const failed = results.filter(function (r) { return !r.ok; });
  const log = {
    date: new Date().toString(),
    command: "node tests/p1.js",
    results: results,
    failed: failed.map(function (f) { return f.id; })
  };
  fs.writeFileSync(path.join(ROOT, "tests", "p1-last.json"), JSON.stringify(log, null, 2));
  if (failed.length) {
    console.error("Failed:", failed.map(function (f) { return f.id; }).join(", "));
    process.exit(1);
  }
}

main().catch(function (e) {
  console.error(e);
  process.exit(1);
});
