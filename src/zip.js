(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyZip = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  const Hash = (typeof module === "object" && module.exports) ? require("./hash") : root.DeweyHash;

  function u16(n) { return [n & 255, (n >>> 8) & 255]; }
  function u32(n) { return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]; }
  function r16(b, i) { return b[i] | (b[i + 1] << 8); }
  function r32(b, i) { return (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0; }

  function dosTime(date) {
    const d = date || new Date();
    const time = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((Math.floor(d.getSeconds() / 2)) & 31);
    const day = (((d.getFullYear() - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
    return { time: time, date: day };
  }

  function concat(parts) {
    let len = 0;
    parts.forEach(function (p) { len += p.length; });
    const out = new Uint8Array(len);
    let o = 0;
    parts.forEach(function (p) { out.set(p, o); o += p.length; });
    return out;
  }

  function writeStoredZip(entries) {
    const locals = [];
    const centrals = [];
    let offset = 0;
    const stamp = dosTime(new Date());
    entries.forEach(function (ent) {
      const name = Hash.utf8(ent.path);
      const data = Hash.toBytes(ent.bytes);
      const crc = Hash.crc32(data);
      const local = concat([
        new Uint8Array([0x50, 0x4b, 0x03, 0x04, 20, 0, 0, 0, 0, 0]),
        new Uint8Array(u16(stamp.time).concat(u16(stamp.date))),
        new Uint8Array(u32(crc).concat(u32(data.length)).concat(u32(data.length))),
        new Uint8Array(u16(name.length).concat(u16(0))),
        name,
        data
      ]);
      const central = concat([
        new Uint8Array([0x50, 0x4b, 0x01, 0x02, 20, 0, 20, 0, 0, 0, 0, 0]),
        new Uint8Array(u16(stamp.time).concat(u16(stamp.date))),
        new Uint8Array(u32(crc).concat(u32(data.length)).concat(u32(data.length))),
        new Uint8Array(u16(name.length).concat(u16(0)).concat(u16(0)).concat(u16(0)).concat(u16(0))),
        new Uint8Array(u32(0).concat(u32(offset))),
        name
      ]);
      locals.push(local);
      centrals.push(central);
      offset += local.length;
    });
    const centralDir = concat(centrals);
    const eocd = concat([
      new Uint8Array([0x50, 0x4b, 0x05, 0x06, 0, 0, 0, 0]),
      new Uint8Array(u16(entries.length).concat(u16(entries.length))),
      new Uint8Array(u32(centralDir.length).concat(u32(offset)).concat(u16(0)))
    ]);
    return concat(locals.concat([centralDir, eocd]));
  }

  async function inflateRaw(bytes) {
    if (typeof DecompressionStream !== "undefined") {
      const ds = new DecompressionStream("deflate-raw");
      const stream = new Blob([bytes]).stream().pipeThrough(ds);
      const buf = await new Response(stream).arrayBuffer();
      return new Uint8Array(buf);
    }
    if (typeof require === "function") {
      const zlib = require("zlib");
      return new Uint8Array(zlib.inflateRawSync(Buffer.from(bytes)));
    }
    throw new Error("Deflate is not available in this browser.");
  }

  function findEocd(bytes) {
    for (let i = bytes.length - 22; i >= 0; i--) {
      if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) return i;
    }
    return -1;
  }

  function unixMode(extAttr, versionMade) {
    const host = (versionMade >>> 8) & 255;
    if (host !== 3) return 0;
    return (extAttr >>> 16) & 0xffff;
  }

  async function readZip(input) {
    const bytes = Hash.toBytes(input);
    const eocd = findEocd(bytes);
    if (eocd < 0) throw new Error("Not a zip file.");
    const count = r16(bytes, eocd + 10);
    const centralSize = r32(bytes, eocd + 12);
    const centralOff = r32(bytes, eocd + 16);
    if (count > 20000) throw new Error("Archive has more than 20,000 entries.");
    const entries = [];
    let p = centralOff;
    let expanded = 0;
    for (let n = 0; n < count; n++) {
      if (r32(bytes, p) !== 0x02014b50) throw new Error("Corrupt zip central directory.");
      const made = r16(bytes, p + 4);
      const method = r16(bytes, p + 10);
      const crc = r32(bytes, p + 16);
      const compSize = r32(bytes, p + 20);
      const size = r32(bytes, p + 24);
      const nameLen = r16(bytes, p + 28);
      const extraLen = r16(bytes, p + 30);
      const commentLen = r16(bytes, p + 32);
      const extAttr = r32(bytes, p + 38);
      const localOff = r32(bytes, p + 42);
      const name = Hash.decodeUtf8(bytes.subarray(p + 46, p + 46 + nameLen));
      p += 46 + nameLen + extraLen + commentLen;
      if (r32(bytes, localOff) !== 0x04034b50) throw new Error("Corrupt zip local header.");
      const lNameLen = r16(bytes, localOff + 26);
      const lExtraLen = r16(bytes, localOff + 28);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      const compressed = bytes.subarray(dataStart, dataStart + compSize);
      let data;
      if (method === 0) data = compressed.slice();
      else if (method === 8) data = await inflateRaw(compressed);
      else throw new Error("Unsupported compression method " + method + " in " + name);
      if (data.length !== size) throw new Error("Size mismatch for " + name);
      if (Hash.crc32(data) !== crc) throw new Error("CRC-32 mismatch for " + name);
      expanded += data.length;
      if (expanded > 200 * 1024 * 1024) throw new Error("Archive expands to more than 200 MiB.");
      const mode = unixMode(extAttr, made);
      const isSymlink = (mode & 0xf000) === 0xa000;
      const isSpecial = mode !== 0 && (mode & 0xf000) !== 0x8000 && (mode & 0xf000) !== 0x4000;
      entries.push({
        path: name,
        bytes: data,
        method: method,
        crc: crc,
        size: size,
        isSymlink: isSymlink,
        isSpecial: isSpecial,
        isDir: name.endsWith("/")
      });
    }
    return entries;
  }

  async function buildManifest(files, meta) {
    const lines = [
      "format=1",
      "kind=" + (meta.kind || "live"),
      "created=" + (meta.created || new Date().toISOString()),
      "device-id=" + (meta.deviceId || "00000000"),
      "profile=" + (meta.profile || "full"),
      "export-id=" + (meta.exportId || Hash.randomHex(4)),
      "file-count=" + files.length
    ];
    files.forEach(function (f) {
      lines.push(f.sha256 + "  " + f.size + "  " + f.path);
    });
    const body = lines.join("\n") + "\n";
    const digest = await Hash.sha256Bytes(body);
    return body + "manifest-sha256 " + digest + "\n";
  }

  function parseManifest(text) {
    const lines = String(text).replace(/\r\n/g, "\n").split("\n").filter(function (l, i, arr) {
      return !(i === arr.length - 1 && l === "");
    });
    if (!lines.length) throw new Error("Empty manifest.");
    const last = lines[lines.length - 1];
    const m = last.match(/^manifest-sha256 ([0-9a-f]{64})$/);
    if (!m) throw new Error("Manifest is missing manifest-sha256.");
    const body = lines.slice(0, -1).join("\n") + "\n";
    const files = [];
    const header = {};
    lines.slice(0, -1).forEach(function (line) {
      const kv = line.match(/^([a-z0-9-]+)=(.*)$/);
      if (kv) { header[kv[1]] = kv[2]; return; }
      const fm = line.match(/^([0-9a-f]{64})  (\d+)  (.+)$/);
      if (fm) files.push({ sha256: fm[1], size: Number(fm[2]), path: fm[3] });
    });
    return { header: header, files: files, body: body, manifestSha: m[1] };
  }

  function shouldSkipExport(path) {
    const p = path.replace(/\\/g, "/");
    return p === ".cache" || p.startsWith(".cache/") || p === "vendor/models" || p.startsWith("vendor/models/");
  }

  return {
    writeStoredZip: writeStoredZip,
    readZip: readZip,
    buildManifest: buildManifest,
    parseManifest: parseManifest,
    shouldSkipExport: shouldSkipExport
  };
});
