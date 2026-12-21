(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyImportSafety = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  const Names = (typeof module === "object" && module.exports) ? require("./names") : root.DeweyNames;
  const Hash = (typeof module === "object" && module.exports) ? require("./hash") : root.DeweyHash;
  const Zip = (typeof module === "object" && module.exports) ? require("./zip") : root.DeweyZip;

  const NOTE_LIMIT = 1024 * 1024;

  async function inspectEntries(entries, existingPaths) {
    const errors = [];
    const notices = [];
    const files = [];
    const seen = {};
    existingPaths = existingPaths || [];

    if (entries.length > 20000) errors.push("Archive has more than 20,000 entries.");

    let expanded = 0;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (e.isDir) continue;
      const raw = e.path;
      expanded += e.bytes.length;
      if (raw.indexOf("..") !== -1 && raw.split(/[\\/]/).indexOf("..") !== -1) {
        errors.push(raw + ": path contains .. segments");
        continue;
      }
      if (raw.startsWith("/") || raw.startsWith("\\") || /^[A-Za-z]:/.test(raw) || raw.startsWith("\\\\")) {
        errors.push(raw + ": absolute path, drive letter or UNC prefix");
        continue;
      }
      if (e.isSymlink || e.isSpecial) {
        errors.push(raw + ": symlink or special file");
        continue;
      }
      if (raw.indexOf("\\") !== -1) {
        errors.push(raw + ": backslash in path");
        continue;
      }
      const norm = Names.normalizePath(raw);
      if (norm === ".cache" || norm.startsWith(".cache/")) {
        notices.push(norm + " ignored (.cache is never imported)");
        continue;
      }
      const nameCheck = Names.checkPath(norm);
      if (!nameCheck.ok) {
        errors.push(norm + ": " + nameCheck.message + " [" + nameCheck.rule + "]");
        continue;
      }
      const key = Names.caseKey(norm);
      if (seen[key] && seen[key] !== norm) {
        errors.push(norm + ": case collision with " + seen[key]);
        continue;
      }
      seen[key] = norm;
      const collide = Names.findCaseCollision(norm, existingPaths);
      if (collide) {
        errors.push(norm + ": case collision with existing file " + collide);
        continue;
      }
      const isNote = /\.(md|txt)$/i.test(norm) && !norm.startsWith("created/");
      if (isNote && e.bytes.length > NOTE_LIMIT) {
        errors.push(norm + ": note larger than 1 MiB");
        continue;
      }
      files.push({ path: norm, bytes: e.bytes });
    }
    if (expanded > 200 * 1024 * 1024) errors.push("Archive expands to more than 200 MiB.");

    const manifestEntry = files.find(function (f) { return f.path === "_dewey-manifest.txt"; });
    if (!manifestEntry) {
      errors.push("Missing _dewey-manifest.txt");
      return { ok: false, errors: errors, notices: notices, files: [] };
    }
    let parsed;
    try {
      parsed = Zip.parseManifest(Hash.decodeUtf8(manifestEntry.bytes));
    } catch (err) {
      errors.push(String(err.message || err));
      return { ok: false, errors: errors, notices: notices, files: [] };
    }
    const bodyHash = await Hash.sha256Bytes(parsed.body);
    if (bodyHash !== parsed.manifestSha) errors.push("manifest-sha256 does not match");

    const listed = {};
    parsed.files.forEach(function (f) { listed[f.path] = f; });
    const present = {};
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (f.path === "_dewey-manifest.txt") continue;
      present[f.path] = f;
      const rec = listed[f.path];
      if (!rec) {
        errors.push(f.path + ": present but not listed in the manifest");
        continue;
      }
      const sha = await Hash.sha256Bytes(f.bytes);
      if (sha !== rec.sha256) errors.push(f.path + ": SHA-256 mismatch against the manifest");
      if (f.bytes.length !== rec.size) errors.push(f.path + ": size mismatch against the manifest");
    }
    parsed.files.forEach(function (rec) {
      if (!present[rec.path]) errors.push(rec.path + ": listed in the manifest but missing");
    });

    return {
      ok: errors.length === 0,
      errors: errors,
      notices: notices,
      files: files.filter(function (f) { return f.path !== "_dewey-manifest.txt"; }),
      manifest: parsed
    };
  }

  return { inspectEntries: inspectEntries, NOTE_LIMIT: NOTE_LIMIT };
});
