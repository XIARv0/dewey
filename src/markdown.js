(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyMarkdown = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function render(md) {
    const src = String(md || "").replace(/\r\n/g, "\n");
    const lines = src.split("\n");
    const out = [];
    let inCode = false;
    let code = [];
    let inList = false;
    function closeList() {
      if (inList) { out.push("</ul>"); inList = false; }
    }
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^```/.test(line)) {
        if (!inCode) { closeList(); inCode = true; code = []; }
        else { out.push("<pre><code>" + escapeHtml(code.join("\n")) + "</code></pre>"); inCode = false; }
        continue;
      }
      if (inCode) { code.push(line); continue; }
      const h = line.match(/^(#{1,6})\s+(.*)$/);
      if (h) {
        closeList();
        const n = h[1].length;
        out.push("<h" + n + ">" + escapeHtml(h[2]) + "</h" + n + ">");
        continue;
      }
      if (/^\s*[-*]\s+/.test(line)) {
        if (!inList) { out.push("<ul>"); inList = true; }
        out.push("<li>" + escapeHtml(line.replace(/^\s*[-*]\s+/, "")) + "</li>");
        continue;
      }
      closeList();
      if (!line.trim()) { out.push(""); continue; }
      out.push("<p>" + escapeHtml(line) + "</p>");
    }
    closeList();
    if (inCode) out.push("<pre><code>" + escapeHtml(code.join("\n")) + "</code></pre>");
    return out.join("\n");
  }

  return { escapeHtml: escapeHtml, render: render };
});
