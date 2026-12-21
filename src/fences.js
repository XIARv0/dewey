(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyFences = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  const Front = (typeof module === "object" && module.exports) ? require("./frontmatter") : root.DeweyFrontmatter;

  function parseFence(text) {
    const p = Front.split(text || "");
    return {
      business: p.frontmatter.business,
      terms: p.frontmatter.fenced_terms || [],
      caseSensitive: p.frontmatter.case_sensitive === true
    };
  }

  function fileBusiness(path, text) {
    if (path.startsWith("core/business/")) return path.split("/")[2];
    const p = Front.split(text || "");
    return p.frontmatter.business || null;
  }

  function retrieve(files, business) {
    const out = {};
    Object.keys(files).forEach(function (p) {
      const b = fileBusiness(p, files[p]);
      if (!business || !b || b === business) out[p] = files[p];
    });
    return out;
  }

  function findTerms(text, fence) {
    const src = fence.caseSensitive ? String(text) : String(text).toLowerCase();
    return (fence.terms || []).filter(function (t) {
      const needle = fence.caseSensitive ? t : String(t).toLowerCase();
      return src.indexOf(needle) !== -1;
    });
  }

  return { parseFence: parseFence, fileBusiness: fileBusiness, retrieve: retrieve, findTerms: findTerms };
});
