(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyAcl = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function isEvalLocked(path) {
    return /\/test_cases\.jsonl$/.test(path) || /\/grader\.md$/.test(path) || /\/calibration\.md$/.test(path) || /\/held-back\//.test(path);
  }
  function isProtected(path) {
    return path.startsWith("core/") || /\/SKILL\.md$/.test(path) || path.startsWith("_meta/") || path.startsWith("agents/") || path.startsWith("teams/") || /bindings\.json$/.test(path) || isEvalLocked(path);
  }
  function canWrite(actor, path) {
    actor = actor || "owner";
    if (actor === "owner" || actor === "app") return { ok: true };
    if (String(actor).indexOf("proposal-apply:") === 0) {
      if (isEvalLocked(path)) return { ok: false, reason: "eval-locked" };
      return { ok: true };
    }
    if (String(actor).indexOf("run:") === 0 || String(actor).indexOf("agent:") === 0) {
      if (isProtected(path) || path.startsWith("_secrets/") || path.startsWith(".cache/")) {
        return { ok: false, reason: "protected-write" };
      }
      if (path.startsWith("created/") || path.startsWith("runs/") || path.indexOf("/runs/") !== -1 || path.startsWith("_proposed/") || /lessons\.pending\.md$/.test(path)) {
        return { ok: true };
      }
      return { ok: false, reason: "protected-write" };
    }
    if (String(actor).indexOf("outside-ai:") === 0) {
      if (path.startsWith("_proposed/") || path.startsWith("created/")) return { ok: true };
      return { ok: false, reason: "protected-write" };
    }
    return { ok: false, reason: "unknown-actor" };
  }
  return { canWrite: canWrite, isProtected: isProtected, isEvalLocked: isEvalLocked };
});
