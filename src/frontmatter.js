(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyFrontmatter = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function parseScalar(raw) {
    const s = String(raw).trim();
    if (s === "true" || s === "yes") return true;
    if (s === "false" || s === "no") return false;
    if (s === "null" || s === "~" || s === "") return s === "" ? "" : null;
    if (/^-?\d+$/.test(s)) return Number(s);
    if (/^-?\d+\.\d+$/.test(s)) return Number(s);
    if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
      return s.slice(1, -1);
    }
    if (s.startsWith("[") && s.endsWith("]")) {
      const inner = s.slice(1, -1).trim();
      if (!inner) return [];
      return inner.split(",").map(function (p) { return parseScalar(p); });
    }
    if (s.startsWith("{") && s.endsWith("}")) {
      const inner = s.slice(1, -1).trim();
      const obj = {};
      if (!inner) return obj;
      inner.split(",").forEach(function (part) {
        const kv = part.split(":");
        if (kv.length >= 2) obj[kv[0].trim()] = parseScalar(kv.slice(1).join(":"));
      });
      return obj;
    }
    return s;
  }

  function indentOf(line) {
    const m = String(line).match(/^(\s*)/);
    return m ? m[1].length : 0;
  }

  function parseYaml(text) {
    const data = {};
    const lines = String(text).replace(/\r\n/g, "\n").split("\n");
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim() || line.trim().startsWith("#")) { i++; continue; }
      const m = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
      if (!m) throw new Error("invalid yaml");
      const key = m[1];
      const rest = m[2];
      if (rest === "" || rest === "|" || rest === ">") {
        const items = [];
        const nested = [];
        let j = i + 1;
        let sawList = false;
        let sawMap = false;
        while (j < lines.length && (indentOf(lines[j]) > 0 || /^\s*$/.test(lines[j]))) {
          if (/^\s*$/.test(lines[j])) { j++; continue; }
          if (/^\s+-\s+/.test(lines[j])) {
            sawList = true;
            items.push(parseScalar(lines[j].replace(/^\s+-\s+/, "")));
          } else if (/^\s+[A-Za-z0-9_-]+:/.test(lines[j])) {
            sawMap = true;
            nested.push(lines[j].replace(/^\s+/, ""));
          }
          j++;
        }
        data[key] = sawList ? items : (sawMap ? parseYaml(nested.join("\n")) : "");
        i = (sawList || sawMap) ? j : i + 1;
        continue;
      }
      data[key] = parseScalar(rest.replace(/\s+#.*$/, ""));
      i++;
    }
    return data;
  }

  function split(text) {
    const src = String(text || "").replace(/^\uFEFF/, "");
    if (!src.startsWith("---")) {
      return { frontmatter: {}, body: src, raw: "", invalid: false, hasFrontmatter: false };
    }
    const end = src.indexOf("\n---", 3);
    if (end === -1) {
      return { frontmatter: {}, body: src, raw: "", invalid: true, hasFrontmatter: true };
    }
    const raw = src.slice(3, end).replace(/^\r?\n/, "").replace(/\r\n?/g, "\n");
    let body = src.slice(end + 4);
    if (body.startsWith("\r\n")) body = body.slice(2);
    else if (body.startsWith("\n")) body = body.slice(1);
    try {
      const frontmatter = parseYaml(raw);
      return { frontmatter: frontmatter, body: body, raw: raw, invalid: false, hasFrontmatter: true };
    } catch (e) {
      return { frontmatter: {}, body: src, raw: raw, invalid: true, hasFrontmatter: true };
    }
  }

  function tagsOf(fm) {
    const t = fm && fm.tags;
    if (Array.isArray(t)) return t.map(String).join(" ");
    if (typeof t === "string") return t;
    return "";
  }

  return { split: split, parseYaml: parseYaml, tagsOf: tagsOf };
});
