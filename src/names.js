(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyNames = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const RESERVED = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)/i;
  const SEGMENT_OK = /^[A-Za-z0-9._-]+$/;

  function fail(rule, message) {
    return { ok: false, rule: rule, message: message };
  }

  function checkSegment(seg, index) {
    if (!seg) return fail("empty-segment", "A path segment is empty.");
    if (seg.startsWith(" ")) return fail("leading-space", "A name cannot start with a space.");
    if (seg.endsWith(" ") || seg.endsWith(".")) {
      return fail("trailing-dot-or-space", "A name cannot end with a dot or a space.");
    }
    if (seg.length > 100) return fail("segment-length", "Each name must be at most 100 characters.");
    if (/[<>:"/\\|?*\u0000-\u001f]/.test(seg)) {
      return fail("reserved-characters", "A name cannot contain < > : \" / \\ | ? * or control characters.");
    }
    if (!SEGMENT_OK.test(seg)) {
      return fail("ascii-only", "Names may use only a-z, 0-9, dot, underscore and hyphen.");
    }
    const stem = seg.split(".")[0];
    if (RESERVED.test(stem) || RESERVED.test(seg)) {
      return fail("windows-reserved", "Windows reserved names such as CON, PRN, AUX, NUL, COM1 and LPT1 are not allowed.");
    }
    return { ok: true };
  }

  function normalizePath(path) {
    return String(path || "").replace(/\\/g, "/").replace(/^\/+/, "");
  }

  function checkPath(path) {
    const raw = String(path || "");
    if (!raw) return fail("empty-path", "The path is empty.");
    if (raw.startsWith("/") || raw.startsWith("\\") || /^[A-Za-z]:/.test(raw) || raw.startsWith("\\\\")) {
      return fail("absolute-path", "Absolute paths and drive letters are not allowed.");
    }
    if (raw.indexOf("\\") !== -1) return fail("backslash", "Paths must use / separators, not backslashes.");
    if (/[\u0000-\u001f]/.test(raw)) return fail("control-characters", "Control characters are not allowed in paths.");
    const parts = raw.split("/");
    if (parts.some(function (p) { return p === ".." || p === "."; })) {
      return fail("dot-segment", "Path segments . and .. are not allowed.");
    }
    if (raw.length > 200) return fail("path-length", "The relative path must be at most 200 characters.");
    for (let i = 0; i < parts.length; i++) {
      const r = checkSegment(parts[i], i);
      if (!r.ok) return r;
    }
    return { ok: true, path: raw };
  }

  function slugify(name) {
    let s = String(name || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^[-.]+|[-.]+$/g, "");
    if (!s) s = "untitled";
    if (s.length > 100) s = s.slice(0, 100).replace(/[-.]+$/g, "") || "untitled";
    const stem = s.split(".")[0];
    if (RESERVED.test(stem)) s = "n-" + s;
    return s;
  }

  function caseKey(path) {
    return normalizePath(path).toLowerCase();
  }

  function findCaseCollision(path, existingPaths) {
    const key = caseKey(path);
    for (let i = 0; i < existingPaths.length; i++) {
      const other = existingPaths[i];
      if (other !== path && caseKey(other) === key) return other;
    }
    return null;
  }

  function findFolderCaseCollision(path, existingPaths) {
    const parts = normalizePath(path).split("/");
    const folders = {};
    existingPaths.forEach(function (p) {
      const segs = normalizePath(p).split("/");
      let acc = "";
      for (let i = 0; i < segs.length - 1; i++) {
        acc = acc ? acc + "/" + segs[i] : segs[i];
        folders[acc.toLowerCase()] = acc;
      }
    });
    let acc = "";
    for (let i = 0; i < parts.length - 1; i++) {
      acc = acc ? acc + "/" + parts[i] : parts[i];
      const hit = folders[acc.toLowerCase()];
      if (hit && hit !== acc) return hit;
    }
    return null;
  }

  return {
    checkPath: checkPath,
    checkSegment: checkSegment,
    slugify: slugify,
    normalizePath: normalizePath,
    caseKey: caseKey,
    findCaseCollision: findCaseCollision,
    findFolderCaseCollision: findFolderCaseCollision
  };
});
