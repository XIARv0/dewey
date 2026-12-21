(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyPacks = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  const Front = (typeof module === "object" && module.exports) ? require("./frontmatter") : root.DeweyFrontmatter;
  const Secrets = (typeof module === "object" && module.exports) ? require("./secrets") : root.DeweySecrets;
  const Zip = (typeof module === "object" && module.exports) ? require("./zip") : root.DeweyZip;

  function isPrivate(path, text) {
    if (!/\.md$/i.test(path)) return false;
    return Front.split(text).frontmatter.private === true;
  }

  function matchGlob(path, glob) {
    if (glob === "**") return true;
    const esc = glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, ":::").replace(/\*/g, "[^/]*").replace(/:::/g, ".*");
    return new RegExp("^" + esc + "$").test(path);
  }

  function isHeavyCreated(path) {
    if (!path.startsWith("created/")) return false;
    if (path === "created/_index.jsonl" || path === "created/CONTEXT.md") return false;
    if (path.startsWith("created/notes/") && /\.md$/i.test(path)) return false;
    return /\.(pdf|png|jpg|jpeg|gif|webp|mp3|wav|mp4|webm|zip|bin)$/i.test(path) || path.startsWith("created/pdfs/") || path.startsWith("created/images/") || path.startsWith("created/audio/") || path.startsWith("created/video/");
  }

  function selectProfile(files, profile, business, opts) {
    opts = opts || {};
    const includeHeavy = opts.includeHeavy != null ? opts.includeHeavy : (profile === "full" || profile === "backup");
    const out = {};
    Object.keys(files).forEach(function (p) {
      if (Zip.shouldSkipExport(p)) return;
      if (!includeHeavy && isHeavyCreated(p)) return;
      if (profile === "blank-template") {
        if (p === "_secrets/.env") return;
        out[p] = files[p];
        return;
      }
      if (profile !== "backup" && isPrivate(p, files[p])) return;
      if (profile === "for-another-ai") {
        const ok = /^(AGENTS\.md|CLAUDE\.md|GEMINI\.md|core\/soul\.md)$/.test(p)
          || p.startsWith("core/business/") || p.startsWith("core/notes/")
          || /skills\/[^/]+\/SKILL\.md$/.test(p) || /skills\/[^/]+\/lessons\.md$/.test(p)
          || p.startsWith("agents/") || p.startsWith("teams/")
          || p === "created/_index.jsonl" || p.startsWith("_secrets/");
        if (!ok) return;
      }
      if (profile === "one-business") {
        if (p.startsWith("core/business/") && business && p.split("/")[2] !== business && p !== "core/business/CONTEXT.md") return;
        const b = Front.split(files[p] || "").frontmatter.business;
        if (b && business && b !== business) return;
      }
      if (profile === "full" || profile === "backup" || profile === "for-another-ai" || profile === "one-business") out[p] = files[p];
    });
    if (profile !== "blank-template" && files["created/_index.jsonl"] != null) out["created/_index.jsonl"] = files["created/_index.jsonl"];
    if (profile !== "blank-template" && files["_secrets/.env"] != null) out["_secrets/.env"] = files["_secrets/.env"];
    if (profile === "blank-template" && files["_secrets/.env.example"] != null) out["_secrets/.env.example"] = files["_secrets/.env.example"];
    return out;
  }

  function exportScan(files) {
    const hits = [];
    Object.keys(files).forEach(function (p) {
      if (p === "_secrets/.env") return;
      Secrets.scan(files[p]).forEach(function (h) { hits.push({ path: p, line: h.line, masked: h.masked }); });
    });
    return hits;
  }

  function bringBack(live, pack) {
    const proposals = [];
    Object.keys(pack).forEach(function (p) {
      if (p === "_dewey-manifest.txt") return;
      if (live[p] == null) proposals.push({ kind: "travel-pack", target: p, action: "add" });
      else if (live[p] !== pack[p]) proposals.push({ kind: "travel-pack", target: p, action: "edit" });
    });
    return proposals;
  }

  function profileSizes(files, profile, business) {
    const withHeavy = selectProfile(files, profile, business, { includeHeavy: true });
    const without = selectProfile(files, profile, business, { includeHeavy: false });
    function size(map) {
      return Object.keys(map).reduce(function (n, p) { return n + String(map[p] || "").length; }, 0);
    }
    return { with_heavy: size(withHeavy), without_heavy: size(without) };
  }

  return { selectProfile: selectProfile, exportScan: exportScan, bringBack: bringBack, isPrivate: isPrivate, isHeavyCreated: isHeavyCreated, profileSizes: profileSizes };
});
