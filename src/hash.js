(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyHash = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function toBytes(data) {
    if (data == null) return new Uint8Array(0);
    if (data instanceof Uint8Array) return data;
    if (typeof ArrayBuffer !== "undefined" && data instanceof ArrayBuffer) return new Uint8Array(data);
    if (typeof Buffer !== "undefined" && Buffer.isBuffer && Buffer.isBuffer(data)) {
      return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    }
    return new TextEncoder().encode(String(data));
  }

  function hex(buf) {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let out = "";
    for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, "0");
    return out;
  }

  async function sha256Bytes(data) {
    const bytes = toBytes(data);
    if (typeof crypto !== "undefined" && crypto.subtle) {
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      return hex(digest);
    }
    const nodeCrypto = require("crypto");
    return nodeCrypto.createHash("sha256").update(Buffer.from(bytes)).digest("hex");
  }

  function crc32(data) {
    const bytes = toBytes(data);
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      c ^= bytes[i];
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function utf8(text) {
    return new TextEncoder().encode(String(text));
  }

  function decodeUtf8(bytes) {
    return new TextDecoder("utf-8", { fatal: false }).decode(toBytes(bytes));
  }

  function randomHex(n) {
    const bytes = new Uint8Array(n);
    if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else require("crypto").randomFillSync(bytes);
    return hex(bytes);
  }

  return {
    toBytes: toBytes,
    sha256Bytes: sha256Bytes,
    crc32: crc32,
    utf8: utf8,
    decodeUtf8: decodeUtf8,
    hex: hex,
    randomHex: randomHex
  };
});
