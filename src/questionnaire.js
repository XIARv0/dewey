(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyQuestionnaire = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  const isNode = typeof module === "object" && module.exports;
  const Data = isNode ? require("./questionnaire-data") : root.DeweyQuestionnaireData;
  const Names = isNode ? require("./names") : root.DeweyNames;
  const Secrets = isNode ? require("./secrets") : root.DeweySecrets;

  const PROGRESS_PATH = "_meta/questionnaire/progress.json";
  const SOUL_START = "<!-- dewey:questionnaire:start -->";
  const SOUL_END = "<!-- dewey:questionnaire:end -->";
  const TEAM_ID = "cabinet-crew";

  // ---------- pure helpers ----------

  function qid(text) {
    let h = 5381;
    const s = String(text);
    for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
    return h.toString(16);
  }

  function emptyProgress() {
    return { schema: 1, owner: "", businesses: [], answers: {}, flags: {}, generated: {}, last: { scope: "p", section: "" }, updated: "" };
  }

  function normalize(p) {
    const base = emptyProgress();
    const out = Object.assign(base, p || {});
    out.businesses = Array.isArray(out.businesses) ? out.businesses : [];
    out.answers = out.answers && typeof out.answers === "object" ? out.answers : {};
    out.flags = out.flags && typeof out.flags === "object" ? out.flags : {};
    out.generated = out.generated && typeof out.generated === "object" ? out.generated : {};
    out.last = out.last && typeof out.last === "object" ? out.last : { scope: "p", section: "" };
    return out;
  }

  function slugFor(name, taken) {
    let base = Names.slugify(String(name || "").trim() || "my-business");
    let slug = base;
    let n = 2;
    while ((taken || []).indexOf(slug) !== -1) { slug = base + "-" + n; n++; }
    return slug;
  }

  function addBusiness(progress, name) {
    const clean = String(name || "").replace(/[\r\n]+/g, " ").trim();
    if (!clean) return null;
    const existing = progress.businesses.map(function (b) { return b.slug; });
    const biz = { slug: slugFor(clean, existing), name: clean };
    progress.businesses.push(biz);
    return biz;
  }

  function sectionKey(scope, sectionId) {
    return scope === "p" ? "p:" + sectionId : "b:" + scope + ":" + sectionId;
  }

  function sectionsFor(scope) {
    return scope === "p" ? Data.personal : Data.business;
  }

  function getAnswer(progress, scope, sec, q) {
    const a = progress.answers[sectionKey(scope, sec.id)];
    const v = a ? a[qid(q.t)] : "";
    return v == null ? "" : String(v);
  }

  function setAnswer(progress, scope, sec, q, value) {
    const key = sectionKey(scope, sec.id);
    const v = String(value == null ? "" : value);
    if (!progress.answers[key]) progress.answers[key] = {};
    if (v.trim() === "") delete progress.answers[key][qid(q.t)];
    else progress.answers[key][qid(q.t)] = v;
    if (!Object.keys(progress.answers[key]).length) delete progress.answers[key];
  }

  function answeredIn(progress, scope, sec) {
    let n = 0;
    sec.q.forEach(function (q) { if (getAnswer(progress, scope, sec, q).trim()) n++; });
    return n;
  }

  function isPrivate(progress, scope, sec) {
    const f = progress.flags[sectionKey(scope, sec.id)];
    return f == null ? !!sec.private : !!f;
  }

  function stats(progress) {
    const scopes = [{ scope: "p", name: "You" }].concat(progress.businesses.map(function (b) { return { scope: b.slug, name: b.name }; }));
    let total = 0;
    let done = 0;
    const per = scopes.map(function (s) {
      let t = 0;
      let d = 0;
      let secDone = 0;
      const secs = sectionsFor(s.scope);
      secs.forEach(function (sec) {
        t += sec.q.length;
        const a = answeredIn(progress, s.scope, sec);
        d += a;
        if (a > 0) secDone++;
      });
      total += t;
      done += d;
      return { scope: s.scope, name: s.name, total: t, answered: d, sections: secs.length, sectionsStarted: secDone };
    });
    return { total: total, answered: done, percent: total ? Math.round(done * 100 / total) : 0, scopes: per };
  }

  function nextUnanswered(progress) {
    const scopes = ["p"].concat(progress.businesses.map(function (b) { return b.slug; }));
    for (let i = 0; i < scopes.length; i++) {
      const secs = sectionsFor(scopes[i]);
      for (let j = 0; j < secs.length; j++) {
        if (answeredIn(progress, scopes[i], secs[j]) < secs[j].q.length) return { scope: scopes[i], section: secs[j].id };
      }
    }
    return null;
  }

  function oneLine(s) { return String(s).replace(/[\r\n]+/g, " ").trim(); }

  function asList(text) {
    return String(text).split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean).map(function (l) {
      return /^([-*]|\d+[.)])\s+/.test(l) ? l : "- " + l;
    }).join("\n");
  }

  function today() { return new Date().toISOString().slice(0, 10); }

  function renderSection(progress, scope, sec, biz, date) {
    const key = sectionKey(scope, sec.id);
    const priv = isPrivate(progress, scope, sec);
    const lines = ["---"];
    lines.push("title: " + sec.title);
    lines.push("type: questionnaire");
    lines.push("section: " + sec.id);
    if (biz) lines.push("business: " + biz.slug);
    lines.push("private: " + (priv ? "true" : "false"));
    lines.push("updated: " + (date || today()));
    lines.push("---");
    lines.push("# " + sec.title);
    lines.push("");
    lines.push("_From the Dewey questionnaire. Edit this file freely. If you change answers in the questionnaire later, Dewey proposes the new version in the Review tray instead of overwriting your edits._");
    const answers = progress.answers[key] || {};
    sec.q.forEach(function (q) {
      const a = answers[qid(q.t)];
      if (a == null || String(a).trim() === "") return;
      lines.push("");
      lines.push("## " + oneLine(q.t));
      lines.push("");
      lines.push(q.kind === "list" ? asList(a) : String(a).trim());
    });
    lines.push("");
    return lines.join("\n");
  }

  function folderIndex(title, intro, entries, statsLine) {
    const lines = ["# " + title, "", "One job: " + intro, ""];
    if (statsLine) lines.push(statsLine, "");
    lines.push("## What is here", "");
    entries.forEach(function (e) { lines.push("- [" + e.title + "](" + e.file + ") (" + e.count + " answered)" + (e.priv ? " - private" : "")); });
    lines.push("");
    return lines.join("\n");
  }

  function soulBlock(progress) {
    const get = function (id, idx) {
      const sec = Data.personal.filter(function (s) { return s.id === id; })[0];
      if (!sec) return "";
      return getAnswer(progress, "p", sec, sec.q[idx]).trim();
    };
    const parts = [];
    const style = get("p.voice", 0);
    const love = get("p.voice", 1);
    const hate = get("p.voice", 2);
    const values = get("p.values", 0);
    const lines = get("p.values", 2);
    const good = get("p.values", 3);
    if (style || love || hate) {
      parts.push("### Voice (from the questionnaire)");
      if (style) parts.push("- Writing style: " + oneLine(style));
      if (love) parts.push("- Words and phrases I like: " + oneLine(love));
      if (hate) parts.push("- Words and phrases to avoid: " + oneLine(hate));
    }
    if (values || lines || good) {
      parts.push("### Principles (from the questionnaire)");
      if (values) parts.push("- Top values: " + oneLine(values));
      if (good) parts.push("- A good life: " + oneLine(good));
      if (lines) parts.push("- Lines I never cross: " + oneLine(lines));
    }
    if (!parts.length) return "";
    return SOUL_START + "\n" + parts.join("\n") + "\n" + SOUL_END;
  }

  function mergeSoul(existing, block) {
    const text = String(existing || "");
    const a = text.indexOf(SOUL_START);
    const b = text.indexOf(SOUL_END);
    if (a !== -1 && b > a) {
      const head = text.slice(0, a).replace(/\s+$/, "");
      const tail = text.slice(b + SOUL_END.length).replace(/^\s+/, "");
      if (!block) return head + (tail ? "\n\n" + tail : "") + "\n";
      return head + "\n\n" + block + (tail ? "\n\n" + tail : "") + "\n";
    }
    if (!block) return text;
    return text.replace(/\s+$/, "") + "\n\n" + block + "\n";
  }

  function mergeBindings(existingText, slug) {
    let b = null;
    try { b = existingText ? JSON.parse(existingText) : null; } catch (e) { b = null; }
    if (!b || typeof b !== "object") b = { schema: 1, business: slug, teams: [], agents: [], secrets: {}, shared_slots: [] };
    b.teams = Array.isArray(b.teams) ? b.teams : [];
    if (b.teams.indexOf(TEAM_ID) === -1) b.teams.push(TEAM_ID);
    return JSON.stringify(b, null, 2) + "\n";
  }

  function fenceText(biz, others) {
    const terms = others.map(function (o) { return o.name.replace(/[,\[\]\r\n]+/g, " ").trim(); }).filter(Boolean);
    return ["---", "business: " + biz.slug, "fenced_terms: [" + terms.join(", ") + "]", "case_sensitive: false", "---",
      "# Fence for " + biz.name, "", "Words that belong to other businesses. If one shows up in work for " + biz.name + ", Dewey stops and asks. Made by the questionnaire; edit freely.", ""].join("\n");
  }

  // Everything the questionnaire would write, without touching existing files.
  // Returns { files: {path: text}, special: {...} }.
  function buildFiles(progress, opts) {
    const p = normalize(progress);
    const date = (opts && opts.date) || today();
    const files = {};
    const special = { bindings: [], fences: [], soulBlock: "" };

    function buildScope(scope, base, biz) {
      const secs = sectionsFor(scope);
      const entries = [];
      let any = false;
      secs.forEach(function (sec) {
        const n = answeredIn(p, scope, sec);
        if (!n) return;
        any = true;
        files[base + sec.file] = renderSection(p, scope, sec, biz, date);
        entries.push({ title: sec.title, file: sec.file, count: n + "/" + sec.q.length, priv: isPrivate(p, scope, sec) });
      });
      return { any: any, entries: entries };
    }

    const per = buildScope("p", "core/personal/", null);
    if (per.any) {
      const st = stats(p).scopes[0];
      files["core/personal/CONTEXT.md"] = folderIndex("Personal", "what an AI should know about its owner as a person: story, values, goals, health, family, money, routines and how to work with them. Sections marked private never go to a cloud model.", per.entries,
        "Filled from the Dewey questionnaire on " + date + ". " + st.answered + " of " + st.total + " questions answered.");
      special.soulBlock = soulBlock(p);
    }

    p.businesses.forEach(function (biz) {
      const base = "core/business/" + biz.slug + "/";
      const r = buildScope(biz.slug, base, biz);
      if (!r.any) return;
      const st = stats(p).scopes.filter(function (s) { return s.scope === biz.slug; })[0];
      files[base + "CONTEXT.md"] = folderIndex(biz.name, "everything an AI may use for work on " + biz.name + " and nothing from any other business. Read this index, then only the files the task needs.", r.entries,
        "Filled from the Dewey questionnaire on " + date + ". " + st.answered + " of " + st.total + " questions answered.");
      special.bindings.push({ path: base + "bindings.json", slug: biz.slug });
      if (p.businesses.length > 1) {
        special.fences.push({ path: base + "fence.md", text: fenceText(biz, p.businesses.filter(function (o) { return o.slug !== biz.slug; })) });
      }
    });
    return { files: files, special: special };
  }

  async function shaText(text) {
    const H = isNode ? require("./hash") : root.DeweyHash;
    return H.sha256Bytes(H.utf8(text));
  }

  // existing: map path -> text for files that exist. Returns ordered operations.
  async function planWrites(progress, existing) {
    const p = normalize(progress);
    const built = buildFiles(p);
    const ops = [];
    const paths = Object.keys(built.files).sort();
    for (let i = 0; i < paths.length; i++) {
      const path = paths[i];
      const text = built.files[path];
      const newSha = await shaText(text);
      if (existing[path] == null) { ops.push({ kind: "create", path: path, text: text, sha: newSha }); continue; }
      const curSha = await shaText(existing[path]);
      if (curSha === newSha) continue;
      // Ignore a changed "updated:" date alone.
      const strip = function (t) { return t.replace(/^updated: .*$/m, ""); };
      if (strip(existing[path]) === strip(text)) continue;
      if (p.generated[path] && p.generated[path] === curSha) ops.push({ kind: "update", path: path, text: text, sha: newSha });
      else ops.push({ kind: "propose", path: path, text: text, sha: newSha, proposal: proposalPath(path) });
    }
    if (built.special.soulBlock || (existing["core/soul.md"] || "").indexOf(SOUL_START) !== -1) {
      const cur = existing["core/soul.md"] != null ? existing["core/soul.md"] : "# Soul\n";
      const next = mergeSoul(cur, built.special.soulBlock);
      if (next !== cur) ops.push({ kind: "block", path: "core/soul.md", text: next });
    }
    built.special.bindings.forEach(function (b) {
      const next = mergeBindings(existing[b.path], b.slug);
      if (next !== existing[b.path]) ops.push({ kind: existing[b.path] == null ? "create" : "block", path: b.path, text: next, note: "attaches " + TEAM_ID });
    });
    built.special.fences.forEach(function (f) {
      if (existing[f.path] == null) ops.push({ kind: "create", path: f.path, text: f.text });
    });
    return ops;
  }

  function proposalPath(target) {
    return "_proposed/questionnaire-" + target.replace(/\//g, "--");
  }

  function proposalText(target, text, date) {
    return "# Proposal: updated questionnaire answers\n\ntarget: " + target + "\nfrom: questionnaire\ndate: " + (date || today()) + "\n\nYou changed this file after the questionnaire made it, so Dewey did not overwrite it. Approve to replace it with the new version.\n\n## Proposed content\n" + text;
  }

  function secretHits(text) {
    try { return Secrets && Secrets.scan ? Secrets.scan(String(text)) : []; } catch (e) { return []; }
  }

  // ---------- browser part ----------

  function bind(state) {
    if (typeof document === "undefined" || !document.getElementById("questionnaireScreen")) return;
    const $ = function (id) { return document.getElementById(id); };
    let progress = emptyProgress();
    let loaded = false;
    let saveTimer = null;
    let currentScope = "p";
    let currentSection = "";
    let lastField = null;

    function esc(s) { return DeweyMarkdown.escapeHtml(s == null ? "" : String(s)); }

    function isProtectedPath(path) {
      return path.indexOf("core/") === 0 || /skills\/[^/]+\/(SKILL\.md|grader\.md|calibration\.md|test_cases\.jsonl)$/.test(path) || path.indexOf("_meta/") === 0 || path.indexOf("agents/") === 0 || path.indexOf("teams/") === 0;
    }

    async function acceptLedger(path, text) {
      try {
        const key = "dewey-protected-ledger";
        const snapsKey = "dewey-approved-text";
        const ledger = JSON.parse(localStorage.getItem(key) || "{}");
        const snaps = JSON.parse(localStorage.getItem(snapsKey) || "{}");
        ledger[path] = await state.store.hash(path);
        snaps[path] = text;
        localStorage.setItem(key, JSON.stringify(ledger));
        localStorage.setItem(snapsKey, JSON.stringify(snaps));
        state.needsEye = (state.needsEye || []).filter(function (x) { return x !== path; });
      } catch (e) {}
    }

    async function put(path, text) {
      const check = Names.checkPath(path);
      if (!check.ok) throw new Error(path + ": " + check.message);
      const bytes = DeweyHash.utf8(text);
      await state.store.write(path, bytes);
      if (state.folder && state.folder !== state.store) {
        try { await state.folder.write(path, bytes); } catch (e) {}
      }
      if (isProtectedPath(path)) await acceptLedger(path, text);
      if (/\.md$/i.test(path) && state.index && path !== PROGRESS_PATH) {
        try { await state.index.indexFile(path, bytes); } catch (e) {}
      }
    }

    async function readIfExists(path) {
      try { return DeweyHash.decodeUtf8(await state.store.read(path)); } catch (e) { return null; }
    }

    async function load() {
      const txt = await readIfExists(PROGRESS_PATH);
      progress = emptyProgress();
      if (txt) { try { progress = normalize(JSON.parse(txt)); } catch (e) { progress = emptyProgress(); } }
      if (progress.last && progress.last.scope) { currentScope = progress.last.scope; currentSection = progress.last.section || ""; }
      loaded = true;
    }

    function setSaved(msg) { $("qSaved").textContent = msg; }

    async function saveNow() {
      progress.updated = new Date().toISOString();
      progress.last = { scope: currentScope, section: currentSection };
      try {
        await put(PROGRESS_PATH, JSON.stringify(progress, null, 2) + "\n");
        setSaved("Saved " + new Date().toLocaleTimeString());
      } catch (e) {
        setSaved("Could not save: " + e.message);
      }
    }

    function saveSoon() {
      setSaved("Saving...");
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(function () { saveTimer = null; saveNow(); }, 500);
    }

    function scopeName(scope) {
      if (scope === "p") return "You";
      const b = progress.businesses.filter(function (x) { return x.slug === scope; })[0];
      return b ? b.name : scope;
    }

    function renderProgress() {
      const st = stats(progress);
      $("qProgress").innerHTML = "<div class=\"q-bar\"><div class=\"q-bar-fill\" style=\"width:" + st.percent + "%\"></div></div><p class=\"muted\">" +
        st.answered + " of " + st.total + " questions answered (" + st.percent + "%). " +
        st.scopes.map(function (s) { return esc(s.name) + ": " + s.answered + "/" + s.total; }).join(" · ") + "</p>";
    }

    function renderBusinesses() {
      const list = progress.businesses.map(function (b) {
        return "<span class=\"q-chip\">" + esc(b.name) + " <small>core/business/" + esc(b.slug) + "/</small></span>";
      }).join("");
      $("qBizList").innerHTML = list || "<span class=\"muted\">No business added. Skip this if you only want the personal part.</span>";
      const sel = $("qScope");
      const opts = [{ v: "p", n: "You (personal)" }].concat(progress.businesses.map(function (b) { return { v: b.slug, n: "Business: " + b.name }; }));
      sel.innerHTML = opts.map(function (o) { return "<option value=\"" + esc(o.v) + "\">" + esc(o.n) + "</option>"; }).join("");
      if (!opts.some(function (o) { return o.v === currentScope; })) currentScope = "p";
      sel.value = currentScope;
    }

    function renderJump() {
      const secs = sectionsFor(currentScope);
      const groups = currentScope === "p" ? Data.personalGroups : Data.businessGroups;
      let html = "";
      groups.forEach(function (g) {
        const inG = secs.filter(function (s) { return s.group === g; });
        if (!inG.length) return;
        html += "<optgroup label=\"" + esc(g) + "\">" + inG.map(function (s) {
          const n = answeredIn(progress, currentScope, s);
          return "<option value=\"" + esc(s.id) + "\">" + (n === s.q.length ? "✓ " : "") + esc(s.title) + " (" + n + "/" + s.q.length + ")</option>";
        }).join("") + "</optgroup>";
      });
      $("qJump").innerHTML = html;
      if (!secs.some(function (s) { return s.id === currentSection; })) currentSection = secs[0].id;
      $("qJump").value = currentSection;
    }

    function fieldFor(sec, q, idx) {
      const id = "qf-" + idx;
      const val = getAnswer(progress, currentScope, sec, q);
      const help = q.help ? "<small class=\"muted\">" + esc(q.help) + "</small>" : "";
      const hint = q.kind === "list" ? "<small class=\"muted\">One per line.</small>" : "";
      let input = "";
      if (q.kind === "short") {
        input = "<input type=\"text\" id=\"" + id + "\" data-q=\"" + idx + "\" value=\"" + esc(val) + "\">";
      } else if (q.kind === "choice") {
        const inOpts = q.opts.indexOf(val) !== -1;
        input = "<select id=\"" + id + "\" data-q=\"" + idx + "\" data-choice=\"1\"><option value=\"\">Choose...</option>" +
          q.opts.map(function (o) { return "<option" + (o === val ? " selected" : "") + ">" + esc(o) + "</option>"; }).join("") +
          "<option value=\"__other\"" + (val && !inOpts ? " selected" : "") + ">Other (write it)</option></select>" +
          "<input type=\"text\" id=\"" + id + "-other\" data-q=\"" + idx + "\" data-other=\"1\" class=\"" + (val && !inOpts ? "" : "hidden") + "\" value=\"" + esc(val && !inOpts ? val : "") + "\" aria-label=\"Other answer\">";
      } else if (q.kind === "multi") {
        const picked = val ? val.split("; ") : [];
        input = "<div class=\"q-multi\" data-q=\"" + idx + "\">" + q.opts.map(function (o, i) {
          return "<label><input type=\"checkbox\" data-multi=\"" + idx + "\" value=\"" + esc(o) + "\"" + (picked.indexOf(o) !== -1 ? " checked" : "") + "> " + esc(o) + "</label>";
        }).join("") + "</div>";
      } else {
        input = "<textarea id=\"" + id + "\" data-q=\"" + idx + "\" rows=\"" + (q.kind === "list" ? 4 : 3) + "\">" + esc(val) + "</textarea>";
      }
      return "<div class=\"q-field\"><label for=\"" + id + "\">" + esc(q.t) + "</label>" + help + hint + input + "<small class=\"q-warn hidden\" id=\"" + id + "-warn\"></small></div>";
    }

    function renderSectionView() {
      const secs = sectionsFor(currentScope);
      const sec = secs.filter(function (s) { return s.id === currentSection; })[0] || secs[0];
      currentSection = sec.id;
      const priv = isPrivate(progress, currentScope, sec);
      const where = (currentScope === "p" ? "core/personal/" : "core/business/" + currentScope + "/") + sec.file;
      let html = "<h2>" + esc(sec.title) + "</h2>";
      if (sec.intro) html += "<p class=\"muted\">" + esc(sec.intro) + "</p>";
      html += "<p class=\"muted\">Becomes <code>" + esc(where) + "</code></p>";
      html += "<label class=\"q-priv\"><input type=\"checkbox\" id=\"qPrivate\"" + (priv ? " checked" : "") + "> Keep this section private (never sent to a cloud AI)</label>";
      html += sec.q.map(function (q, i) { return fieldFor(sec, q, i); }).join("");
      html += "<div class=\"row-start\"><button type=\"button\" id=\"qPrev\">Previous</button><button type=\"button\" id=\"qNext\">Next</button><button type=\"button\" id=\"qMic\">Dictate</button></div>";
      $("qSection").innerHTML = html;
      const sectionNode = $("qSection");
      sectionNode.querySelectorAll("textarea, input[type=text]").forEach(function (el) {
        el.addEventListener("focus", function () { lastField = el; });
      });
      function commit(idx, value, warnEl) {
        const q = sec.q[idx];
        if (secretHits(value).length) {
          warnEl.textContent = "This looks like a password or key. It was not saved. Put secrets on the Secrets screen.";
          warnEl.classList.remove("hidden");
          return;
        }
        warnEl.classList.add("hidden");
        setAnswer(progress, currentScope, sec, q, value);
        renderProgress();
        saveSoon();
      }
      sectionNode.querySelectorAll("[data-q]").forEach(function (el) {
        const idx = Number(el.getAttribute("data-q"));
        const warn = $("qf-" + idx + "-warn");
        if (el.classList.contains("q-multi")) return;
        if (el.getAttribute("data-choice")) {
          el.addEventListener("change", function () {
            const other = $("qf-" + idx + "-other");
            if (el.value === "__other") { other.classList.remove("hidden"); other.focus(); commit(idx, other.value, warn); }
            else { other.classList.add("hidden"); commit(idx, el.value, warn); }
          });
        } else if (el.getAttribute("data-other")) {
          el.addEventListener("input", function () { commit(idx, el.value, warn); });
        } else {
          el.addEventListener("input", function () { commit(idx, el.value, warn); });
        }
      });
      sectionNode.querySelectorAll("[data-multi]").forEach(function (el) {
        el.addEventListener("change", function () {
          const idx = Number(el.getAttribute("data-multi"));
          const picked = [];
          sectionNode.querySelectorAll("[data-multi=\"" + idx + "\"]").forEach(function (c) { if (c.checked) picked.push(c.value); });
          commit(idx, picked.join("; "), $("qf-" + idx + "-warn"));
        });
      });
      $("qPrivate").onchange = function () {
        progress.flags[sectionKey(currentScope, sec.id)] = $("qPrivate").checked;
        saveSoon();
      };
      const i = secs.indexOf(sec);
      $("qPrev").disabled = i <= 0;
      $("qNext").disabled = i >= secs.length - 1;
      $("qPrev").onclick = function () { go(secs[i - 1].id); };
      $("qNext").onclick = function () { go(secs[i + 1].id); };
      $("qMic").onclick = function () {
        const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!Rec) { setSaved("Dictation is unavailable in this browser. Typing still works."); return; }
        if (!lastField) { setSaved("Click into an answer first, then Dictate."); return; }
        const rec = new Rec();
        rec.onresult = function (ev) {
          lastField.value += (lastField.value ? " " : "") + ev.results[0][0].transcript;
          lastField.dispatchEvent(new Event("input", { bubbles: true }));
        };
        rec.start();
      };
    }

    function go(sectionId) {
      currentSection = sectionId;
      renderJump();
      renderSectionView();
      renderProgress();
      saveSoon();
      $("qSection").scrollIntoView && $("qSection").scrollIntoView({ block: "start" });
    }

    function renderAll() {
      renderBusinesses();
      renderJump();
      renderSectionView();
      renderProgress();
    }

    async function listExisting() {
      const have = await state.store.list();
      const wanted = {};
      const built = buildFiles(progress);
      Object.keys(built.files).forEach(function (p) { wanted[p] = true; });
      wanted["core/soul.md"] = true;
      built.special.bindings.forEach(function (b) { wanted[b.path] = true; });
      built.special.fences.forEach(function (f) { wanted[f.path] = true; });
      const existing = {};
      for (let i = 0; i < have.length; i++) {
        if (wanted[have[i]]) existing[have[i]] = await readIfExists(have[i]);
      }
      return existing;
    }

    async function showBuildCard() {
      const card = $("qCard");
      const ops = await planWrites(progress, await listExisting());
      card.classList.remove("hidden");
      if (!ops.length) {
        card.innerHTML = "<p>Nothing to write yet. Answer a few questions first, or everything is already up to date.</p><div class=\"row-start\"><button type=\"button\" id=\"qCardClose\">Close</button></div>";
        $("qCardClose").onclick = function () { card.classList.add("hidden"); };
        return;
      }
      const counts = { create: 0, update: 0, propose: 0, block: 0 };
      ops.forEach(function (o) { counts[o.kind]++; });
      const rows = ops.slice(0, 14).map(function (o) {
        const label = o.kind === "create" ? "new" : o.kind === "update" ? "update" : o.kind === "propose" ? "proposal (you edited it)" : "adds a block";
        return "<li><code>" + esc(o.path) + "</code> <small>" + label + (o.note ? ", " + esc(o.note) : "") + "</small></li>";
      }).join("");
      card.innerHTML = "<p>Confirm before save: " + counts.create + " new, " + counts.update + " updated, " + counts.propose + " proposed, " + counts.block + " small additions.</p>" +
        "<ul class=\"q-files\">" + rows + (ops.length > 14 ? "<li>and " + (ops.length - 14) + " more</li>" : "") + "</ul>" +
        "<p class=\"muted\">Files you edited are never overwritten. A changed answer for an edited file goes to the Review tray.</p>" +
        "<div class=\"row-start\"><button type=\"button\" id=\"qCardSave\">Save</button><button type=\"button\" id=\"qCardCancel\">Cancel</button></div>";
      $("qCardCancel").onclick = function () { card.classList.add("hidden"); };
      $("qCardSave").onclick = async function () {
        $("qCardSave").disabled = true;
        const written = [];
        try {
          for (let i = 0; i < ops.length; i++) {
            const o = ops[i];
            if (o.kind === "propose") {
              await put(o.proposal, proposalText(o.path, o.text));
              written.push(o.proposal);
            } else {
              await put(o.path, o.text);
              written.push(o.path);
              if (o.sha) progress.generated[o.path] = o.sha;
            }
          }
          await saveNow();
          try { await DeweyApp.reindex(); } catch (e) {}
          try { await DeweyScreens.refresh(state); } catch (e) {}
          card.innerHTML = "<p>Saved " + written.length + " files.</p><div class=\"row-start\"><button type=\"button\" id=\"qOpen\">Open my personal folder index</button><button type=\"button\" id=\"qCardClose2\">Close</button></div>";
          $("qCardClose2").onclick = function () { card.classList.add("hidden"); };
          $("qOpen").onclick = function () {
            const first = written.filter(function (w) { return /CONTEXT\.md$/.test(w); })[0] || written[0];
            const nb = document.querySelector("#screenNav button[data-screen=notes]");
            if (nb) nb.click();
            if (first && window.DeweyApp) DeweyApp.openPath(first);
          };
        } catch (e) {
          card.innerHTML = "<p>Stopped: " + esc(e.message) + ". Your answers are safe. Nothing else was changed.</p><div class=\"row-start\"><button type=\"button\" id=\"qCardClose3\">Close</button></div>";
          $("qCardClose3").onclick = function () { card.classList.add("hidden"); };
        }
      };
    }

    $("qScope").onchange = function () {
      currentScope = $("qScope").value;
      currentSection = "";
      renderJump();
      renderSectionView();
      saveSoon();
    };
    $("qJump").onchange = function () { go($("qJump").value); };
    $("qBizAdd").onclick = function () {
      const name = $("qBizName").value;
      const biz = addBusiness(progress, name);
      if (!biz) return;
      $("qBizName").value = "";
      currentScope = biz.slug;
      currentSection = "";
      renderAll();
      saveSoon();
    };
    $("qBizName").addEventListener("keydown", function (ev) { if (ev.key === "Enter") { ev.preventDefault(); $("qBizAdd").click(); } });
    $("qResume").onclick = function () {
      const n = nextUnanswered(progress);
      if (!n) { setSaved("Every question has an answer. Nice."); return; }
      currentScope = n.scope;
      currentSection = n.section;
      renderAll();
      saveSoon();
    };
    $("qBuild").onclick = function () { showBuildCard(); };

    async function open() {
      if (!state.store) return;
      await load();
      renderAll();
      setSaved(progress.updated ? "Loaded your saved answers." : "Nothing saved yet.");
    }

    window.DeweyQuestionnaireUI = { open: open, state: function () { return progress; } };
  }

  function open(state) {
    if (typeof window !== "undefined" && window.DeweyQuestionnaireUI) return window.DeweyQuestionnaireUI.open(state);
    return null;
  }

  return {
    PROGRESS_PATH: PROGRESS_PATH,
    TEAM_ID: TEAM_ID,
    qid: qid,
    emptyProgress: emptyProgress,
    normalize: normalize,
    addBusiness: addBusiness,
    sectionKey: sectionKey,
    sectionsFor: sectionsFor,
    getAnswer: getAnswer,
    setAnswer: setAnswer,
    answeredIn: answeredIn,
    stats: stats,
    nextUnanswered: nextUnanswered,
    renderSection: renderSection,
    buildFiles: buildFiles,
    planWrites: planWrites,
    soulBlock: soulBlock,
    mergeSoul: mergeSoul,
    mergeBindings: mergeBindings,
    proposalPath: proposalPath,
    proposalText: proposalText,
    secretHits: secretHits,
    bind: bind,
    open: open
  };
});
