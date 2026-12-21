(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyStorage = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  const Hash = (typeof module === "object" && module.exports) ? require("./hash") : root.DeweyHash;
  const Names = (typeof module === "object" && module.exports) ? require("./names") : root.DeweyNames;

  function MemoryStore() {
    this.kind = "memory";
    this.files = {};
  }
  MemoryStore.prototype.list = async function () {
    return Object.keys(this.files).sort();
  };
  MemoryStore.prototype.read = async function (path) {
    if (!(path in this.files)) throw new Error("missing " + path);
    return this.files[path].slice();
  };
  MemoryStore.prototype.hash = async function (path) {
    if (!(path in this.files)) return null;
    return Hash.sha256Bytes(this.files[path]);
  };
  MemoryStore.prototype.write = async function (path, bytes, expectedSha) {
    const check = Names.checkPath(path);
    if (!check.ok) throw Object.assign(new Error(check.message), { rule: check.rule });
    const existing = Object.keys(this.files);
    const collide = Names.findCaseCollision(path, existing);
    if (collide) throw Object.assign(new Error("Case collision with " + collide), { rule: "case-collision" });
    if (expectedSha && this.files[path]) {
      const cur = await Hash.sha256Bytes(this.files[path]);
      if (cur !== expectedSha) throw Object.assign(new Error("stale hash"), { code: 409, currentSha: cur });
    }
    this.files[path] = Hash.toBytes(bytes).slice();
  };
  MemoryStore.prototype.move = async function (from, to) {
    const data = await this.read(from);
    await this.write(to, data);
    delete this.files[from];
  };
  MemoryStore.prototype.remove = async function (path) {
    delete this.files[path];
  };

  function openIdb() {
    return new Promise(function (resolve, reject) {
      const req = indexedDB.open("dewey-files", 1);
      req.onupgradeneeded = function () {
        const db = req.result;
        if (!db.objectStoreNames.contains("files")) db.createObjectStore("files", { keyPath: "path" });
        if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv", { keyPath: "key" });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }

  function IdbStore() {
    this.kind = "indexeddb";
    this.db = null;
  }
  IdbStore.prototype.init = async function () {
    this.db = await openIdb();
  };
  IdbStore.prototype._tx = function (store, mode) {
    return this.db.transaction(store, mode).objectStore(store);
  };
  IdbStore.prototype.list = function () {
    const self = this;
    return new Promise(function (resolve, reject) {
      const req = self._tx("files", "readonly").getAllKeys();
      req.onsuccess = function () { resolve((req.result || []).map(String).sort()); };
      req.onerror = function () { reject(req.error); };
    });
  };
  IdbStore.prototype.read = function (path) {
    const self = this;
    return new Promise(function (resolve, reject) {
      const req = self._tx("files", "readonly").get(path);
      req.onsuccess = function () {
        if (!req.result) reject(new Error("missing " + path));
        else resolve(Hash.toBytes(req.result.bytes));
      };
      req.onerror = function () { reject(req.error); };
    });
  };
  IdbStore.prototype.hash = async function (path) {
    try { return Hash.sha256Bytes(await this.read(path)); }
    catch (e) { return null; }
  };
  IdbStore.prototype.write = async function (path, bytes, expectedSha) {
    const check = Names.checkPath(path);
    if (!check.ok) throw Object.assign(new Error(check.message), { rule: check.rule });
    const existing = await this.list();
    const collide = Names.findCaseCollision(path, existing);
    if (collide) throw Object.assign(new Error("Case collision with " + collide), { rule: "case-collision" });
    if (expectedSha) {
      const cur = await this.hash(path);
      if (cur && cur !== expectedSha) throw Object.assign(new Error("stale hash"), { code: 409, currentSha: cur });
    }
    const rec = { path: path, bytes: Hash.toBytes(bytes).slice(), sha256: await Hash.sha256Bytes(bytes) };
    const self = this;
    await new Promise(function (resolve, reject) {
      const req = self._tx("files", "readwrite").put(rec);
      req.onsuccess = function () { resolve(); };
      req.onerror = function () { reject(req.error); };
    });
  };
  IdbStore.prototype.move = async function (from, to) {
    const data = await this.read(from);
    await this.write(to, data);
    const self = this;
    await new Promise(function (resolve, reject) {
      const req = self._tx("files", "readwrite").delete(from);
      req.onsuccess = function () { resolve(); };
      req.onerror = function () { reject(req.error); };
    });
  };

  async function opfsAvailable() {
    try {
      if (!navigator.storage || !navigator.storage.getDirectory) return false;
      const rootDir = await navigator.storage.getDirectory();
      await rootDir.getDirectoryHandle("dewey-probe", { create: true });
      return true;
    } catch (e) {
      return false;
    }
  }

  function OpfsStore() {
    this.kind = "opfs";
    this.root = null;
  }
  OpfsStore.prototype.init = async function () {
    const rootDir = await navigator.storage.getDirectory();
    this.root = await rootDir.getDirectoryHandle("dewey", { create: true });
  };
  OpfsStore.prototype._walk = async function (dir, prefix, out) {
    for await (const [name, handle] of dir.entries()) {
      const path = prefix ? prefix + "/" + name : name;
      if (handle.kind === "directory") await this._walk(handle, path, out);
      else out.push(path);
    }
  };
  OpfsStore.prototype.list = async function () {
    const out = [];
    await this._walk(this.root, "", out);
    return out.sort();
  };
  OpfsStore.prototype._dirFor = async function (path, create) {
    const parts = path.split("/");
    parts.pop();
    let dir = this.root;
    for (let i = 0; i < parts.length; i++) {
      dir = await dir.getDirectoryHandle(parts[i], { create: !!create });
    }
    return dir;
  };
  OpfsStore.prototype.read = async function (path) {
    const dir = await this._dirFor(path, false);
    const fh = await dir.getFileHandle(path.split("/").pop());
    const file = await fh.getFile();
    return new Uint8Array(await file.arrayBuffer());
  };
  OpfsStore.prototype.hash = async function (path) {
    try { return Hash.sha256Bytes(await this.read(path)); }
    catch (e) { return null; }
  };
  OpfsStore.prototype.write = async function (path, bytes, expectedSha) {
    const check = Names.checkPath(path);
    if (!check.ok) throw Object.assign(new Error(check.message), { rule: check.rule });
    const existing = await this.list();
    const collide = Names.findCaseCollision(path, existing);
    if (collide) throw Object.assign(new Error("Case collision with " + collide), { rule: "case-collision" });
    if (expectedSha) {
      const cur = await this.hash(path);
      if (cur && cur !== expectedSha) throw Object.assign(new Error("stale hash"), { code: 409, currentSha: cur });
    }
    const dir = await this._dirFor(path, true);
    const name = path.split("/").pop();
    const tmp = name + ".tmp-write";
    const fh = await dir.getFileHandle(tmp, { create: true });
    const w = await fh.createWritable();
    await w.write(Hash.toBytes(bytes));
    await w.close();
    const dest = await dir.getFileHandle(name, { create: true });
    const w2 = await dest.createWritable();
    const tmpFile = await (await dir.getFileHandle(tmp)).getFile();
    await w2.write(await tmpFile.arrayBuffer());
    await w2.close();
    await dir.removeEntry(tmp);
  };
  OpfsStore.prototype.move = async function (from, to) {
    const data = await this.read(from);
    await this.write(to, data);
    const dir = await this._dirFor(from, false);
    await dir.removeEntry(from.split("/").pop());
  };

  function FolderStore(dirHandle) {
    this.kind = "folder";
    this.root = dirHandle;
  }
  FolderStore.prototype._walk = OpfsStore.prototype._walk;
  FolderStore.prototype.list = OpfsStore.prototype.list;
  FolderStore.prototype._dirFor = OpfsStore.prototype._dirFor;
  FolderStore.prototype.read = OpfsStore.prototype.read;
  FolderStore.prototype.hash = OpfsStore.prototype.hash;
  FolderStore.prototype.write = OpfsStore.prototype.write;
  FolderStore.prototype.move = OpfsStore.prototype.move;

  function ModeBStore(token) {
    this.kind = "modeb";
    this.token = token;
  }
  ModeBStore.prototype._headers = function (extra) {
    const h = { "X-Dewey-Token": this.token };
    Object.keys(extra || {}).forEach(function (k) { h[k] = extra[k]; });
    return h;
  };
  ModeBStore.prototype.list = async function () {
    const res = await fetch("/api/list", { headers: this._headers() });
    if (!res.ok) throw new Error("Mode B list failed");
    const data = await res.json();
    return (data.files || []).map(function (f) { return f.path; }).sort();
  };
  ModeBStore.prototype.read = async function (path) {
    const res = await fetch("/api/read?path=" + encodeURIComponent(path), { headers: this._headers() });
    if (!res.ok) throw new Error("missing " + path);
    return new Uint8Array(await res.arrayBuffer());
  };
  ModeBStore.prototype.hash = async function (path) {
    try { return Hash.sha256Bytes(await this.read(path)); }
    catch (e) { return null; }
  };
  ModeBStore.prototype.write = async function (path, bytes, expectedSha) {
    const check = Names.checkPath(path);
    if (!check.ok) throw Object.assign(new Error(check.message), { rule: check.rule });
    const raw = Hash.toBytes(bytes);
    let content = "";
    let contentB64 = "";
    try { content = Hash.decodeUtf8(raw); }
    catch (e) { contentB64 = btoa(String.fromCharCode.apply(null, Array.from(raw))); }
    const res = await fetch("/api/write", {
      method: "PUT",
      headers: this._headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ path: path, content: contentB64 ? "" : content, content_b64: contentB64 || undefined, expectedSha: expectedSha || undefined, actor: "owner" })
    });
    if (res.status === 409) {
      const data = await res.json();
      throw Object.assign(new Error("stale hash"), { code: 409, currentSha: data.currentSha });
    }
    if (!res.ok) throw new Error("Mode B write failed");
  };
  ModeBStore.prototype.move = async function (from, to) {
    const res = await fetch("/api/move", {
      method: "POST",
      headers: this._headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ from: from, to: to })
    });
    if (!res.ok) throw new Error("Mode B move failed");
  };
  ModeBStore.prototype.events = async function (since) {
    const res = await fetch("/api/events?since=" + encodeURIComponent(since || 0), { headers: this._headers() });
    if (!res.ok) return { revision: since || 0, changed: [] };
    return res.json();
  };

  async function pickPersistentStore() {
    if (typeof navigator === "undefined") return new MemoryStore();
    if (await opfsAvailable()) {
      const s = new OpfsStore();
      await s.init();
      return s;
    }
    if (typeof indexedDB !== "undefined") {
      try {
        const s = new IdbStore();
        await s.init();
        return s;
      } catch (e) {}
    }
    return new MemoryStore();
  }

  return {
    MemoryStore: MemoryStore,
    IdbStore: IdbStore,
    OpfsStore: OpfsStore,
    FolderStore: FolderStore,
    ModeBStore: ModeBStore,
    pickPersistentStore: pickPersistentStore,
    opfsAvailable: opfsAvailable
  };
});
