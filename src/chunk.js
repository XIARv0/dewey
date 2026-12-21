(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyChunk = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const TEXT_EXT = /\.(md|txt|json|jsonl|conf)$/i;
  const TARGET = 1200;
  const OVERLAP = 150;

  function isTextPath(path) {
    return TEXT_EXT.test(path);
  }

  function tokenEst(text) {
    return Math.max(1, Math.ceil(String(text).length / 4));
  }

  function slugAnchor(heading) {
    return String(heading || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "section";
  }

  function splitBlocks(text) {
    const lines = String(text).replace(/\r\n/g, "\n").split("\n");
    const blocks = [];
    let buf = [];
    let inFence = false;
    let inTable = false;
    function flush() {
      if (buf.length) {
        blocks.push(buf.join("\n"));
        buf = [];
      }
    }
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^```/.test(line)) {
        if (!inFence) {
          flush();
          inFence = true;
          buf.push(line);
        } else {
          buf.push(line);
          flush();
          inFence = false;
        }
        continue;
      }
      if (inFence) { buf.push(line); continue; }
      const tableLine = /^\s*\|/.test(line);
      if (tableLine) {
        if (!inTable) { flush(); inTable = true; }
        buf.push(line);
        continue;
      }
      if (inTable) { flush(); inTable = false; }
      if (!line.trim()) { flush(); continue; }
      buf.push(line);
    }
    flush();
    return blocks.filter(function (b) { return b.trim(); });
  }

  function breakLong(text) {
    if (text.length <= TARGET) return [text];
    const parts = [];
    let start = 0;
    while (start < text.length) {
      let end = Math.min(text.length, start + TARGET);
      if (end < text.length) {
        const slice = text.slice(start, end);
        const para = Math.max(slice.lastIndexOf("\n\n"), slice.lastIndexOf("\n"));
        const sentence = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf("? "), slice.lastIndexOf("! "));
        const cut = Math.max(para, sentence);
        if (cut > TARGET * 0.4) end = start + cut + 1;
      }
      parts.push(text.slice(start, end).trim());
      if (end >= text.length) break;
      start = Math.max(end - OVERLAP, start + 1);
    }
    return parts.filter(Boolean);
  }

  function chunkMarkdown(body) {
    const lines = String(body || "").replace(/\r\n/g, "\n").split("\n");
    const sections = [];
    let headingPath = [];
    let current = { heading_path: "", anchor: "", lines: [] };
    function pushSection() {
      const text = current.lines.join("\n").trim();
      if (text) sections.push({ heading_path: current.heading_path, anchor: current.anchor, text: text });
    }
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^(#{1,6})\s+(.*)$/);
      if (m) {
        pushSection();
        const level = m[1].length;
        const title = m[2].trim();
        headingPath = headingPath.slice(0, level - 1);
        headingPath[level - 1] = title;
        headingPath = headingPath.filter(Boolean);
        current = {
          heading_path: headingPath.join(" > "),
          anchor: slugAnchor(title),
          lines: [lines[i]]
        };
      } else {
        current.lines.push(lines[i]);
      }
    }
    pushSection();
    if (!sections.length && String(body || "").trim()) {
      sections.push({ heading_path: "", anchor: "", text: String(body).trim() });
    }
    const chunks = [];
    sections.forEach(function (sec) {
      const blocks = splitBlocks(sec.text);
      let acc = "";
      function emit(text) {
        breakLong(text).forEach(function (piece) {
          chunks.push({
            heading_path: sec.heading_path,
            anchor: sec.anchor,
            text: piece,
            token_est: tokenEst(piece)
          });
        });
      }
      blocks.forEach(function (block) {
        if (!acc) { acc = block; return; }
        if ((acc + "\n\n" + block).length <= TARGET) acc = acc + "\n\n" + block;
        else { emit(acc); acc = block; }
      });
      if (acc) emit(acc);
    });
    return chunks;
  }

  function chunkFile(path, text, body) {
    if (!isTextPath(path)) return [];
    if (/\.md$/i.test(path)) return chunkMarkdown(body != null ? body : text);
    const raw = String(text || "");
    if (!raw.trim()) return [];
    return breakLong(raw).map(function (piece) {
      return { heading_path: "", anchor: "", text: piece, token_est: tokenEst(piece) };
    });
  }

  return {
    isTextPath: isTextPath,
    chunkFile: chunkFile,
    chunkMarkdown: chunkMarkdown,
    tokenEst: tokenEst,
    TARGET: TARGET,
    OVERLAP: OVERLAP
  };
});
