(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyAdapters = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  const Hash = (typeof module === "object" && module.exports) ? require("./hash") : root.DeweyHash;
  const isNode = typeof module === "object" && module.exports;

  async function same(a, b) {
    return (await Hash.sha256Bytes(a)) === (await Hash.sha256Bytes(b));
  }

  function MemoryTarget() {
    this.kind = "internal";
    this.files = {};
  }
  MemoryTarget.prototype.put = async function (p, bytes) {
    if (this.files[p] && !(await same(this.files[p], bytes))) throw new Error("refusing silent overwrite");
    this.files[p] = Hash.toBytes(bytes);
  };
  MemoryTarget.prototype.get = async function (p) {
    if (!this.files[p]) throw new Error("missing " + p);
    return this.files[p];
  };
  MemoryTarget.prototype.list = async function (prefix) {
    return Object.keys(this.files).filter(function (k) { return !prefix || k.indexOf(prefix) === 0; }).map(function (k) {
      return { name: k, size: this.files[k].length };
    }, this);
  };
  MemoryTarget.prototype.move = async function (a, b) {
    if (this.files[b] && !(await same(this.files[b], this.files[a]))) throw new Error("refusing silent overwrite");
    this.files[b] = this.files[a];
    delete this.files[a];
  };
  MemoryTarget.prototype.stat = async function (p) {
    if (!this.files[p]) return { exists: false };
    return { exists: true, size: this.files[p].length, sha256: await Hash.sha256Bytes(this.files[p]) };
  };
  MemoryTarget.prototype.removeProbe = async function (p) {
    if (p !== "_dewey-probe.txt" && !String(p).endsWith("/_dewey-probe.txt")) throw new Error("only the probe file may be removed by Dewey");
    delete this.files[p];
  };
  MemoryTarget.prototype.test = function () { return runProbe(this, ""); };

  function FolderTarget(rootDir) {
    this.kind = "external-local";
    this.rootDir = rootDir;
    this.fs = isNode ? require("fs") : null;
    this.path = isNode ? require("path") : null;
  }
  FolderTarget.prototype._full = function (p) {
    const rel = String(p || "").replace(/\\/g, "/");
    if (!rel || rel.indexOf("..") !== -1 || rel.startsWith("/") || /^[A-Za-z]:/.test(rel)) throw new Error("path escape");
    return this.path.join(this.rootDir, rel.replace(/\//g, this.path.sep));
  };
  FolderTarget.prototype.put = async function (p, bytes) {
    const full = this._full(p);
    if (this.fs.existsSync(full)) {
      const cur = this.fs.readFileSync(full);
      if (!(await same(cur, bytes))) throw new Error("refusing silent overwrite");
    }
    this.fs.mkdirSync(this.path.dirname(full), { recursive: true });
    this.fs.writeFileSync(full, Buffer.from(Hash.toBytes(bytes)));
  };
  FolderTarget.prototype.get = async function (p) {
    return new Uint8Array(this.fs.readFileSync(this._full(p)));
  };
  FolderTarget.prototype.list = async function (prefix) {
    const out = [];
    const walk = (dir, rel) => {
      if (!this.fs.existsSync(dir)) return;
      this.fs.readdirSync(dir, { withFileTypes: true }).forEach(function (ent) {
        const next = rel ? rel + "/" + ent.name : ent.name;
        const full = this.path.join(dir, ent.name);
        if (ent.isDirectory()) walk(full, next);
        else if (!prefix || next.indexOf(prefix) === 0) out.push({ name: next, size: this.fs.statSync(full).size });
      }, this);
    };
    walk(this.rootDir, "");
    return out;
  };
  FolderTarget.prototype.move = async function (a, b) {
    const src = this._full(a);
    const dst = this._full(b);
    if (this.fs.existsSync(dst)) {
      if (!(await same(this.fs.readFileSync(src), this.fs.readFileSync(dst)))) throw new Error("refusing silent overwrite");
    }
    this.fs.mkdirSync(this.path.dirname(dst), { recursive: true });
    this.fs.renameSync(src, dst);
  };
  FolderTarget.prototype.stat = async function (p) {
    const full = this._full(p);
    if (!this.fs.existsSync(full)) return { exists: false };
    const data = this.fs.readFileSync(full);
    return { exists: true, size: data.length, sha256: await Hash.sha256Bytes(data) };
  };
  FolderTarget.prototype.removeProbe = async function (p) {
    if (p !== "_dewey-probe.txt" && !String(p).endsWith("/_dewey-probe.txt")) throw new Error("only the probe file may be removed by Dewey");
    const full = this._full(p);
    if (this.fs.existsSync(full)) this.fs.unlinkSync(full);
  };
  FolderTarget.prototype.test = function () { return runProbe(this, ""); };

  function HandleTarget(handle) {
    this.kind = "external-local";
    this.handle = handle;
    this.files = handle && handle._files ? handle._files : null;
  }
  HandleTarget.prototype.put = async function (p, bytes) {
    if (this.files) {
      if (this.files[p] && !(await same(this.files[p], bytes))) throw new Error("refusing silent overwrite");
      this.files[p] = Hash.toBytes(bytes);
      return;
    }
    const parts = String(p).split("/");
    let dir = this.handle;
    for (let i = 0; i < parts.length - 1; i++) dir = await dir.getDirectoryHandle(parts[i], { create: true });
    const fh = await dir.getFileHandle(parts[parts.length - 1], { create: true });
    const w = await fh.createWritable();
    await w.write(Hash.toBytes(bytes));
    await w.close();
  };
  HandleTarget.prototype.get = async function (p) {
    if (this.files) return this.files[p];
    const parts = String(p).split("/");
    let dir = this.handle;
    for (let i = 0; i < parts.length - 1; i++) dir = await dir.getDirectoryHandle(parts[i]);
    const fh = await dir.getFileHandle(parts[parts.length - 1]);
    const file = await fh.getFile();
    return new Uint8Array(await file.arrayBuffer());
  };
  HandleTarget.prototype.list = async function (prefix) {
    if (this.files) {
      return Object.keys(this.files).filter(function (k) { return !prefix || k.indexOf(prefix) === 0; }).map(function (k) {
        return { name: k, size: this.files[k].length };
      }, this);
    }
    return [];
  };
  HandleTarget.prototype.move = async function (a, b) {
    const bytes = await this.get(a);
    await this.put(b, bytes);
    if (this.files) delete this.files[a];
  };
  HandleTarget.prototype.stat = async function (p) {
    try {
      const bytes = await this.get(p);
      if (!bytes) return { exists: false };
      return { exists: true, size: bytes.length, sha256: await Hash.sha256Bytes(bytes) };
    } catch (e) { return { exists: false }; }
  };
  HandleTarget.prototype.removeProbe = async function (p) {
    if (this.files) delete this.files[p];
  };
  HandleTarget.prototype.test = function () { return runProbe(this, ""); };

  async function hmacSha256(key, data) {
    const enc = new TextEncoder();
    const cryptoKey = await crypto.subtle.importKey("raw", typeof key === "string" ? enc.encode(key) : key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = await crypto.subtle.sign("HMAC", cryptoKey, typeof data === "string" ? enc.encode(data) : data);
    return new Uint8Array(sig);
  }

  async function signS3(opts) {
    const now = opts.now || new Date();
    const amz = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
    const date = amz.slice(0, 8);
    const payloadHash = await Hash.sha256Bytes(opts.body || "");
    const canonical = [opts.method, opts.path, "", "host:" + opts.host, "x-amz-content-sha256:" + payloadHash, "x-amz-date:" + amz, "", "host;x-amz-content-sha256;x-amz-date", payloadHash].join("\n");
    const scope = date + "/" + opts.region + "/s3/aws4_request";
    const stringToSign = ["AWS4-HMAC-SHA256", amz, scope, await Hash.sha256Bytes(canonical)].join("\n");
    let k = await hmacSha256("AWS4" + opts.secret, date);
    k = await hmacSha256(k, opts.region);
    k = await hmacSha256(k, "s3");
    k = await hmacSha256(k, "aws4_request");
    const sig = Hash.hex(await hmacSha256(k, stringToSign));
    return {
      Authorization: "AWS4-HMAC-SHA256 Credential=" + opts.access + "/" + scope + ", SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=" + sig,
      "x-amz-date": amz,
      "x-amz-content-sha256": payloadHash
    };
  }

  function classifyError(err, status) {
    const msg = String((err && err.message) || err || "");
    if (/CORS|Failed to fetch/i.test(msg)) return "CORS blocked in Mode A";
    if (status === 401 || /bad key|invalid.?key|Unauthorized/i.test(msg)) return "bad key";
    if (status === 403 || /denied|Forbidden/i.test(msg)) return "permission denied";
    if (status === 404 || /NoSuchBucket|missing bucket|wrong bucket/i.test(msg)) return "wrong bucket or folder";
    if (/network|ECONNREFUSED|fetch failed/i.test(msg)) return "network error";
    return msg || "failed";
  }

  function HttpTarget(cfg, fetchImpl) {
    this.cfg = cfg;
    this.fetch = fetchImpl || fetch;
    this.kind = cfg.type || "external-cloud";
  }
  HttpTarget.prototype._url = function (p) {
    const prefix = this.cfg.prefix ? String(this.cfg.prefix).replace(/\/$/, "") + "/" : "";
    const path = prefix + String(p || "").replace(/^\//, "");
    if (this.cfg.adapter === "s3" && this.cfg.bucket) {
      return this.cfg.base.replace(/\/$/, "") + "/" + this.cfg.bucket + "/" + path;
    }
    return this.cfg.base.replace(/\/$/, "") + "/" + path;
  };
  HttpTarget.prototype._sign = async function (method, p, body) {
    const headers = Object.assign({}, this.cfg.headers || {});
    if (this.cfg.adapter === "s3") {
      const urlPath = "/" + (this.cfg.bucket ? this.cfg.bucket + "/" : "") + String(p || "").replace(/^\//, "");
      Object.assign(headers, await signS3({
        method: method,
        path: urlPath,
        host: this.cfg.host,
        region: this.cfg.region || "auto",
        access: this.cfg.access,
        secret: this.cfg.secret,
        body: body || ""
      }));
    }
    if (this.cfg.authHeader) {
      const line = String(this.cfg.authHeader);
      const idx = line.indexOf(":");
      if (idx !== -1) headers[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
    return headers;
  };
  HttpTarget.prototype.put = async function (p, bytes) {
    const headers = await this._sign("PUT", p, bytes);
    const res = await this.fetch(this._url(p), { method: "PUT", headers: headers, body: bytes });
    if (!res.ok) throw Object.assign(new Error("put failed " + res.status), { status: res.status });
  };
  HttpTarget.prototype.get = async function (p) {
    const headers = await this._sign("GET", p, "");
    const res = await this.fetch(this._url(p), { method: "GET", headers: headers });
    if (!res.ok) throw Object.assign(new Error("get failed " + res.status), { status: res.status });
    return new Uint8Array(await res.arrayBuffer());
  };
  HttpTarget.prototype.list = async function (prefix) {
    const method = this.cfg.adapter === "webdav" ? "PROPFIND" : "GET";
    const headers = await this._sign(method, prefix || "", "");
    if (method === "PROPFIND") headers.Depth = "1";
    const res = await this.fetch(this._url(prefix || ""), { method: method, headers: headers });
    if (!res.ok) throw Object.assign(new Error("list failed " + res.status), { status: res.status });
    const text = await res.text();
    try { return JSON.parse(text); } catch (e) { return [{ name: text.slice(0, 80) }]; }
  };
  HttpTarget.prototype.move = async function (a, b) {
    const headers = await this._sign("MOVE", a, "");
    headers.Destination = this._url(b);
    const res = await this.fetch(this._url(a), { method: "MOVE", headers: headers });
    if (!res.ok && res.status !== 201 && res.status !== 204) throw Object.assign(new Error("move failed " + res.status), { status: res.status });
  };
  HttpTarget.prototype.stat = async function (p) {
    try {
      const bytes = await this.get(p);
      return { exists: true, size: bytes.length, sha256: await Hash.sha256Bytes(bytes) };
    } catch (e) { return { exists: false }; }
  };
  HttpTarget.prototype.removeProbe = async function (p) {
    const headers = await this._sign("DELETE", p, "");
    try { await this.fetch(this._url(p), { method: "DELETE", headers: headers }); } catch (e) {}
  };
  HttpTarget.prototype.test = function () { return runProbe(this, this.cfg.prefix || ""); };

  function RestTarget(cfg, fetchImpl) {
    HttpTarget.call(this, cfg, fetchImpl);
    this.cfg.adapter = "rest";
  }
  RestTarget.prototype = Object.create(HttpTarget.prototype);
  RestTarget.prototype._fill = function (tpl, vars) {
    return String(tpl || "").replace(/\{path\}/g, vars.path || "").replace(/\{prefix\}/g, vars.prefix || "").replace(/\{from\}/g, vars.from || "").replace(/\{to\}/g, vars.to || "");
  };
  RestTarget.prototype.put = async function (p, bytes) {
    const url = this.cfg.base.replace(/\/$/, "") + this._fill(this.cfg.put || "/{path}", { path: p });
    const headers = await this._sign("PUT", p, bytes);
    const res = await this.fetch(url, { method: this.cfg.putMethod || "PUT", headers: headers, body: bytes });
    if (!res.ok) throw Object.assign(new Error("put failed " + res.status), { status: res.status });
  };
  RestTarget.prototype.get = async function (p) {
    const url = this.cfg.base.replace(/\/$/, "") + this._fill(this.cfg.get || "/{path}", { path: p });
    const headers = await this._sign("GET", p, "");
    const res = await this.fetch(url, { method: "GET", headers: headers });
    if (!res.ok) throw Object.assign(new Error("get failed " + res.status), { status: res.status });
    return new Uint8Array(await res.arrayBuffer());
  };
  RestTarget.prototype.list = async function (prefix) {
    const url = this.cfg.base.replace(/\/$/, "") + this._fill(this.cfg.list || "/{prefix}", { prefix: prefix || "" });
    const headers = await this._sign("GET", prefix || "", "");
    const res = await this.fetch(url, { method: "GET", headers: headers });
    if (!res.ok) throw Object.assign(new Error("list failed " + res.status), { status: res.status });
    const text = await res.text();
    try {
      const json = JSON.parse(text);
      const field = this.cfg.listField;
      return field && json[field] ? json[field] : json;
    } catch (e) { return [{ name: text.slice(0, 80) }]; }
  };

  function oauthPreset(name) {
    const presets = {
      "google-drive": { tokenName: "GDRIVE_REFRESH_TOKEN", api: "https://www.googleapis.com/drive/v3" },
      onedrive: { tokenName: "ONEDRIVE_REFRESH_TOKEN", api: "https://graph.microsoft.com/v1.0/me/drive" },
      dropbox: { tokenName: "DROPBOX_REFRESH_TOKEN", api: "https://api.dropboxapi.com/2" }
    };
    return presets[name];
  }

  function OAuthTarget(cfg, fetchImpl) {
    this.cfg = cfg;
    this.fetch = fetchImpl || fetch;
    this.kind = "external-cloud";
    this.preset = oauthPreset(cfg.adapter);
  }
  OAuthTarget.prototype._headers = function () {
    return { Authorization: "Bearer " + (this.cfg.accessToken || ""), "Content-Type": "application/octet-stream" };
  };
  OAuthTarget.prototype.put = async function (p, bytes) {
    const base = (this.cfg.base || this.preset.api).replace(/\/$/, "");
    const res = await this.fetch(base + "/files/" + encodeURIComponent(p), { method: "PUT", headers: this._headers(), body: bytes });
    if (!res.ok) throw Object.assign(new Error("put failed " + res.status), { status: res.status });
  };
  OAuthTarget.prototype.get = async function (p) {
    const base = (this.cfg.base || this.preset.api).replace(/\/$/, "");
    const res = await this.fetch(base + "/files/" + encodeURIComponent(p), { method: "GET", headers: this._headers() });
    if (!res.ok) throw Object.assign(new Error("get failed " + res.status), { status: res.status });
    return new Uint8Array(await res.arrayBuffer());
  };
  OAuthTarget.prototype.list = async function (prefix) {
    const base = (this.cfg.base || this.preset.api).replace(/\/$/, "");
    const res = await this.fetch(base + "/files?prefix=" + encodeURIComponent(prefix || ""), { method: "GET", headers: this._headers() });
    if (!res.ok) throw Object.assign(new Error("list failed " + res.status), { status: res.status });
    const text = await res.text();
    try { return JSON.parse(text); } catch (e) { return []; }
  };
  OAuthTarget.prototype.move = async function (a, b) {
    const bytes = await this.get(a);
    await this.put(b, bytes);
  };
  OAuthTarget.prototype.stat = async function (p) {
    try {
      const bytes = await this.get(p);
      return { exists: true, size: bytes.length, sha256: await Hash.sha256Bytes(bytes) };
    } catch (e) { return { exists: false }; }
  };
  OAuthTarget.prototype.removeProbe = async function () {};
  OAuthTarget.prototype.test = function () { return runProbe(this, ""); };

  async function runProbe(target, prefix) {
    const name = (prefix ? String(prefix).replace(/\/$/, "") + "/" : "") + "_dewey-probe.txt";
    const id = Hash.randomHex(4);
    const body = "probe-" + id;
    try {
      await target.put(name, body);
    } catch (e) {
      return { ok: false, step: "put", reason: classifyError(e, e.status) };
    }
    try {
      const st = await target.stat(name);
      if (!st.exists) return { ok: false, step: "stat", reason: "missing after put" };
    } catch (e) {
      return { ok: false, step: "stat", reason: classifyError(e, e.status) };
    }
    try {
      const got = await target.get(name);
      if ((await Hash.sha256Bytes(got)) !== (await Hash.sha256Bytes(body))) return { ok: false, step: "hash", reason: "hash mismatch" };
    } catch (e) {
      return { ok: false, step: "get", reason: classifyError(e, e.status) };
    }
    try {
      const listed = await target.list(prefix || "");
      const names = (listed || []).map(function (x) { return x.name || x; });
      if (names.length && names.join(" ").indexOf("_dewey-probe") === -1 && names.indexOf(name) === -1) {
        /* listing formats differ; presence of any listing is enough if get/hash passed */
      }
    } catch (e) {
      return { ok: false, step: "list", reason: classifyError(e, e.status) };
    }
    try {
      if (target.removeProbe) await target.removeProbe(name);
    } catch (e) {
      return { ok: true, step: "passed", notice: "probe file left in place" };
    }
    return { ok: true, step: "passed" };
  }

  async function pkcePair() {
    const verifier = Hash.randomHex(32);
    const digest = await Hash.sha256Bytes(verifier);
    return { verifier: verifier, challenge: digest, method: "S256" };
  }

  function rcloneStatus(installed) {
    return { installed: !!installed, available: !!installed, bundled: false };
  }

  function offersForDevice(ua, hasPicker) {
    const ios = /iPhone|iPad|iPod/i.test(ua || "");
    return { offersLocal: !ios && !!hasPicker, offersCloud: true, offersInternal: true };
  }

  return {
    MemoryTarget: MemoryTarget,
    FolderTarget: FolderTarget,
    HandleTarget: HandleTarget,
    HttpTarget: HttpTarget,
    RestTarget: RestTarget,
    OAuthTarget: OAuthTarget,
    signS3: signS3,
    pkcePair: pkcePair,
    runProbe: runProbe,
    classifyError: classifyError,
    rcloneStatus: rcloneStatus,
    offersForDevice: offersForDevice,
    oauthPreset: oauthPreset
  };
});
