(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyVectors = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function l2norm(vec) {
    let s = 0;
    for (let i = 0; i < vec.length; i++) s += vec[i] * vec[i];
    return Math.sqrt(s);
  }

  function normalize(vec) {
    const n = l2norm(vec) || 1;
    const out = new Float32Array(vec.length);
    for (let i = 0; i < vec.length; i++) out[i] = vec[i] / n;
    return out;
  }

  function clamp(x, a, b) {
    return Math.max(a, Math.min(b, x));
  }

  function quantizeInt8(vec) {
    const n = normalize(vec);
    const q = new Int8Array(n.length);
    for (let i = 0; i < n.length; i++) q[i] = Math.round(clamp(n[i], -1, 1) * 127);
    return { vec: q, scale: 1 / 127, dims: n.length, dtype: "int8" };
  }

  function dequantizeInt8(bytes, scale) {
    const q = bytes instanceof Int8Array ? bytes : new Int8Array(bytes.buffer || bytes, bytes.byteOffset || 0, bytes.byteLength || bytes.length);
    const out = new Float32Array(q.length);
    const sc = scale == null ? 1 / 127 : scale;
    for (let i = 0; i < q.length; i++) out[i] = q[i] * sc;
    return out;
  }

  function encodeFloat32(vec) {
    const n = normalize(vec);
    const buf = new ArrayBuffer(n.length * 4);
    new Float32Array(buf).set(n);
    return { vec: new Uint8Array(buf), scale: 1, dims: n.length, dtype: "float32", norm: 1 };
  }

  function decodeFloat32(bytes, dims) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (u8.byteLength !== dims * 4) throw new Error("dims mismatch");
    return new Float32Array(u8.buffer, u8.byteOffset, dims);
  }

  function packVector(vec, dtype) {
    if (dtype === "float32") return encodeFloat32(vec);
    const q = quantizeInt8(vec);
    const deq = dequantizeInt8(q.vec, q.scale);
    return {
      vec: new Uint8Array(q.vec.buffer, q.vec.byteOffset, q.vec.byteLength),
      scale: q.scale,
      dims: q.dims,
      dtype: "int8",
      norm: l2norm(deq)
    };
  }

  function unpackVector(row) {
    const dims = row.dims;
    if (row.dtype === "float32") {
      const bytes = row.vec instanceof Uint8Array ? row.vec : new Uint8Array(row.vec);
      if (bytes.byteLength !== dims * 4) throw new Error("dims mismatch");
      return decodeFloat32(bytes, dims);
    }
    const bytes = row.vec instanceof Uint8Array ? row.vec : new Uint8Array(row.vec);
    if (bytes.byteLength !== dims) throw new Error("dims mismatch");
    return dequantizeInt8(bytes, row.scale);
  }

  function cosine(a, b) {
    if (a.length !== b.length) throw new Error("dims mismatch");
    let dot = 0, na = 0, nb = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      na += a[i] * a[i];
      nb += b[i] * b[i];
    }
    const d = Math.sqrt(na) * Math.sqrt(nb);
    return d ? dot / d : 0;
  }

  function searchExact(query, rows, topK) {
    const q = normalize(query);
    const scored = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (row.dims !== q.length) throw new Error("dims mismatch");
      const v = unpackVector(row);
      let sim = cosine(q, v);
      if (row.norm && Math.abs(row.norm - 1) > 1e-3) {
        let dot = 0;
        for (let k = 0; k < q.length; k++) dot += q[k] * v[k];
        sim = row.norm ? dot / row.norm : 0;
      }
      scored.push({ chunk_id: row.chunk_id, score: sim, row: row });
    }
    scored.sort(function (a, b) { return b.score - a.score || a.chunk_id - b.chunk_id; });
    return scored.slice(0, topK || 50);
  }

  return {
    l2norm: l2norm,
    normalize: normalize,
    quantizeInt8: quantizeInt8,
    dequantizeInt8: dequantizeInt8,
    packVector: packVector,
    unpackVector: unpackVector,
    cosine: cosine,
    searchExact: searchExact
  };
});
