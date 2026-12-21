(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyMerge = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function lcsMerge(base, local, other) {
    const a = String(base).split("\n");
    const b = String(local).split("\n");
    const c = String(other).split("\n");
    if (local === other) return { ok: true, text: local };
    if (local === base) return { ok: true, text: other };
    if (other === base) return { ok: true, text: local };
    const localChanged = {};
    const otherChanged = {};
    const max = Math.max(a.length, b.length, c.length);
    for (let i = 0; i < max; i++) {
      if (b[i] !== a[i]) localChanged[i] = b[i];
      if (c[i] !== a[i]) otherChanged[i] = c[i];
    }
    const overlap = Object.keys(localChanged).some(function (i) { return otherChanged[i] != null && otherChanged[i] !== localChanged[i]; });
    if (overlap) return { ok: false };
    const out = [];
    for (let i = 0; i < max; i++) {
      if (otherChanged[i] != null) out.push(otherChanged[i] == null ? "" : otherChanged[i]);
      else if (localChanged[i] != null) out.push(localChanged[i]);
      else if (a[i] != null) out.push(a[i]);
      else if (b[i] != null) out.push(b[i]);
      else if (c[i] != null) out.push(c[i]);
    }
    return { ok: true, text: out.join("\n") };
  }

  function conflictName(path, stamp, device) {
    const m = path.match(/^(.*?)(\.[^.]+)?$/);
    return (m[1] || path) + ".conflict-" + stamp + "-" + device + (m[2] || "");
  }

  function mergeFile(opts) {
    const base = opts.base;
    const local = opts.local;
    const other = opts.other;
    if (local === other) return { action: "same", text: local };
    if (base == null) {
      if (local == null) return { action: "take-other", text: other };
      if (other == null) return { action: "keep-local", text: local };
      return { action: "keep-both", text: local, conflict: other };
    }
    if (local === base) return { action: "take-other", text: other };
    if (other === base) return { action: "keep-local", text: local };
    if (opts.binary) return { action: "keep-both", text: local, conflict: other };
    const merged = lcsMerge(base, local, other);
    if (merged.ok) return { action: "auto-merge", text: merged.text };
    return { action: "keep-both", text: local, conflict: other };
  }

  function mergeTrees(opts) {
    const base = opts.base || {};
    const local = Object.assign({}, opts.local || {});
    const other = opts.other || {};
    const report = [];
    const paths = {};
    Object.keys(base).concat(Object.keys(local), Object.keys(other)).forEach(function (p) { paths[p] = 1; });
    Object.keys(paths).forEach(function (p) {
      const b = base[p];
      const l = local[p];
      const o = other[p];
      if (l === o) return;
      if (l == null && o != null && b != null) {
        local[p] = o;
        report.push({ path: p, action: "restored", message: "restored: deleted outside Dewey" });
        return;
      }
      if (o == null && l != null && b != null) {
        report.push({ path: p, action: "other-missing-kept-local" });
        return;
      }
      const r = mergeFile({ base: b, local: l, other: o, binary: opts.binary });
      if (r.action === "take-other" || r.action === "auto-merge") local[p] = r.text;
      if (r.action === "keep-both") {
        const name = conflictName(p, opts.stamp || "20261221-000000", opts.device || "abcd1234");
        local[name] = r.conflict;
        report.push({ path: p, action: "keep-both", conflict: name });
      } else if (r.action !== "same" && r.action !== "keep-local") {
        report.push({ path: p, action: r.action });
      }
    });
    return { files: local, report: report };
  }

  function mergeEnv(localText, otherText, stamp, device) {
    const localLines = String(localText || "").split(/\r?\n/);
    const other = {};
    String(otherText || "").split(/\r?\n/).forEach(function (line) {
      const m = line.match(/^([A-Z][A-Z0-9_]{1,63})=(.*)$/);
      if (m) other[m[1]] = m[2];
    });
    const seen = {};
    const out = [];
    localLines.forEach(function (line) {
      out.push(line);
      const m = line.match(/^([A-Z][A-Z0-9_]{1,63})=(.*)$/);
      if (!m) return;
      seen[m[1]] = 1;
      if (other[m[1]] != null && other[m[1]] !== m[2]) {
        out.push("# conflict " + stamp + " " + device + ": " + m[1] + "=" + other[m[1]]);
      }
    });
    Object.keys(other).forEach(function (name) {
      if (!seen[name]) out.push(name + "=" + other[name]);
    });
    return out.join("\n");
  }

  function unionJsonl(a, b) {
    const seen = {};
    const out = [];
    String(a || "").split(/\n/).concat(String(b || "").split(/\n/)).forEach(function (line) {
      if (!line.trim() || seen[line]) return;
      seen[line] = 1;
      out.push(line);
    });
    return out.join("\n") + (out.length ? "\n" : "");
  }

  return { mergeFile: mergeFile, mergeTrees: mergeTrees, mergeEnv: mergeEnv, unionJsonl: unionJsonl, conflictName: conflictName, lcsMerge: lcsMerge };
});
