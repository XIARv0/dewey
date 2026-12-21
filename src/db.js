(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyDb = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  const Schema = (typeof module === "object" && module.exports) ? require("./schema") : root.DeweySchema;
  const Hash = (typeof module === "object" && module.exports) ? require("./hash") : root.DeweyHash;
  const Front = (typeof module === "object" && module.exports) ? require("./frontmatter") : root.DeweyFrontmatter;
  const Chunk = (typeof module === "object" && module.exports) ? require("./chunk") : root.DeweyChunk;
  const Search = (typeof module === "object" && module.exports) ? require("./search") : root.DeweySearch;
  const Vectors = (typeof module === "object" && module.exports) ? require("./vectors") : root.DeweyVectors;

  function kindOf(path) {
    if (path === "core/soul.md") return "soul";
    if (path.startsWith("core/notes/")) return "note";
    if (path.endsWith("/fence.md") || path === "fence.md") return "fence";
    if (path.startsWith("core/business/")) return "business";
    if (path.endsWith("/SKILL.md")) return "skill";
    if (path.endsWith("lessons.md") || path.endsWith("lessons.pending.md")) return "lesson";
    if (path.startsWith("workflows/") && path.endsWith("CONTEXT.md")) return "stage";
    if (path.startsWith("runs/") || path.indexOf("/runs/") !== -1) return "run";
    if (path.endsWith("CONTEXT.md")) return "context";
    if (path.startsWith("_proposed/")) return "proposal";
    if (path.startsWith("_archive/")) return "archive";
    if (path.startsWith("created/")) return "created";
    return "other";
  }

  function zoneOf(path) {
    return path.startsWith("created/") ? "created" : "brain";
  }

  function shouldChunk(path) {
    if (!Chunk.isTextPath(path)) return false;
    if (path.indexOf("_secrets/") === 0) return false;
    if (!path.startsWith("created/")) return true;
    if (path === "created/_index.jsonl" || path === "created/CONTEXT.md") return false;
    return path.startsWith("created/notes/") || path.startsWith("created/projects/") || path.startsWith("created/websites/");
  }

  function DeweyIndex(sqlite3) {
    this.sqlite3 = sqlite3;
    this.db = new sqlite3.oo1.DB(":memory:");
    this.db.exec(Schema.SQL);
    this.upgradeSchema();
    this.rechunkCount = 0;
    this.vectorCache = null;
    this.vectorCacheModel = null;
  }

  DeweyIndex.prototype.exec = function (sql, bind) {
    return this.db.exec({ sql: sql, bind: bind });
  };

  DeweyIndex.prototype.select = function (sql, bind) {
    return this.db.selectObjects(sql, bind);
  };

  DeweyIndex.prototype.metaGet = function (key) {
    const rows = this.select("SELECT value FROM meta WHERE key = ?", [key]);
    return rows.length ? rows[0].value : null;
  };

  DeweyIndex.prototype.metaSet = function (key, value) {
    this.db.exec({
      sql: "INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      bind: [key, String(value)]
    });
  };

  DeweyIndex.prototype.upgradeSchema = function () {
    const cols = this.select("PRAGMA table_info(files)");
    const hasZone = cols.some(function (c) { return c.name === "zone"; });
    if (cols.length && !hasZone) this.db.exec("ALTER TABLE files ADD COLUMN zone TEXT NOT NULL DEFAULT 'brain'");
    this.db.exec(Schema.SQL);
    this.metaSet("schema_version", String(Schema.VERSION));
  };

  DeweyIndex.prototype.initMeta = function () {
    if (!this.metaGet("schema_version")) this.metaSet("schema_version", String(Schema.VERSION));
    if (!this.metaGet("chunker_version")) this.metaSet("chunker_version", "1");
    if (!this.metaGet("tokenizer")) this.metaSet("tokenizer", "porter unicode61 remove_diacritics 2");
    if (!this.metaGet("built_at")) this.metaSet("built_at", new Date().toISOString());
  };

  DeweyIndex.prototype.deleteFileIndex = function (path) {
    const chunks = this.select("SELECT chunk_id FROM chunks WHERE path = ?", [path]);
    chunks.forEach(function (c) {
      this.db.exec({ sql: "DELETE FROM chunks_fts WHERE rowid = ?", bind: [c.chunk_id] });
    }, this);
    this.db.exec({ sql: "DELETE FROM chunks WHERE path = ?", bind: [path] });
    this.db.exec({ sql: "DELETE FROM files WHERE path = ?", bind: [path] });
    this.vectorCache = null;
  };

  DeweyIndex.prototype.indexFile = async function (path, bytes) {
    const data = Hash.toBytes(bytes);
    const sha = await Hash.sha256Bytes(data);
    const existing = this.select("SELECT sha256 FROM files WHERE path = ?", [path]);
    if (existing.length && existing[0].sha256 === sha) return { skipped: true, sha256: sha };

    const movedFrom = this.findMoveSource(path, sha);
    if (movedFrom) {
      this.applyMove(movedFrom, path);
      return { moved: true, from: movedFrom, sha256: sha };
    }

    this.deleteFileIndex(path);
    const archived = path.startsWith("_archive/") ? 1 : 0;
    let title = path.split("/").pop();
    let business = null;
    let priv = 0;
    let fmJson = null;
    let tags = "";
    let body = "";
    let text = "";
    const texty = Chunk.isTextPath(path);
    if (texty) {
      text = Hash.decodeUtf8(data);
      if (/\.md$/i.test(path)) {
        const parsed = Front.split(text);
        if (!parsed.invalid) {
          fmJson = JSON.stringify(parsed.frontmatter);
          if (parsed.frontmatter.title) title = String(parsed.frontmatter.title);
          if (parsed.frontmatter.business) business = String(parsed.frontmatter.business);
          priv = parsed.frontmatter.private === true ? 1 : 0;
          tags = Front.tagsOf(parsed.frontmatter);
          body = parsed.body;
        } else {
          body = text;
        }
      } else {
        body = text;
      }
    }
    if (!business && path.startsWith("core/business/")) {
      const slug = path.split("/")[2];
      if (slug && slug !== "CONTEXT.md") business = slug;
    }

    this.db.exec({
      sql: "INSERT INTO files(path, sha256, size, kind, title, business, private, archived, frontmatter, indexed_at, zone) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
      bind: [path, sha, data.length, kindOf(path), title, business, priv, archived, fmJson, new Date().toISOString(), zoneOf(path)]
    });

    if (path === "created/_index.jsonl") this.indexCatalog(texty ? Hash.decodeUtf8(data) : "");

    if (shouldChunk(path)) {
      const chunks = Chunk.chunkFile(path, text, body);
      this.rechunkCount += 1;
      for (let i = 0; i < chunks.length; i++) {
        const ch = chunks[i];
        const chunkSha = await Hash.sha256Bytes((ch.heading_path || "") + ch.text);
        this.db.exec({
          sql: "INSERT INTO chunks(path, ord, heading_path, anchor, text, chunk_sha256, token_est) VALUES (?,?,?,?,?,?,?)",
          bind: [path, i, ch.heading_path, ch.anchor, ch.text, chunkSha, ch.token_est]
        });
        const idRows = this.select("SELECT chunk_id FROM chunks WHERE path = ? AND ord = ?", [path, i]);
        const chunkId = idRows[0].chunk_id;
        this.db.exec({
          sql: "INSERT INTO chunks_fts(rowid, title, heading_path, text, tags) VALUES (?,?,?,?,?)",
          bind: [chunkId, title, ch.heading_path || "", ch.text, tags]
        });
      }
    }
    this.vectorCache = null;
    return { skipped: false, sha256: sha };
  };

  DeweyIndex.prototype.findMoveSource = function (newPath, sha) {
    const missing = this._missingPaths || [];
    for (let i = 0; i < missing.length; i++) {
      const old = missing[i];
      const rows = this.select("SELECT sha256 FROM files WHERE path = ?", [old]);
      if (rows.length && rows[0].sha256 === sha) return old;
    }
    return null;
  };

  DeweyIndex.prototype.applyMove = function (from, to) {
    const archived = to.startsWith("_archive/") ? 1 : 0;
    const row = this.select("SELECT * FROM files WHERE path = ?", [from])[0];
    if (!row) return;
    this.db.exec("PRAGMA foreign_keys = OFF");
    this.db.exec({
      sql: "INSERT INTO files(path, sha256, size, kind, title, business, private, archived, frontmatter, indexed_at, zone) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
      bind: [to, row.sha256, row.size, kindOf(to), row.title, row.business, row.private, archived, row.frontmatter, row.indexed_at, zoneOf(to)]
    });
    this.db.exec({ sql: "UPDATE chunks SET path = ? WHERE path = ?", bind: [to, from] });
    this.db.exec({ sql: "DELETE FROM files WHERE path = ?", bind: [from] });
    this.db.exec("PRAGMA foreign_keys = ON");
    this._missingPaths = (this._missingPaths || []).filter(function (p) { return p !== from; });
    this.vectorCache = null;
  };

  DeweyIndex.prototype.scan = async function (fileMap) {
    this.rechunkCount = 0;
    const paths = Object.keys(fileMap).sort();
    const indexed = this.select("SELECT path, sha256 FROM files");
    const indexedMap = {};
    indexed.forEach(function (r) { indexedMap[r.path] = r.sha256; });
    const live = {};
    paths.forEach(function (p) { live[p] = true; });
    this._missingPaths = indexed.filter(function (r) { return !live[r.path]; }).map(function (r) { return r.path; });

    for (let i = 0; i < paths.length; i++) {
      const path = paths[i];
      await this.indexFile(path, fileMap[path]);
    }
    const stillMissing = this._missingPaths.slice();
    stillMissing.forEach(function (p) { this.deleteFileIndex(p); }, this);
    this._missingPaths = [];
    return { rechunkCount: this.rechunkCount };
  };

  DeweyIndex.prototype.indexCatalog = function (text) {
    this.db.exec("DELETE FROM created_fts");
    this.db.exec("DELETE FROM created_fts_map");
    this.db.exec("DELETE FROM created_items");
    const latest = {};
    String(text || "").split(/\n/).forEach(function (line) {
      if (!line.trim()) return;
      try { latest[JSON.parse(line).id] = JSON.parse(line); } catch (e) {}
    });
    Object.keys(latest).forEach(function (id) {
      const item = latest[id];
      this.db.exec({
        sql: "INSERT INTO created_items(id, title, category, kind, business, tags, summary, run_id, skill, agent, sha256, size, media_type, private, storage_target, storage_type, location, local_path, status, created) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        bind: [item.id, item.title || "", item.category || "", item.kind || "file", item.business, JSON.stringify(item.tags || []), item.summary || "", item.run_id, item.skill, item.agent, item.sha256 || "", item.size || 0, item.media_type, item.private ? 1 : 0, (item.storage && item.storage.target) || "internal", (item.storage && item.storage.type) || "internal", (item.storage && item.storage.location) || "", item.local_path, item.status || "stored", item.created || ""]
      });
      this.db.exec({
        sql: "INSERT INTO created_fts(title, category, business, tags, summary, run_id, sha256, storage) VALUES (?,?,?,?,?,?,?,?)",
        bind: [item.title || "", item.category || "", item.business || "", (item.tags || []).join(" "), item.summary || "", item.run_id || "", item.sha256 || "", [item.storage && item.storage.target, item.storage && item.storage.type, item.storage && item.storage.location].join(" ")]
      });
      const rowid = this.select("SELECT last_insert_rowid() AS id")[0].id;
      this.db.exec({ sql: "INSERT INTO created_fts_map(fts_rowid, id) VALUES (?,?)", bind: [rowid, item.id] });
    }, this);
  };

  DeweyIndex.prototype.searchCreated = function (query, opts) {
    opts = opts || {};
    const fts = Search.toFtsQuery(query);
    if (!fts) return [];
    const includePrivate = opts.includePrivate === false ? 0 : 1;
    const business = opts.business || null;
    try {
      return this.select(
        `SELECT i.* FROM created_fts f
         JOIN created_fts_map m ON m.fts_rowid = f.rowid
         JOIN created_items i ON i.id = m.id
         WHERE created_fts MATCH ?
           AND (? = 1 OR i.private = 0)
           AND (? IS NULL OR i.business IS NULL OR i.business = ? OR i.business = 'shared')
         LIMIT 50`,
        [fts, includePrivate, business, business]
      );
    } catch (e) {
      return [];
    }
  };

  DeweyIndex.prototype.rebuild = async function (fileMap) {
    this.db.exec("DELETE FROM chunks_fts");
    this.db.exec("DELETE FROM chunks_vec");
    this.db.exec("DELETE FROM chunks");
    this.db.exec("DELETE FROM files");
    this.db.exec("DELETE FROM created_fts");
    this.db.exec("DELETE FROM created_fts_map");
    this.db.exec("DELETE FROM created_items");
    this.vectorCache = null;
    return this.scan(fileMap);
  };

  DeweyIndex.prototype.searchBm25 = function (query, opts) {
    opts = opts || {};
    const fts = Search.toFtsQuery(query);
    if (!fts) return [];
    const includePrivate = opts.includePrivate === false ? 0 : 1;
    const business = opts.business || null;
    const sql = `
      SELECT c.chunk_id, c.path, c.heading_path, c.ord, c.text, bm25(chunks_fts, 4.0, 2.0, 1.0, 3.0) AS score
      FROM chunks_fts JOIN chunks c ON c.chunk_id = chunks_fts.rowid
      JOIN files f ON f.path = c.path
      WHERE chunks_fts MATCH ?
        AND f.archived = 0
        AND (? = 1 OR f.private = 0)
        AND (? IS NULL OR f.business IS NULL OR f.business = ?)
      ORDER BY score
      LIMIT 50`;
    let rows;
    try {
      rows = this.select(sql, [fts, includePrivate, business, business]);
    } catch (e) {
      return [];
    }
    return rows.map(function (r, i) {
      return {
        chunk_id: r.chunk_id,
        path: r.path,
        heading_path: r.heading_path,
        ord: r.ord,
        text: r.text,
        snippet: Search.snippet(r.text, query),
        bm25_rank: i + 1,
        score: r.score
      };
    });
  };

  DeweyIndex.prototype.putVector = function (chunkId, modelId, vector, dtype) {
    const packed = Vectors.packVector(vector, dtype || "int8");
    const chunk = this.select("SELECT chunk_sha256 FROM chunks WHERE chunk_id = ?", [chunkId])[0];
    if (!chunk) throw new Error("unknown chunk");
    this.db.exec({
      sql: "INSERT INTO chunks_vec(chunk_id, model_id, dims, dtype, vec, scale, norm, source_sha256) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(chunk_id, model_id) DO UPDATE SET dims=excluded.dims, dtype=excluded.dtype, vec=excluded.vec, scale=excluded.scale, norm=excluded.norm, source_sha256=excluded.source_sha256",
      bind: [chunkId, modelId, packed.dims, packed.dtype, packed.vec, packed.scale, packed.norm, chunk.chunk_sha256]
    });
    this.vectorCache = null;
  };

  DeweyIndex.prototype.searchVectors = function (queryVec, modelId, opts) {
    opts = opts || {};
    const includePrivate = opts.includePrivate === false ? 0 : 1;
    const business = opts.business || null;
    const rows = this.select(
      `SELECT v.chunk_id, v.dims, v.dtype, v.vec, v.scale, v.norm, c.path, c.heading_path, c.ord, c.text
       FROM chunks_vec v
       JOIN chunks c ON c.chunk_id = v.chunk_id
       JOIN files f ON f.path = c.path
       WHERE v.model_id = ?
         AND f.archived = 0
         AND (? = 1 OR f.private = 0)
         AND (? IS NULL OR f.business IS NULL OR f.business = ?)`,
      [modelId, includePrivate, business, business]
    );
    const decoded = rows.map(function (r) {
      let vec = r.vec;
      if (vec && !(vec instanceof Uint8Array)) vec = new Uint8Array(vec);
      return {
        chunk_id: r.chunk_id,
        dims: r.dims,
        dtype: r.dtype,
        vec: vec,
        scale: r.scale,
        norm: r.norm,
        path: r.path,
        heading_path: r.heading_path,
        ord: r.ord,
        text: r.text
      };
    });
    const hits = Vectors.searchExact(queryVec, decoded, 50);
    return hits.map(function (h, i) {
      return {
        chunk_id: h.chunk_id,
        path: h.row.path,
        heading_path: h.row.heading_path,
        ord: h.row.ord,
        text: h.row.text,
        snippet: Search.snippet(h.row.text, ""),
        vector_rank: i + 1,
        score: h.score
      };
    });
  };

  DeweyIndex.prototype.search = function (query, opts) {
    opts = opts || {};
    const bm25 = this.searchBm25(query, opts);
    const created = this.searchCreated(query, opts);
    const model = this.metaGet("active_embed_model");
    if (!model || !opts.queryVector) {
      return {
        mode: "bm25",
        note: "No embedding model is configured. Search is keyword (BM25) only.",
        results: bm25,
        created: created
      };
    }
    const vec = this.searchVectors(opts.queryVector, model, opts);
    return { mode: "hybrid", note: "", results: Search.rrfFuse(bm25, vec, 60), created: created };
  };

  DeweyIndex.prototype.setEmbedModel = function (modelId, dims) {
    const prev = this.metaGet("active_embed_model");
    this.metaSet("active_embed_model", modelId || "");
    this.metaSet("active_embed_dims", dims == null ? "" : String(dims));
    this.vectorCache = null;
    return { previous: prev, stale: true };
  };

  DeweyIndex.prototype.staleChunks = function (modelId) {
    return this.select(
      `SELECT c.chunk_id, c.path, c.chunk_sha256
       FROM chunks c
       LEFT JOIN chunks_vec v ON v.chunk_id = c.chunk_id AND v.model_id = ?
       WHERE v.chunk_id IS NULL OR v.source_sha256 <> c.chunk_sha256`,
      [modelId]
    );
  };

  DeweyIndex.prototype.dropOldModelVectors = function (keepModel) {
    this.db.exec({ sql: "DELETE FROM chunks_vec WHERE model_id <> ?", bind: [keepModel] });
    this.vectorCache = null;
  };

  DeweyIndex.prototype.exportBytes = function () {
    return this.sqlite3.capi.sqlite3_js_db_export(this.db);
  };

  DeweyIndex.prototype.close = function () {
    this.db.close();
  };

  async function loadSqlite(opts) {
    opts = opts || {};
    const init = opts.init || (typeof sqlite3InitModule !== "undefined" ? sqlite3InitModule : null);
    if (!init) throw new Error("sqlite3InitModule is missing");
    const wasmBinary = opts.wasmBinary;
    const config = {};
    if (wasmBinary) {
      config.wasmBinary = wasmBinary;
      config.instantiateWasm = function (imports, onSuccess) {
        WebAssembly.instantiate(wasmBinary, imports).then(function (r) {
          onSuccess(r.instance, r.module);
        });
        return {};
      };
    }
    return init(config);
  }

  return { DeweyIndex: DeweyIndex, loadSqlite: loadSqlite, kindOf: kindOf };
});
