(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyScreens = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const $ = function (id) { return document.getElementById(id); };
  let deck = null;
  let currentCard = null;
  let onboardIndex = 0;
  const MODULES = [
    { id: "M0", title: "Welcome", path: null },
    { id: "M1", title: "About you", path: "core/notes/about/about.md" },
    { id: "M2", title: "Voice and taste", path: "core/notes/taste.md" },
    { id: "M3", title: "Principles and limits", path: "core/soul.md" },
    { id: "M4", title: "A business", path: "core/business/my-business/business.md" },
    { id: "M5", title: "Goals and decisions", path: "core/notes/goals.md" },
    { id: "M6", title: "Your assistant", path: "core/notes/assistant.md" },
    { id: "M7", title: "First skill", path: "skills/first-skill/SKILL.md" },
    { id: "M8", title: "AI setup", path: null },
    { id: "M9", title: "Backup and sharing", path: null },
    { id: "M10", title: "Check-ups", path: null }
  ];

  function esc(s) { return DeweyMarkdown.escapeHtml(s == null ? "" : String(s)); }

  async function readText(store, path) {
    try { return DeweyHash.decodeUtf8(await store.read(path)); }
    catch (e) { return ""; }
  }

  function isProtectedPath(path) {
    return path.indexOf("core/") === 0 || /^skills\/[^/]+\/(SKILL\.md|grader\.md|calibration\.md|test_cases\.jsonl)$/.test(path) || path.indexOf("_meta/") === 0 || path.indexOf("agents/") === 0 || path.indexOf("teams/") === 0;
  }

  // An owner action in the app is not a change "outside the app", so keep the protected-file ledger in step.
  async function acceptLedger(state, path, text) {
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

  async function writeText(state, path, text) {
    const bytes = DeweyHash.utf8(text);
    await state.store.write(path, bytes);
    if (state.folder && state.folder !== state.store) {
      try { await state.folder.write(path, bytes); } catch (e) {}
    }
    if (isProtectedPath(path)) await acceptLedger(state, path, text);
  }

  async function loadFiles(state) {
    const paths = await state.store.list();
    const files = {};
    for (let i = 0; i < paths.length; i++) files[paths[i]] = await readText(state.store, paths[i]);
    return files;
  }

  function download(name, bytes, type) {
    const blob = new Blob([bytes], { type: type || "application/octet-stream" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
  }

  function speechAvailable() {
    return typeof speechSynthesis !== "undefined";
  }

  function dictationEngine() {
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  async function refreshSecrets(state) {
    const env = await readText(state.store, "_secrets/.env");
    const parsed = DeweySecrets.parseEnv(env);
    const conflicts = env.split(/\r?\n/).filter(function (ln) { return /^# conflict /.test(ln); });
    $("secretList").innerHTML = (parsed.order.length ? parsed.order.map(function (name) {
      const st = parsed.settings[name] || {};
      return "<div class=\"result\"><strong>" + esc(name) + "</strong><small>" + esc(st.label || "") + " · " + esc(st.scope || "global") +
        "</small><div class=\"row-start\"><button type=\"button\" data-show=\"" + esc(name) + "\">Show</button>" +
        "<button type=\"button\" data-del=\"" + esc(name) + "\">Delete</button></div><code class=\"secret-val\" data-name=\"" + esc(name) + "\">••••</code></div>";
    }).join("") : "<p class=\"muted\">No secrets yet.</p>") +
      (conflicts.length ? "<p>pick one</p>" + conflicts.map(function (c) { return "<div class=\"result\">" + esc(c) + "</div>"; }).join("") : "");
    $("secretList").onclick = async function (ev) {
      const show = ev.target.getAttribute && ev.target.getAttribute("data-show");
      const del = ev.target.getAttribute && ev.target.getAttribute("data-del");
      if (show) {
        const el = $("secretList").querySelector('.secret-val[data-name="' + show + '"]');
        if (el) el.textContent = parsed.values[show] || "";
      }
      if (del) {
        parsed.order = parsed.order.filter(function (n) { return n !== del; });
        delete parsed.values[del];
        await writeText(state, "_secrets/.env", DeweySecrets.serializeEnv(parsed));
        await refreshSecrets(state);
      }
    };
  }

  async function saveSecret(state) {
    const name = $("secretName").value.trim();
    const value = $("secretValue").value;
    if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(name)) { $("secretName").focus(); return; }
    const parsed = DeweySecrets.parseEnv(await readText(state.store, "_secrets/.env"));
    if (parsed.order.indexOf(name) === -1) parsed.order.push(name);
    parsed.values[name] = value;
    await writeText(state, "_secrets/.env", DeweySecrets.serializeEnv(parsed));
    let example = await readText(state.store, "_secrets/.env.example");
    if (example.indexOf(name + "=") === -1) example += (example && !example.endsWith("\n") ? "\n" : "") + "# " + name + "=\n";
    await writeText(state, "_secrets/.env.example", example);
    $("secretValue").value = "";
    await refreshSecrets(state);
  }

  function openCards() {
    if (!deck) return [];
    return Object.keys(deck.cards).map(function (id) { return deck.cards[id]; }).filter(function (c) { return c.status === "open"; });
  }

  function renderDeck() {
    const open = openCards();
    currentCard = open[0] || null;
    const badge = $("deckBadge");
    if (badge) {
      badge.textContent = String(open.length);
      badge.classList.toggle("hidden", open.length === 0);
    }
    $("deckCounts").textContent = open.length + " open review cards. Active decision backend: rules.";
    if (!currentCard) {
      $("deckCard").innerHTML = "<p class=\"muted\">No review cards waiting.</p>";
      $("deckChoices").innerHTML = "";
    } else {
      if (currentCard.kind === "skill-output") {
        const ev = currentCard.checks ? DeweySkillBuilder.evaluateChecks(currentCard.checks, currentCard.output) : null;
        $("deckCard").innerHTML = "<strong>Skill: " + esc(currentCard.skill) + "</strong>" +
          (currentCard.input ? "<p class=\"muted\">Input</p><pre class=\"deck-text\">" + esc(currentCard.input) + "</pre>" : "") +
          "<p class=\"muted\">Output" + (currentCard.private ? " · private" : "") + "</p><pre class=\"deck-text\">" + esc(currentCard.output) + "</pre>" +
          (ev ? "<p class=\"muted\">Your learned checks: " + (ev.pass ? "passes" : "FAILS " + esc(ev.results.filter(function (r) { return !r.pass; }).map(function (r) { return r.check.type + " " + r.check.value; }).join(", "))) + "</p>" : "") +
          "<p>Confirm if it is right. Reject if it is not, then pick why.</p><label>Note (optional, helps the skill learn) <input type=\"text\" id=\"deckNote\"></label>";
      } else {
        $("deckCard").innerHTML = "<strong>" + esc(currentCard.question_id) + "</strong><p>Proposed: " + esc(currentCard.proposed) +
          "</p><p class=\"muted\">Confidence " + esc(currentCard.confidence) + " · " + esc(currentCard.band) + "</p>";
      }
      $("deckChoices").innerHTML = (currentCard.options || []).map(function (opt, i) {
        return "<button type=\"button\" data-choice=\"" + esc(opt) + "\">" + (i + 1) + ". " + esc(opt) + "</button>";
      }).join("");
    }
    $("deckHistory").innerHTML = (deck.history || []).slice(-12).map(function (c) {
      return "<div class=\"result\"><strong>" + esc(c.question_id || c.card_id) + "</strong><small>" + esc(c.status) + " · " + esc(c.owner_label || "") + "</small></div>";
    }).join("") || "<p class=\"muted\">No swipes yet.</p>";
    const labels = DeweySwipe.trainingLabels(deck.history || []);
    $("deckTraining").innerHTML = "<p>" + labels.length + " confirmed labels.</p>" +
      "<p class=\"muted\">Train from confirmed swipes needs VegaML on this PC. Roll back and Jev export stay available after labels exist.</p>";
  }

  async function persistDeck(state) {
    const lines = (deck.history || []).map(function (c) { return JSON.stringify(c); }).join("\n");
    await writeText(state, "_meta/decisions/swipe-cards.jsonl", lines ? lines + "\n" : "");
  }

  async function loadDeck(state) {
    deck = new DeweySwipe.Deck();
    const text = await readText(state.store, "_meta/decisions/swipe-cards.jsonl");
    text.split(/\r?\n/).forEach(function (line) {
      if (!line.trim()) return;
      try {
        const card = JSON.parse(line);
        if (card.card_id) {
          deck.cards[card.card_id] = card;
          deck.history.push(card);
        }
      } catch (e) {}
    });
    renderDeck();
  }

  function renderOnboard() {
    const mod = MODULES[onboardIndex];
    $("onboardModule").textContent = mod.id + " " + mod.title + (mod.path ? " → " + mod.path : "");
    const Rec = dictationEngine();
    $("dictationNote").textContent = Rec
      ? "Browser speech recognition uses the browser vendor's speech service."
      : "Dictation is unavailable in this browser. Typing still works.";
  }

  async function refreshReview(state) {
    const paths = (await state.store.list()).filter(function (p) { return p.indexOf("_proposed/") === 0; });
    $("reviewList").innerHTML = paths.length ? paths.map(function (p) {
      return "<div class=\"result\"><strong>" + esc(p) + "</strong><div class=\"row-start\"><button type=\"button\" data-approve=\"" + esc(p) + "\">Approve</button><button type=\"button\" data-skip=\"" + esc(p) + "\">Skip</button></div></div>";
    }).join("") : "<p class=\"muted\">No proposals waiting.</p>";
    const eye = (state.needsEye || []);
    $("needsEye").innerHTML = eye.length ? eye.map(function (p) {
      return "<div class=\"result\"><strong>" + esc(p) + "</strong><small>protected file changed outside the app</small><div class=\"row-start\"><button type=\"button\" data-accept=\"" + esc(p) + "\">Accept</button><button type=\"button\" data-restore=\"" + esc(p) + "\">Restore</button></div></div>";
    }).join("") : "<p class=\"muted\">Nothing waiting.</p>";
    $("needsEye").onclick = async function (ev) {
      const accept = ev.target.getAttribute && ev.target.getAttribute("data-accept");
      const restore = ev.target.getAttribute && ev.target.getAttribute("data-restore");
      const path = accept || restore;
      if (!path) return;
      const key = "dewey-protected-ledger";
      const snapsKey = "dewey-approved-text";
      const ledger = JSON.parse(localStorage.getItem(key) || "{}");
      const snaps = JSON.parse(localStorage.getItem(snapsKey) || "{}");
      if (restore) {
        if (!snaps[path]) return;
        await writeText(state, path, snaps[path]);
      }
      ledger[path] = await state.store.hash(path);
      snaps[path] = await readText(state.store, path);
      localStorage.setItem(key, JSON.stringify(ledger));
      localStorage.setItem(snapsKey, JSON.stringify(snaps));
      state.needsEye = (state.needsEye || []).filter(function (p) { return p !== path; });
      await refresh(state);
    };
    $("reviewList").onclick = async function (ev) {
      const approve = ev.target.getAttribute && ev.target.getAttribute("data-approve");
      const skip = ev.target.getAttribute && ev.target.getAttribute("data-skip");
      if (approve) {
        const text = await readText(state.store, approve);
        const target = (text.match(/^target:\s*(.+)$/m) || [])[1];
        const proposed = text.split("## Proposed content\n")[1];
        if (target && proposed != null) await writeText(state, target.trim(), proposed);
        await state.store.move(approve, "_archive/" + approve);
        await refresh(state);
      }
      if (skip) {
        await state.store.move(skip, "_archive/" + skip);
        await refresh(state);
      }
    };
  }

  async function refreshChat(state, files) {
    const chart = DeweyRoster.orgChart(files, {});
    const targets = ["Dewey assistant"].concat((chart.chiefs || []).map(function (id) { return "Chief " + id; }))
      .concat((chart.standalone || []).map(function (a) { return a.name || a.id; }));
    $("chatTarget").innerHTML = targets.map(function (t) { return "<option>" + esc(t) + "</option>"; }).join("");
    const businesses = Object.keys(files).filter(function (p) { return /^core\/business\/[^/]+\/business\.md$/.test(p); })
      .map(function (p) { return p.split("/")[2]; });
    $("chatBusiness").innerHTML = "<option value=\"\">shared</option>" + businesses.map(function (b) { return "<option>" + esc(b) + "</option>"; }).join("");
  }

  async function refreshStorage(state, settings, catalog) {
    const offers = DeweyAdapters.offersForDevice(navigator.userAgent, !!window.showDirectoryPicker);
    let rcloneInstalled = false;
    if (state.modeB && state.store && state.store.token) {
      try {
        const res = await fetch("/api/storage/rclone", { headers: { "X-Dewey-Token": state.store.token } });
        const data = await res.json();
        rcloneInstalled = !!data.available;
      } catch (e) {}
    }
    const rclone = DeweyAdapters.rcloneStatus(rcloneInstalled);
    const items = DeweyCreated.searchCatalog(catalog, "", { includePrivate: true });
    const targets = ((settings.storage || {}).targets) || [{ id: "internal", type: "internal" }];
    $("storageList").innerHTML = targets.map(function (t) {
      const count = items.filter(function (item) { return ((item.storage && item.storage.target) || "internal") === t.id; }).length;
      return "<div class=\"result\"><strong>" + esc(t.label || t.id) + "</strong><small>" + esc(t.type || "") + " · " + count + " items · last test: not run</small></div>";
    }).join("");
    $("storageNote").textContent = (offers.offersLocal ? "External local folders are available on this browser." : "This browser does not offer external local folders. Internal and cloud storage are available.") +
      (rclone.available ? " rclone is installed." : " rclone is not installed, so that option is unavailable.") +
      " Cloud targets say they are not configured until a secret is saved.";
    const localOpt = $("storageType").querySelector('option[value="external-local"]');
    if (localOpt) localOpt.disabled = !offers.offersLocal;
    const rcloneOpt = $("storageType").querySelector('option[value="rclone"]');
    if (rcloneOpt) rcloneOpt.disabled = !rclone.available;
  }

  async function refreshVoice(settings, files) {
    const voice = settings.voice || {};
    const tts = voice.tts || {};
    const stt = voice.stt || {};
    $("autoRead").checked = !!tts.auto_read_replies;
    const voices = JSON.parse((files && files["_meta/voices.json"]) || "{}");
    const overrides = voices.agents || {};
    const agentRows = Object.keys(files || {}).filter(function (p) { return /^agents\/[^/]+\/agent\.md$/.test(p); }).map(function (p) {
      const parsed = DeweyRoster.parseAgent(files[p]);
      const id = (parsed.frontmatter && parsed.frontmatter.id) || p.split("/")[1];
      const voice = (overrides[id] && overrides[id].tts && overrides[id].tts.backend) || (parsed.frontmatter && parsed.frontmatter.voice) || "global";
      return "<div class=\"result\"><strong>" + esc(id) + "</strong><small>" + esc(voice) + "</small> <button type=\"button\" data-voice-agent=\"" + esc(id) + "\" data-voice=\"" + esc(voice) + "\">Test this voice</button></div>";
    }).join("");
    $("voiceList").innerHTML =
      "<div class=\"result\"><strong>TTS</strong><small>" + esc(tts.backend || "system") + " · fallback " + esc((tts.fallback || []).join(", ")) + "</small></div>" +
      "<div class=\"result\"><strong>STT</strong><small>" + esc(stt.backend || "browser") + "</small></div>" +
      "<div class=\"result\"><strong>System voice</strong><small>" + (speechAvailable() ? "available" : "System voice is unavailable in this browser.") + "</small></div>" +
      agentRows;
  }

  let lastChart = { top: [], standalone: [] };
  let lastFiles = {};

  function renderOrg(chart, files) {
    lastChart = chart || lastChart;
    lastFiles = files || lastFiles;
    const selected = $("chartBusiness") ? $("chartBusiness").value : "";
    const businesses = [];
    Object.keys(lastFiles).forEach(function (p) {
      const m = p.match(/^core\/business\/([^/]+)\/bindings\.json$/);
      if (m && businesses.indexOf(m[1]) === -1) businesses.push(m[1]);
    });
    if ($("chartBusiness")) {
      const current = selected;
      $("chartBusiness").innerHTML = "<option value=\"\">All</option>" + businesses.map(function (b) {
        return "<option value=\"" + esc(b) + "\"" + (b === current ? " selected" : "") + ">" + esc(b) + "</option>";
      }).join("");
    }
    function swatch(a) {
      return /^#[0-9a-fA-F]{3,8}$/.test(a.color || "") ? "<span class=\"swatch\" style=\"background:" + a.color + "\"></span> " : "";
    }
    function agentHtml(a) {
      return "<li><strong>" + swatch(a) + esc(a.name || a.id) + "</strong> · " + esc(a.avatar || "") + " · " + esc(a.role || "") +
        " · " + esc((a.llm || "no LLM") + (a.model ? " / " + a.model : "")) + " · " + esc(a.voice || "voice") +
        (a.problems && a.problems.length ? " <span class=\"problem\">" + esc(a.problems.join(", ")) + "</span>" : "") +
        " <button type=\"button\" data-talk=\"" + esc(a.id) + "\">Talk to</button>" +
        " <button type=\"button\" data-edit-agent=\"" + esc(a.id) + "\">Edit</button>" +
        " <button type=\"button\" data-runs=\"" + esc(a.id) + "\">Recent runs</button></li>";
    }
    function teamHtml(n) {
      const attached = selected && (n.businesses || []).indexOf(selected) !== -1;
      const cls = selected ? (attached ? "attached" : "dim-node") : "";
      return "<li class=\"" + cls + "\"><strong>" + esc(n.id) + "</strong> · " + esc((n.businesses || []).join(", ") || "no business") +
        (n.problems && n.problems.length ? " <span class=\"problem\">" + esc(n.problems.join(", ")) + "</span>" : "") +
        " <button type=\"button\" data-talk=\"" + esc(n.chief || n.id) + "\">Talk to</button>" +
        " <button type=\"button\" data-edit-team=\"" + esc(n.id) + "\">Edit</button>" +
        " <button type=\"button\" data-runs=\"" + esc(n.id) + "\">Recent runs</button>" +
        "<ul>" + (n.agents || []).map(agentHtml).join("") + (n.sub_teams || []).map(teamHtml).join("") + "</ul></li>";
    }
    function row(kind, id, title, detail, path) {
      return "<div class=\"result\"><strong>" + esc(title) + "</strong><small>" + esc(detail) + "</small> " +
        "<button type=\"button\" data-edit-" + kind + "=\"" + esc(id) + "\">Edit</button> " +
        "<button type=\"button\" data-retire=\"" + esc(path) + "\">Retire</button></div>";
    }
    const agents = DeweyRoster.indexRoster(lastFiles).agents;
    const teams = DeweyRoster.indexRoster(lastFiles).teams;
    $("orgChart").innerHTML = "<ul>" + (lastChart.top || []).map(teamHtml).join("") + "</ul>" +
      "<p>Standalone</p><ul>" + (lastChart.standalone || []).map(agentHtml).join("") + "</ul>";
    $("agentList").innerHTML = Object.keys(agents).map(function (id) {
      const fm = agents[id].frontmatter || {};
      return row("agent", id, fm.name || id, fm.role || "agent", "agents/" + id + "/agent.md");
    }).join("") || "<p class=\"muted\">No agents yet.</p>";
    $("teamList").innerHTML = Object.keys(teams).map(function (id) {
      const fm = teams[id].frontmatter || {};
      return row("team", id, fm.name || id, fm.kind || "team", "teams/" + id + "/team.md");
    }).join("") || "<p class=\"muted\">No teams yet.</p>";
    if ($("chartSlots")) {
      if (!selected || !lastFiles["core/business/" + selected + "/bindings.json"]) {
        $("chartSlots").textContent = selected ? "No bindings for " + selected + "." : "";
      } else {
        try {
          const binding = JSON.parse(lastFiles["core/business/" + selected + "/bindings.json"]);
          const names = Object.keys(binding.secrets || {});
          $("chartSlots").textContent = names.length ? "Credential slots: " + names.join(", ") : "No credential slots mapped.";
        } catch (e) {
          $("chartSlots").textContent = "Bindings could not be read.";
        }
      }
    }
  }

  async function refresh(state) {
    const files = await loadFiles(state);
    const settings = JSON.parse(files["_meta/settings.json"] || "{}");
    const catalog = files["created/_index.jsonl"] || "";
    const items = DeweyCreated.searchCatalog(catalog, "", { includePrivate: true });
    $("createdList").innerHTML = items.length ? items.map(function (item) {
      return "<div class=\"result\"><strong>" + esc(item.title || item.id) + "</strong><small>" +
        esc((item.category || "") + " · " + ((item.storage && item.storage.location) || "")) + "</small></div>";
    }).join("") : "<p class=\"muted\">No created items yet.</p>";
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      const q = DeweyCreated.quotaState(est, (settings.storage && settings.storage.quota_warn_percent) || 70, 0);
      $("createdQuota").textContent = q.known ? ("Used " + q.used + " of " + (q.used + q.available) + " bytes.") : q.text;
      $("storageQuota").textContent = $("createdQuota").textContent;
    }
    await refreshStorage(state, settings, catalog);
    await refreshVoice(settings, files);
    const connections = {};
    (settings.providers || []).forEach(function (p) { if (p.id) connections[p.id] = true; });
    const chart = DeweyRoster.orgChart(files, connections);
    renderOrg(chart, files);
    const snippet = DeweyOutside.mcpSnippet("claude-desktop", "dewey");
    $("outsidePanel").innerHTML = "<p>Mode B MCP: <code>python runtime/os.py --mcp</code> or <code>http://127.0.0.1:8765/mcp</code>.</p><pre>" +
      esc(JSON.stringify(snippet.json, null, 2)) + "</pre><p>" + esc(snippet.http.url + " · " + snippet.http.header) + "</p>";
    await refreshSecrets(state);
    await loadDeck(state);
    renderOnboard();
    await refreshReview(state);
    await refreshChat(state, files);
    const providers = settings.providers || [];
    $("decisionPath").textContent = providers.length
      ? "Decision path: configured providers, then generative JSON, then rules."
      : "Decision path: rules. No decision model is connected on this device.";
    $("settingsList").innerHTML = "<div class=\"result\"><strong>Providers</strong><small>" + providers.length + " configured</small></div>" +
      "<div class=\"result\"><strong>Mode</strong><small>" + esc(state.store && state.store.kind) + "</small></div>";
    const policy = DeweyOutside.loadPolicy(files["_meta/external-access.json"] || "");
    $("policyAccess").value = policy.profile.access_level || "read-only";
    $("policyPrivate").checked = !!policy.profile.allow_private;
    $("policyDecide").checked = policy.profile.allow_decision_tool !== false;
  }

  function bind(state) {
    $("secretForm").onsubmit = function (ev) { ev.preventDefault(); saveSecret(state); };
    $("providerForm").onsubmit = async function (ev) {
      ev.preventDefault();
      const settings = JSON.parse(await readText(state.store, "_meta/settings.json") || "{}");
      settings.providers = settings.providers || [];
      const id = $("providerPreset").value;
      const secret = $("providerSecret").value.trim();
      settings.providers = settings.providers.filter(function (p) { return p.id !== id; });
      const model = ($("providerModel") && $("providerModel").value.trim()) || "";
      settings.providers.push(model ? { id: id, secret: secret || "", model: model } : { id: id, secret: secret || "" });
      await writeText(state, "_meta/settings.json", JSON.stringify(settings, null, 2) + "\n");
      $("providerNote").textContent = "Saved " + id + ". Keys stay in _secrets/.env.";
      await refresh(state);
    };
    $("providerTest").onclick = async function () {
      const id = $("providerPreset").value;
      const secret = $("providerSecret").value.trim();
      const env = DeweySecrets.parseEnv(await readText(state.store, "_secrets/.env"));
      if (id === "vegaml-serve" || id === "laya-serve" || id === "webllm" || id === "transformersjs") {
        $("providerNote").textContent = id + " is not configured on this device.";
        return;
      }
      const preset = DeweyProviders.PRESETS[id] || {};
      if (preset.style === "openai") {
        const secretName = secret || preset.secretName || "";
        if (preset.kind === "cloud" && (!secretName || !env.values[secretName])) {
          $("providerNote").textContent = id + " is not configured. Add the key " + (secretName || "") + " on the Secrets screen first.";
          return;
        }
        $("providerNote").textContent = "Asking " + id + " for its models...";
        try {
          const settings = JSON.parse(await readText(state.store, "_meta/settings.json") || "{}");
          const pending = { providers: (settings.providers || []).filter(function (p) { return p.id !== id; }).concat([{ id: id, secret: secretName }]) };
          const r = await DeweyLLM.call({ modeB: !!state.modeB, token: state.store && state.store.token, settings: pending, env: env, origin: "" }, id, "models", {});
          $("providerModels").innerHTML = r.models.slice(0, 400).map(function (m) { return "<option value=\"" + esc(m) + "\"></option>"; }).join("");
          $("providerNote").textContent = "Connected. " + r.models.length + " models available. Pick one in the Model box, then Save provider.";
        } catch (e) {
          $("providerNote").textContent = e.message;
        }
        return;
      }
      if (!secret || !env.values[secret]) {
        $("providerNote").textContent = id + " is not configured.";
        return;
      }
      $("providerNote").textContent = id + " key is present. The connection test runs when the provider answers.";
    };
    $("providerPreset").onchange = async function () {
      const preset = DeweyProviders.PRESETS[$("providerPreset").value] || {};
      const settings = JSON.parse(await readText(state.store, "_meta/settings.json") || "{}");
      const saved = (settings.providers || []).filter(function (p) { return p.id === $("providerPreset").value; })[0] || {};
      $("providerSecret").value = saved.secret || preset.secretName || "";
      $("providerModel").value = saved.model || "";
    };
    $("jevExport").onclick = async function () {
      const labels = DeweySwipe.trainingLabels((deck && deck.history) || []).filter(function (card) {
        return !card.private && !DeweySecrets.scan(JSON.stringify(card)).length;
      });
      const body = labels.map(function (card) { return JSON.stringify(card); }).join("\n");
      await writeText(state, "_meta/decisions/jev-feedback.jsonl", body ? body + "\n" : "");
      $("deckTraining").insertAdjacentHTML("beforeend", "<p>Exported " + labels.length + " confirmed labels. Nothing private was included.</p>");
    };
    $("trainBtn").onclick = async function () {
      if (!state.modeB || !state.store.token) {
        $("deckTraining").insertAdjacentHTML("beforeend", "<p>VegaML is not installed.</p>");
        return;
      }
      const res = await fetch("/api/decision/train", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Dewey-Token": state.store.token },
        body: JSON.stringify({ question_id: "route_skill" })
      });
      const data = await res.json();
      $("deckTraining").insertAdjacentHTML("beforeend", "<p>" + esc(data.reason || "training report ready") + "</p>");
    };
    $("storageTestBtn").onclick = async function () {
      const type = $("storageType").value;
      if (type === "internal") {
        const probe = "dewey-probe";
        await writeText(state, "created/other/_dewey-probe.txt", probe);
        const back = await readText(state.store, "created/other/_dewey-probe.txt");
        $("storageNote").textContent = back === probe ? "Internal target test passed." : "Internal target test failed.";
        await state.store.move("created/other/_dewey-probe.txt", "_archive/created/other/_dewey-probe.txt");
        return;
      }
      const secretName = $("storageSecret").value.trim();
      const env = DeweySecrets.parseEnv(await readText(state.store, "_secrets/.env"));
      const endpoint = $("storageEndpoint").value.trim();
      if (type === "rclone") {
        if (!state.modeB) { $("storageNote").textContent = "rclone is not installed."; return; }
        const res = await fetch("/api/storage/rclone/op", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Dewey-Token": state.store.token },
          body: JSON.stringify({ op: "test", remote: endpoint })
        });
        const data = await res.json();
        $("storageNote").textContent = data.reason || (data.ok ? "rclone test passed." : "rclone is not configured.");
        return;
      }
      if (type === "external-local") {
        $("storageNote").textContent = window.showDirectoryPicker ? "Pick the folder from Open folder. The path stays on this device." : "This browser does not offer external local folders.";
        return;
      }
      if (!secretName || !env.values[secretName] || !endpoint) {
        $("storageNote").textContent = type + " is not configured.";
        return;
      }
      let host = "";
      try { host = new URL(endpoint).host; } catch (e) { host = ""; }
      const secret = env.values[secretName];
      let target;
      if (type === "s3" || type === "webdav") {
        target = new DeweyAdapters.HttpTarget({ adapter: type, base: endpoint, host: host, region: "auto", access: secret, secret: secret, authHeader: "Authorization: Bearer " + secret });
      } else if (type === "rest") {
        target = new DeweyAdapters.RestTarget({ adapter: "rest", base: endpoint, authHeader: "Authorization: Bearer " + secret, put: "/{path}", get: "/{path}", list: "/{prefix}" });
      } else {
        const adapter = type === "gdrive" ? "google-drive" : type;
        target = new DeweyAdapters.OAuthTarget({ adapter: adapter, base: endpoint, accessToken: secret });
      }
      const result = await target.test();
      $("storageNote").textContent = result.ok ? type + " test passed." : type + " test failed at " + result.step + ": " + result.reason;
    };
    $("policyForm").onsubmit = async function (ev) {
      ev.preventDefault();
      const allowPrivate = $("policyPrivate").checked;
      const body = {
        schema: 1,
        default_profile: {
          access_level: $("policyAccess").value,
          allowed_businesses: "all",
          allow_private: false,
          allow_decision_tool: $("policyDecide").checked
        },
        clients: {}
      };
      if (allowPrivate) body.default_profile.allow_private = false;
      await writeText(state, "_meta/external-access.json", JSON.stringify(body, null, 2) + "\n");
      await refresh(state);
    };
    $("storageForm").onsubmit = async function (ev) {
      ev.preventDefault();
      const settings = JSON.parse(await readText(state.store, "_meta/settings.json") || "{}");
      settings.storage = settings.storage || { targets: [] };
      const type = $("storageType").value;
      const id = ($("storageLabel").value || type).toLowerCase().replace(/[^a-z0-9-]+/g, "-") || type;
      settings.storage.targets = settings.storage.targets || [];
      const secretName = $("storageSecret").value.trim();
      const entry = { id: id, type: type, label: $("storageLabel").value || id };
      const endpoint = $("storageEndpoint").value.trim();
      if (type === "rclone" && endpoint) entry.remote = endpoint;
      else if (endpoint) entry.base = endpoint;
      if (secretName) entry.secret = secretName;
      settings.storage.targets.push(entry);
      if (secretName && $("storageSecretValue").value) {
        $("secretName").value = secretName;
        $("secretValue").value = $("storageSecretValue").value;
        await saveSecret(state);
      }
      await writeText(state, "_meta/settings.json", JSON.stringify(settings, null, 2) + "\n");
      await refresh(state);
    };
    $("autoRead").onchange = async function () {
      const settings = JSON.parse(await readText(state.store, "_meta/settings.json") || "{}");
      settings.voice = settings.voice || {};
      settings.voice.tts = settings.voice.tts || {};
      settings.voice.tts.auto_read_replies = $("autoRead").checked;
      await writeText(state, "_meta/settings.json", JSON.stringify(settings, null, 2) + "\n");
    };
    $("ttsTestBtn").onclick = async function () {
      const settings = JSON.parse(await readText(state.store, "_meta/settings.json") || "{}");
      const backend = (settings.voice && settings.voice.tts && settings.voice.tts.backend) || "system";
      const cloudKeys = { elevenlabs: "ELEVENLABS_API_KEY", "fish-audio": "FISH_AUDIO_API_KEY", "openai-speech": "OPENAI_API_KEY", "custom-rest": "" };
      if (cloudKeys[backend] != null && backend !== "system") {
        const env = DeweySecrets.parseEnv(await readText(state.store, "_secrets/.env"));
        const keyName = cloudKeys[backend];
        if (!keyName || !env.values[keyName]) {
          $("voiceNote").textContent = backend + " is not configured.";
          return;
        }
      }
      if (!speechAvailable()) { $("voiceNote").textContent = "System voice is unavailable in this browser."; return; }
      const u = new SpeechSynthesisUtterance("Dewey voice test");
      speechSynthesis.speak(u);
      $("voiceNote").textContent = "Spoke with the system voice.";
    };
    $("sttTestBtn").onclick = function () {
      const Rec = dictationEngine();
      $("voiceNote").textContent = Rec
        ? "Browser speech recognition uses the browser vendor's speech service."
        : "Dictation is unavailable in this browser. Typing still works.";
    };
    function commaList(id) {
      return $(id).value.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
    }
    function agentFields() {
      return {
        id: $("agentId").value.trim(),
        name: $("agentName").value.trim(),
        role: $("agentRole").value.trim(),
        avatar: $("agentAvatar").value.trim() || "pen",
        color: $("agentColor").value.trim() || "#3b82f6",
        llm: {
          connection: $("agentLlm").value.trim(),
          model: $("agentModel").value.trim(),
          thinking: $("agentThinking").checked,
          tool_trimming: $("agentTrim").checked,
          temperature: $("agentTemp").value === "" ? 0.7 : Number($("agentTemp").value),
          token_budget: $("agentBudget").value === "" ? 8000 : Number($("agentBudget").value)
        },
        decision_model: $("agentDecision").value.trim() || "inherit",
        voice: $("agentVoice").value.trim(),
        skills: commaList("agentSkills"),
        created_categories: commaList("agentCategories"),
        can_see_private: $("agentPrivate").checked,
        business_scope: $("agentScope").value.trim() || "dynamic",
        delegates_to: commaList("agentDelegates"),
        version: Number($("agentVersion").value) || 1
      };
    }
    function sectionText(body, title) {
      const match = String(body || "").match(new RegExp("## " + title + "\\n([\\s\\S]*?)(?=\\n## |$)"));
      return match ? match[1].trim() : "";
    }
    function fillAgentForm(text, id) {
      const parsed = DeweyRoster.parseAgent(text || "");
      const fm = parsed.frontmatter || {};
      const llm = fm.llm && typeof fm.llm === "object" ? fm.llm : {};
      $("agentId").value = fm.id || id || "";
      $("agentName").value = fm.name || "";
      $("agentRole").value = fm.role || "";
      $("agentAvatar").value = fm.avatar || "pen";
      $("agentColor").value = fm.color || "#3b82f6";
      $("agentLlm").value = llm.connection || "";
      $("agentModel").value = llm.model || "";
      $("agentThinking").checked = !!llm.thinking;
      $("agentTrim").checked = llm.tool_trimming !== false;
      $("agentTemp").value = llm.temperature == null ? 0.7 : llm.temperature;
      $("agentBudget").value = llm.token_budget == null ? 8000 : llm.token_budget;
      $("agentDecision").value = fm.decision_model || "inherit";
      $("agentVoice").value = fm.voice || "";
      $("agentSkills").value = Array.isArray(fm.skills) ? fm.skills.join(", ") : (fm.skills || "");
      $("agentCategories").value = Array.isArray(fm.created_categories) ? fm.created_categories.join(", ") : (fm.created_categories || "");
      $("agentPrivate").checked = !!fm.can_see_private;
      $("agentScope").value = fm.business_scope || "dynamic";
      $("agentDelegates").value = Array.isArray(fm.delegates_to) ? fm.delegates_to.join(", ") : (fm.delegates_to || "");
      $("agentVersion").value = fm.version || 1;
      $("agentPersona").value = sectionText(parsed.body, "Persona");
      $("agentStanding").value = sectionText(parsed.body, "Standing instructions");
      $("agentNever").value = sectionText(parsed.body, "Never");
    }
    async function speakVoice(label) {
      if (label === "muted") { return label + " is muted."; }
      if (label && label !== "system" && label !== "global") {
        const env = DeweySecrets.parseEnv(await readText(state.store, "_secrets/.env"));
        const key = label === "elevenlabs" ? "ELEVENLABS_API_KEY" : label === "fish-audio" ? "FISH_AUDIO_API_KEY" : "";
        if (key && !env.values[key]) return label + " is not configured.";
      }
      if (!speechAvailable()) return "System voice is unavailable in this browser.";
      speechSynthesis.speak(new SpeechSynthesisUtterance("Dewey voice test."));
      return "Spoke with the system voice.";
    }
    $("agentLlmTest").onclick = async function () {
      const id = $("agentLlm").value.trim();
      const settings = JSON.parse(await readText(state.store, "_meta/settings.json") || "{}");
      const found = (settings.providers || []).filter(function (p) { return p.id === id; })[0];
      const env = DeweySecrets.parseEnv(await readText(state.store, "_secrets/.env"));
      if (!id || !found || (found.secret && !env.values[found.secret])) {
        $("agentNote").textContent = (id || "LLM connection") + " is not configured.";
        return;
      }
      $("agentNote").textContent = id + " is configured on this device.";
    };
    $("agentVoiceTest").onclick = async function () {
      $("agentNote").textContent = await speakVoice($("agentVoice").value.trim() || "global");
    };
    $("voiceList").onclick = async function (ev) {
      const label = ev.target.getAttribute && ev.target.getAttribute("data-voice");
      if (label == null) return;
      $("voiceNote").textContent = await speakVoice(label);
    };
    $("agentForm").onsubmit = function (ev) {
      ev.preventDefault();
      const fields = agentFields();
      const body = "## Persona\n" + $("agentPersona").value.trim() + "\n\n## Standing instructions\n" + $("agentStanding").value.trim() + "\n\n## Never\n" + $("agentNever").value.trim() + "\n";
      const draft = DeweyRoster.talkingDraft(fields, body);
      $("agentDraft").classList.remove("hidden");
      $("agentDraft").innerHTML = "<p>Confirm before save</p><pre>" + esc(draft.draft) + "</pre><div class=\"row-start\"><button type=\"button\" id=\"agentSave\">Save</button><button type=\"button\" id=\"agentSkip\">Skip</button></div>";
      $("agentSave").onclick = async function () {
        const saved = DeweyRoster.confirmTalking(draft, true);
        if (saved.written) {
          const files = await loadFiles(state);
          files["agents/" + fields.id + "/agent.md"] = saved.text;
          const blocked = DeweyRoster.validateRoster(files).errors.filter(function (e) { return e.indexOf(fields.id) !== -1; });
          if (blocked.length) { $("agentNote").textContent = blocked.join("; "); return; }
          await writeText(state, "agents/" + fields.id + "/agent.md", saved.text);
        }
        $("agentDraft").classList.add("hidden");
        await refresh(state);
      };
      $("agentSkip").onclick = function () { $("agentDraft").classList.add("hidden"); };
    };
    function teamFields() {
      return {
        id: $("teamId").value.trim(),
        name: $("teamName").value.trim(),
        kind: $("teamKind").value,
        chief: $("teamChief").value.trim(),
        agents: commaList("teamAgents"),
        sub_teams: commaList("teamSubs"),
        businesses: commaList("teamBusinesses"),
        shared_allowed: $("teamShared").checked,
        max_depth: Number($("teamDepth").value) || 4,
        budget: {
          tokens: $("teamTokens").value === "" ? null : Number($("teamTokens").value),
          cost: $("teamCost").value === "" ? null : Number($("teamCost").value)
        },
        version: Number($("teamVersion").value) || 1
      };
    }
    function fillTeamForm(text, id) {
      const parsed = DeweyRoster.parseTeam(text || "");
      const fm = parsed.frontmatter || {};
      const budget = fm.budget && typeof fm.budget === "object" ? fm.budget : {};
      $("teamId").value = fm.id || id || "";
      $("teamName").value = fm.name || "";
      $("teamKind").value = fm.kind === "org" ? "org" : "team";
      $("teamChief").value = fm.chief || "";
      $("teamAgents").value = Array.isArray(fm.agents) ? fm.agents.join(", ") : (fm.agents || "");
      $("teamSubs").value = Array.isArray(fm.sub_teams) ? fm.sub_teams.join(", ") : (fm.sub_teams || "");
      $("teamBusinesses").value = Array.isArray(fm.businesses) ? fm.businesses.join(", ") : (fm.businesses || "");
      $("teamShared").checked = !!fm.shared_allowed;
      $("teamDepth").value = fm.max_depth || 4;
      $("teamTokens").value = budget.tokens == null ? "" : budget.tokens;
      $("teamCost").value = budget.cost == null ? "" : budget.cost;
      $("teamVersion").value = fm.version || 1;
      $("teamPurpose").value = sectionText(parsed.body, "Purpose");
      $("teamSplit").value = sectionText(parsed.body, "How work is split");
    }
    $("teamForm").onsubmit = function (ev) {
      ev.preventDefault();
      const fields = teamFields();
      const body = "## Purpose\n" + $("teamPurpose").value.trim() + "\n\n## How work is split\n" + $("teamSplit").value.trim() + "\n";
      const text = DeweyRoster.buildTeamFile(fields, body);
      $("teamDraft").classList.remove("hidden");
      $("teamDraft").innerHTML = "<p>Confirm before save</p><pre>" + esc(text) + "</pre><div class=\"row-start\"><button type=\"button\" id=\"teamSave\">Save</button><button type=\"button\" id=\"teamSkip\">Skip</button></div>";
      $("teamSave").onclick = async function () {
        const files = await loadFiles(state);
        const path = "teams/" + fields.id + "/team.md";
        files[path] = text;
        const parsed = DeweyRoster.parseTeam(text).frontmatter;
        const idx = DeweyRoster.validateRoster(files).index;
        const problems = [];
        if (parsed.chief && !idx.agents[parsed.chief]) problems.push("missing agent " + parsed.chief);
        (parsed.agents || []).forEach(function (a) { if (!idx.agents[a]) problems.push("missing agent " + a); });
        (parsed.sub_teams || []).forEach(function (s) { if (!idx.teams[s]) problems.push("missing team " + s); });
        DeweyRoster.validateRoster(files).errors.forEach(function (e) {
          if (e.indexOf(fields.id) !== -1) problems.push(e);
        });
        if (problems.length) { $("rosterNote").textContent = problems.join("; "); return; }
        await writeText(state, path, text);
        $("teamDraft").classList.add("hidden");
        await refresh(state);
      };
      $("teamSkip").onclick = function () { $("teamDraft").classList.add("hidden"); };
    };
    $("bindForm").onsubmit = async function (ev) {
      ev.preventDefault();
      const slug = $("bindBusiness").value.trim();
      if (!slug) return;
      const path = "core/business/" + slug + "/bindings.json";
      let existing = {};
      try { existing = JSON.parse(await readText(state.store, path) || "{}"); } catch (e) { existing = {}; }
      const secrets = {};
      $("bindSecrets").value.split("\n").forEach(function (line) {
        const cut = line.indexOf("=");
        if (cut > 0) secrets[line.slice(0, cut).trim()] = line.slice(cut + 1).trim();
      });
      const next = Object.assign({}, existing, {
        schema: 1,
        business: slug,
        teams: commaList("bindTeams"),
        agents: commaList("bindAgents"),
        secrets: secrets,
        shared_slots: commaList("bindShared"),
        storage: Object.assign({}, existing.storage || {}, { prefix: $("bindPrefix").value.trim() })
      });
      await writeText(state, path, JSON.stringify(next, null, 2) + "\n");
      $("bindNote").textContent = "Saved names only. Secret values stay in _secrets/.env.";
      await refresh(state);
    };
    $("openChart").onclick = function () {
      $("orgHeading").scrollIntoView({ block: "start" });
    };
    $("chartBusiness").onchange = function () { renderOrg(lastChart, lastFiles); };
    $("agentsScreen").onclick = async function (ev) {
      const t = ev.target;
      if (!t.getAttribute) return;
      const talk = t.getAttribute("data-talk");
      if (talk) {
        document.querySelector('#screenNav button[data-screen="chat"]').click();
        $("chatTarget").value = talk;
        return;
      }
      const editAgent = t.getAttribute("data-edit-agent");
      if (editAgent) {
        fillAgentForm(await readText(state.store, "agents/" + editAgent + "/agent.md"), editAgent);
        return;
      }
      const editTeam = t.getAttribute("data-edit-team");
      if (editTeam) {
        fillTeamForm(await readText(state.store, "teams/" + editTeam + "/team.md"), editTeam);
        return;
      }
      const runs = t.getAttribute("data-runs");
      if (runs) {
        const paths = await state.store.list();
        const hits = [];
        for (let i = 0; i < paths.length; i++) {
          const p = paths[i];
          if (p.indexOf("/runs/") === -1 && p.indexOf("runs/") !== 0) continue;
          if (p.indexOf(runs) !== -1) { hits.push(p); continue; }
          if (/state\.json$/.test(p) && (await readText(state.store, p)).indexOf(runs) !== -1) hits.push(p);
        }
        $("rosterNote").textContent = hits.length ? hits.slice(0, 8).join(", ") : "No recent runs.";
        return;
      }
      const retire = t.getAttribute("data-retire");
      if (retire) {
        if (!confirm("Retire this file to _archive/?")) return;
        const dest = "_archive/" + retire;
        await state.store.move(retire, dest);
        if (state.folder && state.folder !== state.store) {
          try { await state.folder.move(retire, dest); } catch (e) {}
        }
        await refresh(state);
      }
    };
    $("packForm").onsubmit = async function (ev) {
      ev.preventDefault();
      const files = await loadFiles(state);
      const business = $("packBusiness").value.trim();
      const budget = Number($("packBudget").value) || 8000;
      if ($("packKind").value === "brief") {
        const brief = DeweyOutside.buildBrief(files, { business: business || null, budget: budget });
        $("packOut").textContent = brief.brief;
      } else {
        const pack = await DeweyOutside.buildPack(files, { business: business || null });
        if (!pack.ok) { $("packOut").textContent = pack.reason; return; }
        $("packOut").textContent = "Pack files: " + pack.count + ". Excluded: " + (pack.excluded || []).join(", ");
        download("dewey-outside-ai.zip", pack.zip, "application/zip");
      }
    };
    $("outsideImport").onchange = async function () {
      const files = await loadFiles(state);
      const incoming = {};
      for (let i = 0; i < this.files.length; i++) incoming[this.files[i].name] = await this.files[i].text();
      const results = await DeweyOutside.importWork(files, incoming, { source: "outside-ai" });
      for (let i = 0; i < results.length; i++) {
        const r = results[i];
        if (r.ok && r.action === "created" && r.line) {
          const content = incoming[Object.keys(incoming)[i]] || "";
          await writeText(state, r.path, content);
          const catalog = await readText(state.store, "created/_index.jsonl");
          await writeText(state, "created/_index.jsonl", catalog + JSON.stringify(r.line) + "\n");
        }
        if (r.ok && r.action === "proposal") {
          const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
          await writeText(state, "_proposed/" + stamp + "_import.md", "# Proposal\n\n" + (incoming[Object.keys(incoming)[i]] || ""));
        }
      }
      $("importOut").innerHTML = results.map(function (r) {
        return "<div class=\"result\"><strong>" + esc(r.path) + "</strong><small>" + esc(r.ok ? r.action : r.reason) + "</small></div>";
      }).join("");
      await refresh(state);
    };
    function captureNote() {
      const n = $("deckNote");
      if (!n || !currentCard || currentCard.kind !== "skill-output") return;
      const v = n.value.trim();
      currentCard.note = DeweySecrets.scan(v).length ? "(removed: it looked like a secret)" : v;
    }
    $("deckConfirm").onclick = async function () { if (currentCard) { captureNote(); deck.confirm(currentCard.card_id); await persistDeck(state); renderDeck(); } };
    $("deckReject").onclick = function () { if (currentCard) { deck.reject(currentCard.card_id); renderDeck(); } };
    $("deckSkip").onclick = async function () { if (currentCard) { deck.skip(currentCard.card_id); await persistDeck(state); renderDeck(); } };
    $("deckUndo").onclick = async function () { deck.undo(); await persistDeck(state); renderDeck(); };
    $("deckChoices").onclick = async function (ev) {
      const choice = ev.target.getAttribute && ev.target.getAttribute("data-choice");
      if (choice && currentCard) { captureNote(); deck.choose(currentCard.card_id, choice); await persistDeck(state); renderDeck(); }
    };
    document.addEventListener("keydown", function (ev) {
      if ($("deckScreen").hidden || !currentCard) return;
      deck.applyKey(currentCard.card_id, ev.key);
      persistDeck(state).then(renderDeck);
    });
    $("onboardDraft").onclick = async function () {
      const answer = $("onboardAnswer").value;
      if (DeweySecrets.scan(answer).length) { $("onboardCard").classList.remove("hidden"); $("onboardCard").textContent = "Secret scan stopped this answer."; return; }
      const mod = MODULES[onboardIndex];
      const draft = mod.path ? ("# " + mod.title + "\n\n" + answer + "\n") : answer;
      $("onboardCard").classList.remove("hidden");
      $("onboardCard").innerHTML = "<p>Confirm before save" + (mod.path ? " · " + esc(mod.path) : "") + "</p><pre>" + esc(draft) +
        "</pre><div class=\"row-start\"><button type=\"button\" id=\"onboardSave\">Save</button><button type=\"button\" id=\"onboardSkip\">Skip</button></div>";
      $("onboardSave").onclick = async function () {
        if (mod.path) await writeText(state, mod.path, draft);
        $("onboardCard").classList.add("hidden");
        onboardIndex = Math.min(MODULES.length - 1, onboardIndex + 1);
        renderOnboard();
      };
      $("onboardSkip").onclick = function () {
        $("onboardCard").classList.add("hidden");
        onboardIndex = Math.min(MODULES.length - 1, onboardIndex + 1);
        renderOnboard();
      };
    };
    function dictateInto(field) {
      const Rec = dictationEngine();
      if (!Rec) return;
      const rec = new Rec();
      rec.onresult = function (ev) { field.value += ev.results[0][0].transcript; };
      rec.start();
    }
    $("onboardMic").onclick = function () { dictateInto($("onboardAnswer")); };
    $("chatMic").onclick = function () { dictateInto($("chatInput")); };
    $("chatSend").onclick = async function () {
      const text = $("chatInput").value.trim();
      if (!text) return;
      if (DeweySecrets.scan(text).length) {
        $("chatLog").innerHTML += "<div class=\"result\"><strong>Stopped</strong><small>Store as secret or remove the key.</small></div>";
        return;
      }
      const target = $("chatTarget").value;
      const business = $("chatBusiness").value || "shared";
      $("chatLog").innerHTML += "<div class=\"result\"><strong>You → " + esc(target) + "</strong><small>" + esc(business) + "</small><div>" + esc(text) + "</div></div>";
      const result = await DeweyEngine.runRequest({
        request: text,
        business: business,
        runId: "chat",
        files: [],
        providers: {}
      });
      const reply = result.stopped
        ? (result.message || result.reason)
        : ("Decision path finished on rules. Route: " + (((result.decisions || [])[0] || {}).answer || "none") + ". No worker model is connected, so no generative reply was made.");
      $("chatLog").innerHTML += "<div class=\"result\"><strong>" + esc(target) + "</strong><small>" + esc(reply) + "</small></div>";
      $("chatInput").value = "";
      if ($("autoRead").checked && speechAvailable()) speechSynthesis.speak(new SpeechSynthesisUtterance(reply));
    };
    $("chatSpeak").onclick = function () {
      if (!speechAvailable()) return;
      speechSynthesis.speak(new SpeechSynthesisUtterance($("chatLog").innerText || "Dewey"));
    };
  }

  const internals = {
    getDeck: function () { return deck; },
    persistDeck: persistDeck,
    renderDeck: renderDeck,
    readText: readText,
    writeText: writeText
  };

  return { refresh: refresh, bind: bind, internals: internals };
});
