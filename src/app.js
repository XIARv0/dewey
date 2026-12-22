(function () {
  const $ = function (id) { return document.getElementById(id); };
  const state = {
    store: null,
    folder: null,
    index: null,
    sqlite3: null,
    currentPath: null,
    currentSha: null,
    dirty: false,
    memoryOnly: false,
    persistGranted: false,
    lastExportAt: null,
    deviceId: null,
    wasmSha: null
  };

  function banner(text, bad) {
    const el = $("banner");
    if (!text) { el.className = "banner hidden"; el.textContent = ""; return; }
    el.className = "banner" + (bad ? " bad" : "");
    el.textContent = text;
  }

  function setStatus(text) { $("status").textContent = text; }

  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function loadAllFiles() {
    const paths = await state.store.list();
    const map = {};
    for (let i = 0; i < paths.length; i++) {
      const p = paths[i];
      if (DeweyZip.shouldSkipExport(p)) continue;
      map[p] = await state.store.read(p);
    }
    return map;
  }

  async function seedIfEmpty() {
    const paths = await state.store.list();
    if (paths.length) return;
    const tpl = window.DEWEY_TEMPLATE || {};
    const keys = Object.keys(tpl);
    for (let i = 0; i < keys.length; i++) {
      await state.store.write(keys[i], DeweyHash.utf8(tpl[keys[i]]));
    }
  }

  async function reindex() {
    const map = await loadAllFiles();
    await state.index.scan(map);
  }

  function notePaths(paths) {
    return paths.filter(function (p) {
      return p.startsWith("core/") || p.startsWith("skills/") || p.startsWith("workflows/") || p === "AGENTS.md" || p === "README.md";
    }).filter(function (p) { return /\.(md|txt|json|jsonl|conf)$/i.test(p); });
  }

  async function refreshList() {
    const paths = notePaths(await state.store.list());
    const ul = $("noteList");
    ul.innerHTML = "";
    paths.forEach(function (p) {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.textContent = p;
      if (p === state.currentPath) btn.className = "active";
      btn.onclick = function () { openPath(p); };
      li.appendChild(btn);
      ul.appendChild(li);
    });
  }

  async function openPath(path) {
    if (state.dirty && !confirm("Discard unsaved changes?")) return;
    const bytes = await state.store.read(path);
    const text = DeweyHash.decodeUtf8(bytes);
    state.currentPath = path;
    state.currentSha = await DeweyHash.sha256Bytes(bytes);
    state.openedText = text;
    state.dirty = false;
    $("pathField").value = path;
    $("editor").value = text;
    $("preview").innerHTML = DeweyMarkdown.render(text);
    await refreshList();
    setStatus("Opened " + path);
    showPane("note");
  }

  async function saveCurrent() {
    if (!state.currentPath) return;
    const path = $("pathField").value.trim();
    const check = DeweyNames.checkPath(path);
    if (!check.ok) {
      const slugParts = path.split("/").map(function (seg, i, arr) {
        return i === arr.length - 1 ? DeweyNames.slugify(seg.replace(/\.md$/i, "")) + (/\.md$/i.test(seg) ? ".md" : "") : DeweyNames.slugify(seg);
      });
      const suggested = slugParts.join("/");
      if (!confirm(check.message + "\nUse corrected name?\n" + suggested)) return;
      $("pathField").value = suggested;
      return saveCurrent();
    }
    const text = $("editor").value;
    const bytes = DeweyHash.utf8(text);
    try {
      await state.store.write(path, bytes, path === state.currentPath ? state.currentSha : null);
      if (state.folder && state.folder !== state.store) {
        try { await state.folder.write(path, bytes); } catch (e) { setStatus("Saved in browser storage. Folder write failed: " + e.message); }
      }
      state.currentPath = path;
      state.currentSha = await DeweyHash.sha256Bytes(bytes);
      state.dirty = false;
      await state.index.indexFile(path, bytes);
      await refreshList();
      setStatus("Saved " + path);
      maybeExportReminder();
    } catch (e) {
      if (e.code === 409) {
        const other = DeweyHash.decodeUtf8(await state.store.read(path));
        const merged = DeweyMerge.mergeFile({ base: state.openedText || "", local: text, other: other });
        if (merged.action === "keep-both") {
          const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
          const name = DeweyMerge.conflictName(path, stamp, state.deviceId || "device");
          await state.store.write(name, DeweyHash.utf8(merged.conflict || other));
          banner("Both versions kept. Conflict file " + name);
        } else {
          await state.store.write(path, DeweyHash.utf8(merged.text));
          state.currentSha = await DeweyHash.sha256Bytes(DeweyHash.utf8(merged.text));
          state.openedText = merged.text;
          $("editor").value = merged.text;
          setStatus("Merged " + path);
        }
        return;
      }
      banner(e.message + (e.rule ? " [" + e.rule + "]" : ""), true);
    }
  }

  async function newNote() {
    const title = prompt("Note title", "New note");
    if (!title) return;
    let slug = DeweyNames.slugify(title);
    const pathGuess = "core/notes/" + slug + ".md";
    const check = DeweyNames.checkPath(pathGuess);
    if (!check.ok) { banner(check.message, true); return; }
    const body = "---\ntitle: " + title.replace(/\n/g, " ") + "\nupdated: " + new Date().toISOString().slice(0, 10) + "\nprivate: false\ntags: []\n---\n# " + title + "\n\n";
    await state.store.write(pathGuess, DeweyHash.utf8(body));
    if (state.folder) try { await state.folder.write(pathGuess, DeweyHash.utf8(body)); } catch (e) {}
    await state.index.indexFile(pathGuess, DeweyHash.utf8(body));
    await openPath(pathGuess);
  }

  async function retireCurrent() {
    if (!state.currentPath) return;
    if (!confirm("Retire this file to _archive/?")) return;
    const dest = "_archive/" + state.currentPath;
    await state.store.move(state.currentPath, dest);
    if (state.folder) try { await state.folder.move(state.currentPath, dest); } catch (e) {}
    state.currentPath = null;
    $("editor").value = "";
    $("preview").innerHTML = "";
    await reindex();
    await refreshList();
  }

  async function runSearch() {
    const q = $("searchBox").value;
    const result = state.index.search(q, { includePrivate: true });
    $("searchNote").textContent = result.note || (result.mode === "hybrid" ? "Hybrid search" : "");
    const box = $("searchResults");
    box.innerHTML = "";
    (result.created || []).forEach(function (item) {
      const div = document.createElement("div");
      div.className = "result";
      div.innerHTML = "<strong>Created: " + DeweyMarkdown.escapeHtml(item.title || item.id) + "</strong><small>" +
        DeweyMarkdown.escapeHtml((item.category || "") + " · " + ((item.location || item.storage_target) || "")) + "</small>";
      box.appendChild(div);
    });
    result.results.forEach(function (r) {
      const div = document.createElement("div");
      div.className = "result";
      div.innerHTML = "<strong>" + DeweyMarkdown.escapeHtml(r.path) + "</strong><small>" +
        DeweyMarkdown.escapeHtml(r.heading_path || "") + "</small>" +
        DeweyMarkdown.escapeHtml(r.snippet || "");
      div.onclick = function () { openPath(r.path); showPane("note"); };
      box.appendChild(div);
    });
    if (!result.results.length) box.textContent = "No matches.";
  }

  function maybeExportReminder() {
    if (state.memoryOnly) {
      banner("Changes are only in memory. Export a .dewey.zip before closing.");
      return;
    }
    if (!state.lastExportAt) {
      banner("Changes are newer than the last export. Export a .dewey.zip to keep a copy.");
    }
  }

  async function exportZip(downloadNow) {
    $("exportCard").classList.remove("hidden");
    const map = await loadAllFiles();
    const textMap = {};
    Object.keys(map).forEach(function (p) {
      try { textMap[p] = DeweyHash.decodeUtf8(map[p]); } catch (e) { textMap[p] = ""; }
    });
    const profile = ($("exportProfile") && $("exportProfile").value) || "full";
    const business = ($("exportBusiness") && $("exportBusiness").value.trim()) || "";
    const includeHeavy = !$("exportHeavy") || $("exportHeavy").checked;
    const sizes = DeweyPacks.profileSizes(textMap, profile, business);
    const selected = DeweyPacks.selectProfile(textMap, profile, business, { includeHeavy: includeHeavy });
    const excluded = Object.keys(textMap).filter(function (p) { return selected[p] == null && !DeweyZip.shouldSkipExport(p); });
    $("exportSummary").textContent = profile + " · " + Object.keys(selected).length + " files · with heavy " + sizes.with_heavy + " · without heavy " + sizes.without_heavy +
      (excluded.length ? " · excluded " + excluded.slice(0, 8).join(", ") : "");
    if (selected["_secrets/.env"] != null) banner("This export includes your .env file. Anyone who receives it can read your secrets.");
    const hits = DeweyPacks.exportScan(selected);
    if (hits.length) {
      banner("Export stopped: secret scan hit in " + hits[0].path + " line " + hits[0].line, true);
      return;
    }
    const files = [];
    const paths = Object.keys(selected).sort();
    for (let i = 0; i < paths.length; i++) {
      const p = paths[i];
      const bytes = map[p] || DeweyHash.utf8(selected[p]);
      files.push({ path: p, bytes: bytes, sha256: await DeweyHash.sha256Bytes(bytes), size: bytes.length });
    }
    if (!downloadNow) return;
    const manifest = await DeweyZip.buildManifest(files, {
      kind: "live",
      deviceId: state.deviceId,
      profile: profile,
      exportId: DeweyHash.randomHex(4)
    });
    const entries = [{ path: "_dewey-manifest.txt", bytes: DeweyHash.utf8(manifest) }].concat(files);
    const zip = DeweyZip.writeStoredZip(entries);
    const blob = new Blob([zip], { type: "application/zip" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "dewey-export.dewey.zip";
    a.click();
    state.lastExportAt = Date.now();
    banner("");
    setStatus("Exported " + files.length + " files.");
    if (navigator.canShare && navigator.canShare({ files: [new File([blob], a.download)] })) {
      $("shareBtn").classList.remove("hidden");
      $("shareBtn").onclick = function () {
        navigator.share({ files: [new File([blob], a.download)], title: "Dewey export" });
      };
    }
  }

  async function importZip(file) {
    const buf = new Uint8Array(await file.arrayBuffer());
    let entries;
    try { entries = await DeweyZip.readZip(buf); }
    catch (e) { banner("Import rejected: " + e.message, true); return; }
    const existing = await state.store.list();
    const empty = existing.length === 0;
    const report = await DeweyImportSafety.inspectEntries(entries, empty ? [] : existing);
    report.notices.forEach(function (n) { console.log(n); });
    if (!report.ok) {
      banner("Import rejected: " + report.errors.join(" | "), true);
      return;
    }
    const bringBack = $("bringBack") && $("bringBack").checked;
    if (bringBack) {
      const live = {};
      const pack = {};
      for (let i = 0; i < existing.length; i++) {
        try { live[existing[i]] = DeweyHash.decodeUtf8(await state.store.read(existing[i])); } catch (e) { live[existing[i]] = ""; }
      }
      for (let i = 0; i < report.files.length; i++) {
        try { pack[report.files[i].path] = DeweyHash.decodeUtf8(report.files[i].bytes); } catch (e) { pack[report.files[i].path] = ""; }
      }
      const proposals = DeweyPacks.bringBack(live, pack);
      for (let i = 0; i < proposals.length; i++) {
        const pr = proposals[i];
        const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
        const body = "# Proposal\n\ntarget: " + pr.target + "\nkind: travel-pack\naction: " + pr.action + "\n\n## Proposed content\n" + (pack[pr.target] || "");
        await state.store.write("_proposed/" + stamp + "_" + DeweyHash.randomHex(4) + ".md", DeweyHash.utf8(body));
      }
      await refreshList();
      setStatus("Bring-back created " + proposals.length + " proposals. Nothing protected changed.");
      return;
    }
    if (!empty && !confirm("This Dewey already has files. Import will write files from the zip into the working copy. Continue?")) return;
    for (let i = 0; i < report.files.length; i++) {
      const f = report.files[i];
      await state.store.write(f.path, f.bytes);
      if (state.folder) try { await state.folder.write(f.path, f.bytes); } catch (e) {}
    }
    await reindex();
    await refreshList();
    banner("");
    setStatus("Imported " + report.files.length + " files.");
  }

  async function openFolder() {
    if (!window.showDirectoryPicker) {
      banner("This browser cannot pick a folder. Use zip import and export.");
      return;
    }
    const handle = await showDirectoryPicker();
    state.folder = new DeweyStorage.FolderStore(handle);
    const paths = await state.folder.list();
    for (let i = 0; i < paths.length; i++) {
      const p = paths[i];
      if (DeweyZip.shouldSkipExport(p)) continue;
      const check = DeweyNames.checkPath(p);
      if (!check.ok) { banner("Folder has an unsafe name: " + p + " — " + check.message, true); return; }
      await state.store.write(p, await state.folder.read(p));
    }
    await reindex();
    await refreshList();
    setStatus("Folder opened. Saves write to the working copy and the folder.");
  }

  async function rebuildIndex() {
    const map = await loadAllFiles();
    await state.index.rebuild(map);
    setStatus("Index rebuilt from Markdown.");
  }

  async function boot() {
    try {
      const wasm = b64ToBytes(window.DEWEY_WASM_B64);
      state.wasmSha = await DeweyHash.sha256Bytes(wasm);
      if (window.DEWEY_WASM_SHA256 && state.wasmSha !== window.DEWEY_WASM_SHA256) {
        banner("SQLite WASM failed the integrity check. The database will not load.", true);
        return;
      }
      state.sqlite3 = await DeweyDb.loadSqlite({ wasmBinary: wasm });
      state.index = new DeweyDb.DeweyIndex(state.sqlite3);
      state.index.initMeta();

      const fileMode = location.protocol === "file:";
      const tokenMatch = String(location.hash || "").match(/t=([0-9a-f]+)/);
      const loopback = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
      try {
        if (tokenMatch && loopback && location.protocol.indexOf("http") === 0) {
          state.store = new DeweyStorage.ModeBStore(tokenMatch[1]);
          state.modeB = true;
          state.modeBRevision = 0;
        } else {
          state.store = await DeweyStorage.pickPersistentStore();
        }
      } catch (e) {
        state.store = new DeweyStorage.MemoryStore();
      }
      if (state.store.kind === "memory" || (fileMode && state.store.kind === "memory")) {
        state.memoryOnly = true;
        banner("Changes are only in memory. Export a .dewey.zip before closing.");
      }
      if (fileMode && state.store.kind !== "memory") {
        setStatus("Opened from file. Storage: " + state.store.kind);
      }
      if (navigator.storage && navigator.storage.persist) {
        try { state.persistGranted = await navigator.storage.persist(); } catch (e) {}
      }
      state.deviceId = localStorage.getItem("dewey-device-id");
      if (!state.deviceId) {
        state.deviceId = DeweyHash.randomHex(4);
        try { localStorage.setItem("dewey-device-id", state.deviceId); } catch (e) {}
      }

      await seedIfEmpty();
      const settingsBytes = await state.store.hash("_meta/settings.json") ? await state.store.read("_meta/settings.json") : null;
      if (settingsBytes) {
        try {
          const settings = JSON.parse(DeweyHash.decodeUtf8(settingsBytes));
          if (settings.sqlite_wasm_sha256 && settings.sqlite_wasm_sha256 !== state.wasmSha) {
            banner("SQLite WASM does not match _meta/settings.json. The database will not load.", true);
            return;
          }
        } catch (e) {}
      }

      await reindex();
      await refreshList();
      await fillScreens();
      await checkProtectedLedger();
      if (state.modeB) startModeBPoll();
      $("searchNote").textContent = "No embedding model is configured. Search is keyword (BM25) only.";
      setStatus("Ready. Storage: " + state.store.kind + (state.persistGranted ? ", persistent" : "") + ". Device " + state.deviceId);
      if (state.memoryOnly) banner("Changes are only in memory. Export a .dewey.zip before closing.");

      window.DeweyApp = {
        state: state,
        openPath: openPath,
        saveCurrent: saveCurrent,
        runSearch: runSearch,
        exportZip: exportZip,
        importZip: importZip,
        reindex: reindex,
        rebuildIndex: rebuildIndex,
        newNote: newNote
      };
      document.body.dataset.deweyReady = "1";
      if ((location.protocol === "http:" || location.protocol === "https:") && navigator.serviceWorker) {
        navigator.serviceWorker.register("sw.js").catch(function () {});
      }
      if (/[?&]selftest=1/.test(location.search)) await runSelfTest();
    } catch (e) {
      console.error(e);
      banner("Dewey could not start: " + e.message + (location.protocol === "file:" ? " If this browser blocked local files, serve the folder over localhost or use zip import." : ""), true);
      if (location.protocol === "file:") {
        banner("Changes are only in memory. Export a .dewey.zip before closing. (" + e.message + ")");
      }
    }
  }

  async function runSelfTest() {
    const out = { ok: true, steps: [] };
    function step(name, pass, detail) {
      out.steps.push({ name: name, pass: !!pass, detail: detail || "" });
      if (!pass) out.ok = false;
    }
    try {
      step("ready", document.body.dataset.deweyReady === "1", state.store && state.store.kind);
      $("searchBox").value = "cabinet";
      await runSearch();
      const hit = $("searchResults").textContent.indexOf("core/notes/welcome.md") !== -1;
      step("search", hit, $("searchResults").textContent.slice(0, 120));
      const marker = "persist-marker-" + (localStorage.getItem("dewey-selftest-marker") || DeweyHash.randomHex(3));
      localStorage.setItem("dewey-selftest-marker", marker.replace("persist-marker-", ""));
      await openPath("core/notes/welcome.md");
      if ($("editor").value.indexOf("persist-marker-") === -1) {
        $("editor").value += "\n" + marker + "\n";
        state.dirty = true;
        await saveCurrent();
      }
      const saved = DeweyHash.decodeUtf8(await state.store.read("core/notes/welcome.md"));
      step("persist-write", saved.indexOf("persist-marker-") !== -1, marker);
      const again = DeweyHash.decodeUtf8(await state.store.read("core/notes/welcome.md"));
      step("persist-read", again.indexOf(marker) !== -1 || again.indexOf("persist-marker-") !== -1, "reloaded from store");
      step("bm25-note", /BM25/.test($("searchNote").textContent), $("searchNote").textContent);
    } catch (e) {
      step("exception", false, e.message);
    }
    let pre = document.getElementById("selftest-out");
    if (!pre) {
      pre = document.createElement("pre");
      pre.id = "selftest-out";
      document.body.appendChild(pre);
    }
    pre.textContent = JSON.stringify(out);
    document.title = out.ok ? "DEWEY_SELFTEST_PASS" : "DEWEY_SELFTEST_FAIL";
  }

  window.addEventListener("beforeunload", function (ev) {
    if (state.memoryOnly || state.dirty) {
      ev.preventDefault();
      ev.returnValue = "";
    }
  });

  function protectedPath(path) {
    return path.indexOf("core/") === 0 || /skills\/[^/]+\/(SKILL\.md|grader\.md|calibration\.md|test_cases\.jsonl)$/.test(path) || path.indexOf("_meta/") === 0 || path.indexOf("agents/") === 0 || path.indexOf("teams/") === 0;
  }

  async function checkProtectedLedger() {
    const paths = (await state.store.list()).filter(protectedPath);
    const key = "dewey-protected-ledger";
    let ledger = {};
    try { ledger = JSON.parse(localStorage.getItem(key) || "{}"); } catch (e) { ledger = {}; }
    const changed = [];
    const snapsKey = "dewey-approved-text";
    let snaps = {};
    try { snaps = JSON.parse(localStorage.getItem(snapsKey) || "{}"); } catch (e) { snaps = {}; }
    for (let i = 0; i < paths.length; i++) {
      const sha = await state.store.hash(paths[i]);
      if (!ledger[paths[i]]) {
        ledger[paths[i]] = sha;
        try { snaps[paths[i]] = DeweyHash.decodeUtf8(await state.store.read(paths[i])); } catch (e) {}
      } else if (ledger[paths[i]] !== sha) {
        changed.push(paths[i]);
      }
    }
    try {
      localStorage.setItem(key, JSON.stringify(ledger));
      localStorage.setItem(snapsKey, JSON.stringify(snaps));
    } catch (e) {}
    state.needsEye = changed;
    if (changed.length) banner("Needs your eye: protected file changed outside the app: " + changed.join(", "));
  }

  function startModeBPoll() {
    setInterval(async function () {
      if (!state.store || !state.store.events) return;
      const ev = await state.store.events(state.modeBRevision || 0);
      state.modeBRevision = ev.revision || state.modeBRevision;
      if (ev.changed && ev.changed.length) {
        await reindex();
        await refreshList();
        if (state.currentPath && ev.changed.indexOf(state.currentPath) !== -1 && !state.dirty) await openPath(state.currentPath);
        await checkProtectedLedger();
      }
    }, 4000);
  }

  async function fillScreens() {
    try { await DeweyScreens.refresh(state); } catch (e) {}
  }

  function showPane(pane) {
    const main = $("notesScreen");
    if (main) main.dataset.pane = pane;
    document.querySelectorAll("#paneNav button").forEach(function (btn) {
      btn.classList.toggle("active", btn.dataset.pane === pane);
    });
    if (pane === "search" && main) main.classList.add("show-search");
  }

  function showScreen(name) {
    const notes = $("notesScreen");
    ["created", "storage", "voice", "agents", "outside", "secrets", "deck", "onboarding", "questionnaire", "skills", "review", "chat", "settings"].forEach(function (id) {
      const el = $(id + "Screen");
      if (!el) return;
      const on = name === id;
      el.hidden = !on;
      el.classList.toggle("hidden", !on);
    });
    if (notes) notes.hidden = name !== "notes";
    if (notes) notes.classList.toggle("hidden", name !== "notes");
    $("paneNav").classList.toggle("hidden", name !== "notes");
    document.querySelectorAll("#screenNav button").forEach(function (btn) {
      btn.classList.toggle("active", btn.dataset.screen === name);
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    $("saveBtn").onclick = saveCurrent;
    $("newBtn").onclick = function () { newNote().then(function () { showPane("note"); }); };
    $("retireBtn").onclick = retireCurrent;
    $("exportBtn").onclick = function () { exportZip(false); };
    $("exportGo").onclick = function () { exportZip(true); };
    $("exportProfile").onchange = function () { exportZip(false); };
    $("exportHeavy").onchange = function () { exportZip(false); };
    $("importBtn").onclick = function () { $("importFile").click(); };
    $("importFile").onchange = function () { if (this.files[0]) importZip(this.files[0]); };
    $("folderBtn").onclick = function () { openFolder().catch(function (e) { banner(e.message, true); }); };
    $("rebuildBtn").onclick = rebuildIndex;
    $("searchBtn").onclick = function () { runSearch(); showPane("search"); };
    $("searchBox").onkeydown = function (ev) { if (ev.key === "Enter") { runSearch(); showPane("search"); } };
    $("editor").oninput = function () {
      state.dirty = true;
      $("preview").innerHTML = DeweyMarkdown.render($("editor").value);
    };
    $("moreBtn").onclick = function () {
      const menu = $("moreMenu");
      const open = menu.classList.contains("hidden");
      menu.classList.toggle("hidden", !open);
      $("moreBtn").setAttribute("aria-expanded", open ? "true" : "false");
    };
    $("editTab").onclick = function () {
      $("noteSplit").dataset.view = "edit";
      $("editTab").classList.add("active");
      $("previewTab").classList.remove("active");
    };
    $("previewTab").onclick = function () {
      $("noteSplit").dataset.view = "preview";
      $("previewTab").classList.add("active");
      $("editTab").classList.remove("active");
    };
    document.querySelectorAll("#paneNav button").forEach(function (btn) {
      btn.onclick = function () { showPane(btn.dataset.pane); };
    });
    document.querySelectorAll("#screenNav button").forEach(function (btn) {
      btn.onclick = function () { showScreen(btn.dataset.screen); if (btn.dataset.screen === "questionnaire") DeweyQuestionnaire.open(state); if (btn.dataset.screen === "skills") DeweySkillBuilder.open(); };
    });
    DeweyScreens.bind(state);
    DeweyQuestionnaire.bind(state);
    DeweySkillBuilder.bind(state);
    boot();
  });
})();
