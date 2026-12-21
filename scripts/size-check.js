const fs = require("fs");
const path = require("path");

const DEWEY = path.resolve(__dirname, "..", "dewey");

function walk(dir, prefix, acc) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (ent) {
    const rel = prefix ? prefix + "/" + ent.name : ent.name;
    const full = path.join(dir, ent.name);
    if (ent.isSymbolicLink && ent.isSymbolicLink()) {
      acc.symlinks.push(rel);
      return;
    }
    if (ent.isDirectory()) {
      if (rel === ".cache" || rel === "vendor/models" || rel === "__pycache__" || rel.endsWith("/__pycache__")) return;
      walk(full, rel, acc);
    }
    else acc.files.push({ rel: rel.replace(/\\/g, "/"), size: fs.statSync(full).size });
  });
}

const acc = { files: [], symlinks: [] };
walk(DEWEY, "", acc);

const byTop = {};
let shipped = 0;
let createdDeliverables = 0;
let models = 0;
acc.files.forEach(function (f) {
  const top = f.rel.split("/")[0];
  byTop[top] = (byTop[top] || 0) + f.size;
  if (f.rel.startsWith("vendor/models/")) { models += f.size; return; }
  if (f.rel.startsWith("created/") && f.rel !== "created/CONTEXT.md" && f.rel !== "created/_index.jsonl") {
    createdDeliverables += f.size;
    return;
  }
  shipped += f.size;
});

const report = {
  shipped_bytes: shipped,
  shipped_mb: +(shipped / (1024 * 1024)).toFixed(3),
  under_5mb: shipped < 5 * 1024 * 1024,
  created_index_bytes: (acc.files.find(function (f) { return f.rel === "created/_index.jsonl"; }) || { size: 0 }).size,
  created_deliverables_bytes: createdDeliverables,
  vendor_models_bytes: models,
  by_top_level: byTop,
  symlinks: acc.symlinks
};
console.log(JSON.stringify(report, null, 2));
if (!report.under_5mb) process.exit(1);
if (acc.symlinks.length) process.exit(1);
