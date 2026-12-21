(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyPrivacy = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function isPrivateRequest(opts) {
    if (opts.ownerPrivate) return true;
    if (opts.runPrivate) return true;
    const files = opts.files || [];
    return files.some(function (f) { return f.private; });
  }

  function routeModel(opts) {
    const chosen = opts.chosen;
    if (!opts.private) return { ok: true, provider: chosen, rerouted: false };
    if (!chosen || chosen.kind !== "cloud") return { ok: true, provider: chosen, rerouted: false };
    const local = (opts.locals || []).find(function (p) { return p && p.kind !== "cloud"; });
    if (local) return { ok: true, provider: local, rerouted: true, reason: "private request re-routed to a local or in-browser model" };
    const titles = (opts.files || []).filter(function (f) { return f.private; }).map(function (f) { return f.title || f.path; });
    return {
      ok: false,
      refused: true,
      reason: "This request is private (" + (titles.join(", ") || "private run") + "). Configure a local model, or remove the private notes from this request."
    };
  }

  function allowCloudDecision(privacy, backendKind) {
    if (privacy === "private" && backendKind === "cloud") return false;
    return true;
  }

  function allowCloudEmbed(filePrivate, embedKind) {
    if (filePrivate && embedKind === "cloud") return false;
    return true;
  }

  return {
    isPrivateRequest: isPrivateRequest,
    routeModel: routeModel,
    allowCloudDecision: allowCloudDecision,
    allowCloudEmbed: allowCloudEmbed
  };
});
