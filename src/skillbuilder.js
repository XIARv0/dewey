(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweySkillBuilder = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  const isNode = typeof module === "object" && module.exports;
  const Names = isNode ? require("./names") : root.DeweyNames;
  const Secrets = isNode ? require("./secrets") : root.DeweySecrets;
  const Gate = isNode ? require("./gate") : root.DeweyGate;
  const Improve = isNode ? require("./improve") : root.DeweyImprove;
  const Swipe = isNode ? require("./swipe") : root.DeweySwipe;

  const LEARNED = "## Learned from your swipes";

  // ---------- pure logic ----------

  function oneLine(s) { return String(s == null ? "" : s).replace(/\s+/g, " ").trim(); }
  function list(s) { return String(s || "").split(/\r?\n/).map(function (l) { return l.replace(/^\s*(?:[-*]|\d+[.)])\s*/, "").trim(); }).filter(Boolean); }
  function words(s) { return String(s || "").trim().split(/\s+/).filter(Boolean); }
  function today() { return new Date().toISOString().slice(0, 10); }
  function hash8(s) {
    let h = 5381;
    const t = String(s);
    for (let i = 0; i < t.length; i++) h = ((h * 33) ^ t.charCodeAt(i)) >>> 0;
    return ("00000000" + h.toString(16)).slice(-8);
  }
  function clip(s, n) { const t = oneLine(s); return t.length > n ? t.slice(0, n - 1) + "..." : t; }

  function skillSlug(name) { return Names.slugify(oneLine(name) || "new-skill"); }

  // fields: { name, purpose, when, inputs, steps, output, check, never }
  function draftSkill(f) {
    const slug = skillSlug(f.name);
    const title = oneLine(f.name) || slug;
    let desc = oneLine(f.purpose) || title;
    const when = oneLine(f.when);
    if (when) desc += ". Use when " + when.replace(/^use when\s+/i, "");
    if (/^[\[{"'>|&*!%@`#-]/.test(desc)) desc = "Skill: " + desc;
    const lines = ["---", "name: " + slug, "description: " + desc, "---", "# " + title, ""];
    lines.push("## When to use", when || "Say when this skill should be used.", "");
    lines.push("## Inputs");
    const inputs = list(f.inputs);
    (inputs.length ? inputs : ["The request, in the owner's words."]).forEach(function (x) { lines.push("- " + x); });
    lines.push("", "## Steps");
    const steps = list(f.steps);
    (steps.length ? steps : ["Do the task."]).forEach(function (x, i) { lines.push((i + 1) + ". " + x); });
    lines.push("", "## Output", oneLine(f.output) || "Say what a finished result looks like.", "");
    lines.push("## Check", oneLine(f.check) || "The owner reads it and confirms it is right.", "");
    lines.push("## Never");
    const never = list(f.never);
    (never.length ? never : ["Never invent facts. Say when something is missing."]).forEach(function (x) { lines.push("- " + x); });
    lines.push("");
    const base = "skills/" + slug + "/";
    const files = {};
    files[base + "SKILL.md"] = lines.join("\n");
    files[base + "test_cases.jsonl"] = "";
    files[base + "lessons.pending.md"] = "# Pending lessons for " + title + "\n\nLessons proposed from your swipes. Only you merge them into lessons.md.\n";
    files[base + "lessons.md"] = "# Lessons for " + title + "\n";
    return { slug: slug, files: files };
  }

  function stripLearned(text) {
    const t = String(text || "").replace(/\r\n/g, "\n");
    const i = t.indexOf("\n" + LEARNED);
    if (i === -1) return t.indexOf(LEARNED) === 0 ? "" : t;
    const rest = t.slice(i + 1);
    const nxt = rest.slice(LEARNED.length).search(/\n## /);
    const after = nxt === -1 ? "" : rest.slice(LEARNED.length + nxt + 1);
    return t.slice(0, i).replace(/\s+$/, "") + (after ? "\n\n" + after : "\n");
  }

  // Latest state of each skill card for this skill.
  function summarize(history, skill) {
    const latest = {};
    (history || []).forEach(function (c) { if (c && c.card_id) latest[c.card_id] = c; });
    const sum = { skill: skill, good: [], bad: [], open: 0, skipped: 0 };
    Object.keys(latest).forEach(function (id) {
      const c = latest[id];
      if (c.kind !== "skill-output" || c.skill !== skill) return;
      if (c.status === "open") sum.open++;
      else if (c.status === "skipped") sum.skipped++;
      else if (c.status === "confirmed") sum.good.push({ id: id, input: c.input, output: c.output, note: c.note || "", private: !!c.private });
      else if (c.status === "corrected") sum.bad.push({ id: id, input: c.input, output: c.output, reason: c.owner_label || "other", note: c.note || "", private: !!c.private });
    });
    return sum;
  }

  function learnedChecks(sum) {
    const checks = [];
    const detail = [];
    const goodW = sum.good.map(function (g) { return words(g.output).length; });
    const tooLong = sum.bad.filter(function (b) { return b.reason === "too long"; });
    const tooShort = sum.bad.filter(function (b) { return b.reason === "too short"; });
    if (tooLong.length && goodW.length) {
      const v = Math.ceil(Math.max.apply(null, goodW) * 1.1);
      checks.push({ type: "max_words", value: v, source: "owner-swipes" });
      const caught = tooLong.filter(function (b) { return words(b.output).length > v; }).length;
      detail.push("max " + v + " words; would have caught " + caught + " of " + tooLong.length + " outputs you called too long");
    }
    if (tooShort.length && goodW.length) {
      const v = Math.max(1, Math.floor(Math.min.apply(null, goodW) * 0.9));
      checks.push({ type: "min_words", value: v, source: "owner-swipes" });
      const caught = tooShort.filter(function (b) { return words(b.output).length < v; }).length;
      detail.push("min " + v + " words; would have caught " + caught + " of " + tooShort.length + " outputs you called too short");
    }
    // A learned check must never fail something the owner approved.
    const safe = checks.filter(function (c) { return sum.good.every(function (g) { return Gate.runCheck(c, g.output, {}); }); });
    return { schema: 1, checks: safe, detail: detail };
  }

  function evaluateChecks(checks, output) {
    const list0 = (checks && checks.checks) || checks || [];
    const results = list0.map(function (c) { return { check: c, pass: !!Gate.runCheck(c, output, {}) }; });
    return { pass: results.every(function (r) { return r.pass; }), results: results };
  }

  function ruleLines(sum) {
    const byReason = {};
    sum.bad.forEach(function (b) { (byReason[b.reason] = byReason[b.reason] || []).push(b); });
    const goodW = sum.good.map(function (g) { return words(g.output).length; });
    const out = [];
    Object.keys(byReason).forEach(function (reason) {
      const items = byReason[reason];
      const notes = items.map(function (b) { return oneLine(b.note); }).filter(Boolean);
      let line = "";
      if (reason === "too long") {
        line = goodW.length ? "Keep the output under " + Math.ceil(Math.max.apply(null, goodW) * 1.1) + " words. The outputs the owner approved ran " + Math.min.apply(null, goodW) + " to " + Math.max.apply(null, goodW) + " words."
          : "Keep the output short. The owner rejected " + items.length + " output(s) as too long.";
      } else if (reason === "too short") {
        line = goodW.length ? "Write at least " + Math.max(1, Math.floor(Math.min.apply(null, goodW) * 0.9)) + " words. Approved outputs ran " + Math.min.apply(null, goodW) + " to " + Math.max.apply(null, goodW) + " words."
          : "Give more detail. The owner rejected " + items.length + " output(s) as too short.";
      } else if (reason === "wrong tone") {
        line = sum.good.length ? "Match the tone of approved outputs. One began: \"" + clip(sum.good[0].output, 90) + "\"" : "Match the owner's voice in core/soul.md. The tone was rejected " + items.length + " time(s).";
      } else if (reason === "missing step") {
        line = notes.length ? "Do not skip: " + notes.slice(0, 3).join("; ") : "Do every step in order. A step was missed " + items.length + " time(s).";
      } else if (reason === "wrong facts") {
        line = "State only facts found in the inputs. Say \"not given\" when something is missing.";
      } else if (reason === "not what I asked") {
        line = "Restate the request in one line first, then answer exactly that.";
      } else {
        line = notes.length ? "Owner note: " + notes.slice(0, 3).join("; ") : "";
      }
      if (line) out.push({ reason: reason, count: items.length, line: "- " + line + " (" + reason + ", " + items.length + "x)" });
    });
    out.sort(function (a, b) { return b.count - a.count; });
    return out;
  }

  // Never edits anything: returns the improved text plus what changed.
  function proposeImprovement(skillText, sum) {
    const base = String(skillText || "").replace(/\r\n/g, "\n");
    const rules = ruleLines(sum);
    if (!rules.length) return { changed: false, text: base, rules: [], changedLines: 0, reason: sum.bad.length ? "Your rejections gave no rule to add yet. Add a note when you reject." : "Nothing was rejected yet, so there is nothing to learn from." };
    const stripped = stripLearned(base).replace(/\s+$/, "");
    let use = rules.slice();
    let text;
    let n;
    do {
      text = stripped + "\n\n" + LEARNED + "\n" + use.map(function (r) { return r.line; }).join("\n") + "\n";
      n = Improve.changedLines(base, text);
      if (n > 12) use = use.slice(0, use.length - 1);
    } while (n > 12 && use.length);
    return { changed: text !== base, text: text, rules: use, dropped: rules.length - use.length, changedLines: n };
  }

  function testCaseLines(sum, date) {
    return sum.good.filter(function (g) { return !g.private; }).map(function (g) {
      return JSON.stringify({ id: "tc_" + hash8(g.input + "\u0001" + g.output), input: g.input, good_output: g.output, source: "owner-swipe", added: date || today() });
    });
  }

  function pendingLessonLines(sum, date) {
    return sum.bad.filter(function (b) { return !b.private; }).map(function (b) {
      return "- [" + b.reason + "] " + (date || today()) + " input: \"" + clip(b.input, 100) + "\" -> output began: \"" + clip(b.output, 100) + "\"" + (b.note ? " Owner note: " + clip(b.note, 160) : "");
    });
  }

  // Append only lines that are not already in the file.
  function appendUnique(existing, lines) {
    const have = {};
    String(existing || "").split(/\r?\n/).forEach(function (l) { have[l.trim()] = true; });
    const fresh = lines.filter(function (l) { return !have[l.trim()]; });
    if (!fresh.length) return { text: existing, added: 0 };
    const base = String(existing || "");
    return { text: base + (base && !/\n$/.test(base) ? "\n" : "") + fresh.join("\n") + "\n", added: fresh.length };
  }

  function proposalPath(slug, stamp) { return "_proposed/skill-" + slug + "-" + stamp + ".md"; }
  function proposalText(slug, text, summaryLines, date) {
    return "# Proposal: improve skill " + slug + "\n\ntarget: skills/" + slug + "/SKILL.md\nfrom: skill-builder\ndate: " + (date || today()) + "\n\nWhat the swipe deck taught:\n" + summaryLines.map(function (l) { return "- " + l; }).join("\n") + "\n\n## Proposed content\n" + text;
  }

  // ---------- browser part ----------

  function bind(state) {
    if (typeof document === "undefined" || !document.getElementById("skillsScreen")) return;
    const $ = function (id) { return document.getElementById(id); };
    function esc(s) { return DeweyMarkdown.escapeHtml(s == null ? "" : String(s)); }
    const S = function () { return DeweyScreens.internals; };

    async function skillNames() {
      const all = await state.store.list();
      return all.filter(function (p) { return /^skills\/[^/]+\/SKILL\.md$/.test(p); }).map(function (p) { return p.split("/")[1]; }).sort();
    }
    function say(msg) { $("skMsg").textContent = msg; }

    async function refresh() {
      if (!state.store) return;
      const names = await skillNames();
      const sel = $("skPick");
      const keep = sel.value;
      sel.innerHTML = names.map(function (n) { return "<option>" + esc(n) + "</option>"; }).join("") || "<option value=\"\">(no skills yet)</option>";
      if (keep && names.indexOf(keep) !== -1) sel.value = keep;
      let settings = {};
      try { settings = JSON.parse((await S().readText(state.store, "_meta/settings.json")) || "{}"); } catch (e) {}
      const provs = DeweyLLM.chatProviders(settings);
      $("skProvider").innerHTML = provs.map(function (p) { return "<option value=\"" + esc(p.id) + "\">" + esc(p.label) + (p.model ? " · " + esc(p.model) : " · no model chosen") + "</option>"; }).join("") || "<option value=\"\">(none saved: add one in Settings)</option>";
      $("skRun").disabled = !provs.length;
      const deck = S().getDeck();
      if (deck && sel.value) {
        const sum = summarize(deck.history || [], sel.value);
        $("skCounts").textContent = sel.value + ": " + sum.open + " waiting on the Swipe Deck, " + sum.good.length + " approved, " + sum.bad.length + " rejected.";
      } else $("skCounts").textContent = "";
    }

    async function confirmCard(title, rows, onSave) {
      const card = $("skCard");
      card.classList.remove("hidden");
      card.innerHTML = "<p>Confirm before save: " + esc(title) + "</p><ul class=\"q-files\">" + rows.map(function (r) { return "<li><code>" + esc(r) + "</code></li>"; }).join("") + "</ul><div class=\"row-start\"><button type=\"button\" id=\"skSave\">Save</button><button type=\"button\" id=\"skCancel\">Cancel</button></div>";
      $("skCancel").onclick = function () { card.classList.add("hidden"); };
      $("skSave").onclick = async function () {
        $("skSave").disabled = true;
        try { await onSave(); } catch (e) { say("Stopped: " + e.message); }
        card.classList.add("hidden");
        await refresh();
      };
    }

    $("skDraft").onclick = async function () {
      const f = {
        name: $("skName").value, purpose: $("skPurpose").value, when: $("skWhen").value, inputs: $("skInputs").value,
        steps: $("skSteps").value, output: $("skOutput").value, check: $("skCheck").value, never: $("skNever").value
      };
      const all = Object.keys(f).map(function (k) { return f[k]; }).join("\n");
      if (Secrets.scan(all).length) { say("Stopped: that looks like a key or password. Remove it."); return; }
      if (!oneLine(f.name)) { say("Give the skill a name first."); return; }
      const d = draftSkill(f);
      const existing = await state.store.list();
      if (existing.indexOf("skills/" + d.slug + "/SKILL.md") !== -1) { say("A skill called " + d.slug + " already exists. Pick another name, or improve it below."); return; }
      await confirmCard("new skill " + d.slug, Object.keys(d.files), async function () {
        const paths = Object.keys(d.files);
        for (let i = 0; i < paths.length; i++) await S().writeText(state, paths[i], d.files[paths[i]]);
        try { await DeweyApp.reindex(); } catch (e) {}
        say("Saved skill " + d.slug + ". Now add something for it to do under step 2.");
        $("skPick").value = d.slug;
      });
    };

    function checksFor(slug) {
      return S().readText(state.store, "skills/" + slug + "/learned-checks.json").then(function (t) { try { return t ? JSON.parse(t) : null; } catch (e) { return null; } });
    }

    async function addCard(slug, input, output, source) {
      if (Secrets.scan(input + "\n" + output).length) { say("Stopped: the text looks like a key or password. It was not added."); return null; }
      const deck = S().getDeck();
      const card = deck.addSkillCard({ skill: slug, input: input, output: output, source: source, private: $("skPrivate").checked, checks: await checksFor(slug) });
      await S().persistDeck(state);
      S().renderDeck();
      await refresh();
      return card;
    }

    $("skAddPasted").onclick = async function () {
      const slug = $("skPick").value;
      const out = $("skPasted").value.trim();
      if (!slug || !out) { say("Pick a skill and paste an output to review."); return; }
      const c = await addCard(slug, $("skInput").value.trim(), out, "pasted");
      if (c) { $("skPasted").value = ""; say("Added to the Swipe Deck. Open the Swipe Deck to review it."); }
    };

    $("skRun").onclick = async function () {
      const slug = $("skPick").value;
      const prov = $("skProvider").value;
      const input = $("skInput").value.trim();
      if (!slug || !prov || !input) { say("Pick a skill and a saved AI provider, and write an example input."); return; }
      $("skRun").disabled = true;
      say("Asking " + prov + "...");
      try {
        const settings = JSON.parse((await S().readText(state.store, "_meta/settings.json")) || "{}");
        const env = DeweySecrets.parseEnv(await S().readText(state.store, "_secrets/.env"));
        const skillText = await S().readText(state.store, "skills/" + slug + "/SKILL.md");
        const reply = await DeweyLLM.call({ modeB: !!state.modeB, token: state.store && state.store.token, settings: settings, env: env, origin: "" }, prov, "chat", {
          messages: [{ role: "system", content: skillText }, { role: "user", content: input }], private: $("skPrivate").checked, maxTokens: 800, temperature: 0.4
        });
        if (!reply.text.trim()) throw new Error("The AI answered with nothing.");
        await addCard(slug, input, reply.text.trim(), "model:" + prov);
        say("Added a new output to the Swipe Deck. Open the Swipe Deck to review it.");
      } catch (e) { say(e.message); }
      $("skRun").disabled = false;
    };

    $("skOpenDeck").onclick = function () { const b = document.querySelector("#screenNav button[data-screen=deck]"); if (b) b.click(); };

    $("skLearn").onclick = async function () {
      const slug = $("skPick").value;
      if (!slug) { say("Pick a skill first."); return; }
      const deck = S().getDeck();
      const sum = summarize(deck.history || [], slug);
      const skillText = await S().readText(state.store, "skills/" + slug + "/SKILL.md");
      const imp = proposeImprovement(skillText, sum);
      const checks = learnedChecks(sum);
      const box = $("skLearned");
      const lines = [];
      lines.push(sum.good.length + " approved, " + sum.bad.length + " rejected, " + sum.open + " still waiting.");
      if (imp.rules.length) imp.rules.forEach(function (r) { lines.push("Rule: " + r.line.replace(/^- /, "")); });
      checks.detail.forEach(function (d) { lines.push("Check: " + d); });
      if (!imp.changed) lines.push(imp.reason || "SKILL.md already has these rules.");
      if (imp.dropped) lines.push(imp.dropped + " smaller rule(s) were left out so the change stays small. Run this again after the first change is approved.");
      box.innerHTML = lines.map(function (l) { return "<p>" + esc(l) + "</p>"; }).join("") +
        "<div class=\"row-start\"><button type=\"button\" id=\"skToTray\"" + (imp.changed ? "" : " disabled") + ">Send improved SKILL.md to the Review tray</button><button type=\"button\" id=\"skKeep\"" + (sum.good.length + sum.bad.length ? "" : " disabled") + ">Save test cases, lessons and checks</button></div>";
      $("skToTray").onclick = async function () {
        const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
        const path = proposalPath(slug, stamp);
        await S().writeText(state, path, proposalText(slug, imp.text, lines));
        say("Sent to the Review tray. Approve it there to change SKILL.md. Nothing was changed yet.");
        try { await DeweyScreens.refresh(state); } catch (e) {}
      };
      $("skKeep").onclick = async function () {
        const base = "skills/" + slug + "/";
        const tc = testCaseLines(sum);
        const les = pendingLessonLines(sum);
        const rows = [];
        if (tc.length) rows.push(base + "test_cases.jsonl (+ up to " + tc.length + " approved examples)");
        if (les.length) rows.push(base + "lessons.pending.md (+ up to " + les.length + " lessons, for you to merge)");
        if (checks.checks.length) rows.push(base + "learned-checks.json (" + checks.checks.length + " check(s))");
        if (!rows.length) { say("Nothing to save yet."); return; }
        await confirmCard("learning for " + slug, rows, async function () {
          if (tc.length) {
            const cur = await S().readText(state.store, base + "test_cases.jsonl");
            const r = appendUnique(cur, tc);
            if (r.added) await S().writeText(state, base + "test_cases.jsonl", r.text);
          }
          if (les.length) {
            const cur = await S().readText(state.store, base + "lessons.pending.md");
            const r = appendUnique(cur || "# Pending lessons\n", les);
            if (r.added) await S().writeText(state, base + "lessons.pending.md", r.text);
          }
          if (checks.checks.length) await S().writeText(state, base + "learned-checks.json", JSON.stringify(checks, null, 2) + "\n");
          say("Saved. New outputs for this skill are checked against the learned checks on the Swipe Deck.");
        });
      };
    };

    $("skPick").onchange = function () { refresh(); };
    window.DeweySkillBuilderUI = { open: refresh };
  }

  function open() {
    if (typeof window !== "undefined" && window.DeweySkillBuilderUI) return window.DeweySkillBuilderUI.open();
    return null;
  }

  return {
    LEARNED: LEARNED,
    skillSlug: skillSlug,
    draftSkill: draftSkill,
    stripLearned: stripLearned,
    summarize: summarize,
    learnedChecks: learnedChecks,
    evaluateChecks: evaluateChecks,
    ruleLines: ruleLines,
    proposeImprovement: proposeImprovement,
    testCaseLines: testCaseLines,
    pendingLessonLines: pendingLessonLines,
    appendUnique: appendUnique,
    proposalPath: proposalPath,
    proposalText: proposalText,
    bind: bind,
    open: open
  };
});
