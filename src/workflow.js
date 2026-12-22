(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyWorkflow = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  const Hash = (typeof module === "object" && module.exports) ? require("./hash") : root.DeweyHash;
  const Front = (typeof module === "object" && module.exports) ? require("./frontmatter") : root.DeweyFrontmatter;

  function parseListSection(text, heading) {
    const re = new RegExp("## " + heading + "\\n([\\s\\S]*?)(?=\\n## |$)");
    const m = String(text || "").replace(/\r\n?/g, "\n").match(re);
    if (!m) return [];
    return m[1].split(/\n/).map(function (l) { return l.replace(/^\s*-\s*/, "").replace(/\s+\(.*\)$/, "").trim(); }).filter(Boolean);
  }

  function globMatch(pattern, path) {
    const esc = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*");
    return new RegExp("^" + esc + "$").test(path) || (pattern.endsWith("/") && path.startsWith(pattern));
  }

  function inDoNotLoad(path, rules) {
    return (rules || []).some(function (r) { return globMatch(r, path) || path === r || (r.endsWith("/") && path.startsWith(r)); });
  }

  function sectionOf(text, anchor) {
    if (!anchor) return text;
    const lines = String(text).replace(/\r\n/g, "\n").split("\n");
    let start = -1;
    let level = 0;
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^(#{1,6})\s+(.*)$/);
      if (!m) continue;
      const slug = m[2].trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
      if (start === -1 && slug === anchor) { start = i; level = m[1].length; continue; }
      if (start !== -1 && m[1].length <= level) return lines.slice(start, i).join("\n");
    }
    return start === -1 ? null : lines.slice(start).join("\n");
  }

  async function loadContract(opts) {
    const contract = opts.contractText;
    const inputs = parseListSection(contract, "Inputs");
    const doNot = parseListSection(contract, "Do NOT load");
    const loaded = [];
    const skipped = [];
    for (let i = 0; i < inputs.length; i++) {
      let spec = inputs[i];
      if (inDoNotLoad(spec.replace(/^run:/, ""), doNot) || inDoNotLoad(spec, doNot)) {
        skipped.push({ path: spec, reason: "skipped: do_not_load" });
        continue;
      }
      let path = spec;
      let anchor = "";
      if (spec.indexOf("#") !== -1) {
        path = spec.split("#")[0];
        anchor = spec.split("#")[1];
      }
      if (spec.startsWith("run:")) path = opts.runDir + "/" + spec.slice(4);
      if (path.endsWith("/")) path = path + "CONTEXT.md";
      if (!opts.files[path]) return { ok: false, status: "waiting-owner", message: "missing input: " + path, loaded: loaded, skipped: skipped };
      let text = opts.files[path];
      if (anchor) {
        const part = sectionOf(text, anchor);
        if (part == null) return { ok: false, status: "waiting-owner", message: "missing input: " + spec, loaded: loaded, skipped: skipped };
        text = part;
      }
      loaded.push({ path: spec, text: text, tokens_est: Math.max(1, Math.ceil(text.length / 4)), sha256: await Hash.sha256Bytes(text) });
    }
    const total = loaded.reduce(function (s, x) { return s + x.tokens_est; }, 0);
    const budget = opts.budget || 8000;
    if (total > budget) {
      return { ok: false, status: "failed", message: "inputs over budget", sizes: loaded.map(function (x) { return { path: x.path, tokens_est: x.tokens_est }; }), loaded: loaded, skipped: skipped };
    }
    return { ok: true, loaded: loaded, skipped: skipped, tokens: total };
  }

  function newRunId() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return y + m + day + "_" + Hash.randomHex(4);
  }

  function markStale(state, changedArtifact) {
    (state.stages || []).forEach(function (st) {
      const loaded = (state.loaded || []).filter(function (l) { return l.stage === st.id; });
      if (loaded.some(function (l) { return l.path.indexOf(changedArtifact) !== -1 || l.sha256 === state._oldSha; })) {
        if (st.id !== changedArtifact.replace(/\.md$/, "")) st.stale = true;
      }
    });
    (state.loaded || []).forEach(function (l) {
      if (l.path.indexOf(changedArtifact) !== -1) {
        (state.stages || []).forEach(function (st) {
          if (st.id > l.stage) st.stale = true;
        });
      }
    });
    return state;
  }

  return {
    parseListSection: parseListSection,
    loadContract: loadContract,
    newRunId: newRunId,
    markStale: markStale,
    inDoNotLoad: inDoNotLoad,
    sectionOf: sectionOf
  };
});
