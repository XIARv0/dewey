(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweySearch = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function quoteTerm(term) {
    return '"' + String(term).replace(/"/g, '""') + '"';
  }

  function toFtsQuery(userQuery) {
    const raw = String(userQuery || "").trim();
    if (!raw) return "";
    const terms = raw.split(/\s+/).filter(Boolean);
    const quoted = terms.map(quoteTerm);
    const orPart = quoted.join(" OR ");
    if (terms.length > 1) return "(" + orPart + ") OR " + quoteTerm(raw);
    return quoted[0];
  }

  function rrfFuse(bm25List, vectorList, k) {
    const K = k == null ? 60 : k;
    const map = {};
    function add(list, key) {
      list.forEach(function (item, idx) {
        const id = item.chunk_id;
        if (!map[id]) {
          map[id] = {
            chunk_id: id,
            path: item.path,
            heading_path: item.heading_path,
            snippet: item.snippet || item.text,
            bm25_rank: null,
            vector_rank: null,
            fused: 0,
            ord: item.ord || 0
          };
        }
        map[id][key] = idx + 1;
        map[id].fused += 1 / (K + idx + 1);
        if (item.path) map[id].path = item.path;
        if (item.heading_path) map[id].heading_path = item.heading_path;
        if (item.snippet || item.text) map[id].snippet = item.snippet || item.text;
      });
    }
    add(bm25List || [], "bm25_rank");
    add(vectorList || [], "vector_rank");
    const out = Object.keys(map).map(function (id) { return map[id]; });
    out.sort(function (a, b) {
      if (b.fused !== a.fused) return b.fused - a.fused;
      const ar = a.bm25_rank == null ? 1e9 : a.bm25_rank;
      const br = b.bm25_rank == null ? 1e9 : b.bm25_rank;
      if (ar !== br) return ar - br;
      if (a.path !== b.path) return String(a.path).localeCompare(String(b.path));
      return (a.ord || 0) - (b.ord || 0);
    });
    return out;
  }

  function snippet(text, query) {
    const t = String(text || "").replace(/\s+/g, " ").trim();
    if (t.length <= 180) return t;
    const q = String(query || "").toLowerCase().split(/\s+/)[0] || "";
    const i = q ? t.toLowerCase().indexOf(q) : 0;
    const start = Math.max(0, (i === -1 ? 0 : i) - 40);
    return (start ? "..." : "") + t.slice(start, start + 180) + (start + 180 < t.length ? "..." : "");
  }

  return { toFtsQuery: toFtsQuery, rrfFuse: rrfFuse, snippet: snippet, quoteTerm: quoteTerm };
});
