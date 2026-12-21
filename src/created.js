(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyCreated = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  const Hash = (typeof module === "object" && module.exports) ? require("./hash") : root.DeweyHash;
  const Secrets = (typeof module === "object" && module.exports) ? require("./secrets") : root.DeweySecrets;
  const Fences = (typeof module === "object" && module.exports) ? require("./fences") : root.DeweyFences;
  const Acl = (typeof module === "object" && module.exports) ? require("./acl") : root.DeweyAcl;
  const Merge = (typeof module === "object" && module.exports) ? require("./merge") : root.DeweyMerge;
  const Names = (typeof module === "object" && module.exports) ? require("./names") : root.DeweyNames;

  function parseCatalog(text) {
    const latest = {};
    String(text || "").split(/\n/).forEach(function (line) {
      if (!line.trim()) return;
      const obj = JSON.parse(line);
      latest[obj.id] = obj;
    });
    return latest;
  }

  function catalogLines(text) {
    return String(text || "").split(/\n/).filter(function (l) { return l.trim(); });
  }

  function lastLinesById(text) {
    const last = {};
    catalogLines(text).forEach(function (line) {
      const obj = JSON.parse(line);
      last[obj.id] = line;
    });
    return last;
  }

  function catalogNeedsEye(a, b) {
    const la = lastLinesById(a);
    const lb = lastLinesById(b);
    const ids = {};
    Object.keys(la).forEach(function (id) { ids[id] = 1; });
    Object.keys(lb).forEach(function (id) { ids[id] = 1; });
    return Object.keys(ids).filter(function (id) {
      return la[id] && lb[id] && la[id] !== lb[id];
    }).map(function (id) {
      return { id: id, local: la[id], other: lb[id], tray: "Needs your eye" };
    });
  }

  function routeTarget(settings, category, businessBindings) {
    const storage = (settings && settings.storage) || { default_target: "internal", category_targets: {} };
    if (businessBindings && businessBindings.storage && businessBindings.storage.category_targets && businessBindings.storage.category_targets[category]) {
      return businessBindings.storage.category_targets[category];
    }
    return (storage.category_targets && storage.category_targets[category]) || storage.default_target || "internal";
  }

  function targetMeta(settings, targetId) {
    const targets = ((settings && settings.storage && settings.storage.targets) || []);
    return targets.find(function (t) { return t.id === targetId; }) || { id: targetId, type: targetId === "internal" ? "internal" : "external-cloud" };
  }

  function safeCreatedPath(category, filename) {
    const rel = "created/" + category + "/" + filename;
    const check = Names.checkPath(rel);
    if (!check.ok) return { ok: false, reason: check.message };
    if (rel.indexOf("..") !== -1 || !rel.startsWith("created/")) return { ok: false, reason: "path escapes created/" };
    return { ok: true, path: rel };
  }

  async function saveDeliverable(opts) {
    const actor = opts.actor || "owner";
    const category = opts.category || "notes";
    let name = opts.filename;
    const safe = safeCreatedPath(category, name);
    if (!safe.ok) return { ok: false, reason: safe.reason };
    let rel = safe.path;
    const acl = Acl.canWrite(actor, rel);
    if (!acl.ok) return { ok: false, reason: acl.reason, audit: { actor: actor, action: "refused", path: rel } };
    if (opts.allowedCategories && opts.allowedCategories.indexOf("*") === -1 && opts.allowedCategories.indexOf(category) === -1) {
      return { ok: false, reason: "category not allowed" };
    }
    if (Secrets.scan(opts.content || "").length) return { ok: false, reason: "secret-scan" };
    if (opts.fence) {
      const hits = Fences.findTerms(opts.content || "", opts.fence);
      if (hits.length) return { ok: false, reason: "fence", terms: hits };
    }
    const existing = opts.files || {};
    let supersedes = null;
    if (existing[rel] != null && !opts.replace) {
      const stem = name.replace(/(\.[^.]+)$/, "");
      const ext = (name.match(/(\.[^.]+)$/) || ["", ""])[0];
      name = stem + "-2" + ext;
      rel = "created/" + category + "/" + name;
      supersedes = opts.existingId || null;
    }
    const bytes = opts.content;
    const sha = await Hash.sha256Bytes(bytes);
    const settings = opts.settings || {};
    let targetId = opts.target || routeTarget(settings, category, opts.bindings);
    const meta = targetMeta(settings, targetId);
    let notice = "";
    let override = null;
    if (opts.private && meta.type === "external-cloud" && !opts.override) {
      notice = "This item is private, so it was kept inside Dewey instead of being uploaded to " + targetId + ".";
      targetId = "internal";
    } else if (opts.private && meta.type === "external-cloud" && opts.override) {
      override = { item: true, at: new Date().toISOString() };
    }
    const used = targetMeta(settings, targetId);
    const unreachable = !!opts.unreachable;
    const status = unreachable ? "pending-upload" : (opts.pending ? "pending-upload" : "stored");
    const location = targetId === "internal" || status === "pending-upload" ? rel : ((opts.bindings && opts.bindings.storage && opts.bindings.storage.prefix) || "") + category + "/" + name;
    const line = {
      schema: 1,
      id: opts.id || ("c_" + Hash.randomHex(4)),
      created: new Date().toISOString(),
      title: opts.title || name,
      category: category,
      kind: opts.kind || "file",
      business: opts.business || null,
      tags: opts.tags || [],
      summary: opts.private ? "private item" : (opts.summary || ""),
      run_id: opts.run_id || null,
      skill: opts.skill || null,
      agent: opts.agent || null,
      sha256: sha,
      size: typeof bytes === "string" ? bytes.length : bytes.length,
      media_type: opts.media_type || "text/plain",
      private: !!opts.private,
      storage: {
        target: status === "pending-upload" ? "internal" : targetId,
        type: status === "pending-upload" ? "internal" : (used.type || "internal"),
        location: location
      },
      local_path: (targetId === "internal" || status === "pending-upload" || (settings.storage && settings.storage.keep_internal_copy)) ? rel : null,
      status: status,
      supersedes: supersedes,
      team_id: opts.team_id || null,
      business_slug: opts.business || null,
      override: override,
      intended_target: unreachable ? (opts.target || routeTarget(settings, category, opts.bindings)) : null
    };
    if (Secrets.scan(JSON.stringify(line)).length) return { ok: false, reason: "secret-scan" };
    return {
      ok: true,
      path: rel,
      line: line,
      notice: notice,
      uploaded: !(opts.private && meta.type === "external-cloud" && !opts.override) && used.type === "external-cloud" && status === "stored",
      audit: { actor: actor, action: "created-write", path: rel, sha256: sha, target: line.storage.target }
    };
  }

  async function finishRun(opts) {
    const saved = await saveDeliverable(opts);
    if (!saved.ok) return saved;
    const pointer = {
      deliverable: saved.path,
      catalog_id: saved.line.id,
      sha256: saved.line.sha256
    };
    return { ok: true, saved: saved, runPointer: pointer, scratchKept: true };
  }

  async function retryPending(line, target, bytes) {
    if (!line || line.status !== "pending-upload") return { ok: false, reason: "not pending" };
    await target.put(line.storage.location.indexOf("created/") === 0 ? line.intended_target : line.storage.location, bytes);
    const st = await target.stat(line.storage.location.indexOf("created/") === 0 ? (line.local_path || line.storage.location) : line.storage.location);
    const sha = await Hash.sha256Bytes(bytes);
    if (st.sha256 && st.sha256 !== sha && st.sha256 !== line.sha256) return { ok: false, reason: "hash mismatch" };
    const next = Object.assign({}, line, {
      status: "stored",
      storage: Object.assign({}, line.storage, { target: line.intended_target || line.storage.target, type: "external-cloud" })
    });
    return { ok: true, line: next };
  }

  function searchCatalog(catalogText, query, opts) {
    opts = opts || {};
    const q = String(query || "").toLowerCase();
    return Object.keys(parseCatalog(catalogText)).map(function (id) { return parseCatalog(catalogText)[id]; }).filter(function (item) {
      if (opts.business && item.business && item.business !== opts.business && item.business !== "shared") return false;
      if (opts.category && item.category !== opts.category) return false;
      if (!opts.includePrivate && item.private) return false;
      const blob = [item.title, item.category, item.business, (item.tags || []).join(" "), item.summary, item.run_id, item.sha256, item.storage && item.storage.location, item.storage && item.storage.target].join(" ").toLowerCase();
      return !q || blob.indexOf(q) !== -1;
    });
  }

  function mergeCatalog(a, b) {
    return Merge.unionJsonl(a, b);
  }

  function quotaState(estimate, warnPercent, createdBytes) {
    const warn = warnPercent == null ? 70 : warnPercent;
    if (!estimate || estimate.quota == null) {
      return { known: false, used: createdBytes || 0, available: null, banner: null, text: "Quota unknown. Showing internal created/ size." };
    }
    const used = estimate.usage || 0;
    const total = estimate.quota || 1;
    const pct = used / total * 100;
    const banner = pct >= warn
      ? "Browser storage is filling up. Browser storage can fill up fast, and iOS Safari can evict large local storage. External cloud storage is the best method for mobile deliverables."
      : null;
    return { known: true, used: used, available: total - used, percent: pct, banner: banner };
  }

  function settingsHaveDevicePath(settings) {
    const text = JSON.stringify(settings || {});
    return /[A-Za-z]:\\/.test(text) || /\/Users\//.test(text) || /\/home\//.test(text);
  }

  return {
    parseCatalog: parseCatalog,
    catalogLines: catalogLines,
    lastLinesById: lastLinesById,
    catalogNeedsEye: catalogNeedsEye,
    routeTarget: routeTarget,
    targetMeta: targetMeta,
    saveDeliverable: saveDeliverable,
    finishRun: finishRun,
    retryPending: retryPending,
    searchCatalog: searchCatalog,
    mergeCatalog: mergeCatalog,
    quotaState: quotaState,
    settingsHaveDevicePath: settingsHaveDevicePath,
    safeCreatedPath: safeCreatedPath
  };
});
