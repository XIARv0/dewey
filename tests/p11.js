const fs = require("fs");
const path = require("path");
const Providers = require("../src/providers");
const LLM = require("../src/llmclient");
const SB = require("../src/skillbuilder");
const Swipe = require("../src/swipe");
const Secrets = require("../src/secrets");
const Front = require("../src/frontmatter");
const Improve = require("../src/improve");

const ROOT = path.resolve(__dirname, "..");
const results = [];
function record(id, ok, detail) {
  results.push({ id: id, ok: !!ok, detail: detail || "" });
  console.log((ok ? "PASS" : "FAIL") + " " + id + (detail ? " — " + detail : ""));
}
function rd(rel) { return fs.readFileSync(path.join(ROOT, rel), "utf8"); }

function mockFetch(log, status, body) {
  return async function (url, opts) {
    log.push({ url: url, opts: opts });
    return { ok: status < 400, status: status, text: async function () { return typeof body === "string" ? body : JSON.stringify(body); } };
  };
}

async function main() {
  // ---- NVIDIA NIM ----
  const nv = Providers.PRESETS.nvidia;
  record("N-01", nv && nv.style === "openai" && nv.base === "https://integrate.api.nvidia.com/v1" && nv.kind === "cloud", "nvidia preset is an OpenAI-style cloud API");
  const nl = Providers.PRESETS["nim-local"];
  record("N-02", nl && nl.kind === "local" && /^http:\/\/127\.0\.0\.1/.test(nl.base), "local NIM container preset is loopback only");
  record("N-03", /integrate\.api\.nvidia\.com/.test(rd("runtime/os.py")) && /value="nvidia"/.test(rd("src/dewey.shell.html")) && /value="nim-local"/.test(rd("src/dewey.shell.html")), "host is allow-listed and both presets are in Settings");
  record("N-04", Secrets.scan("key nvapi-" + "A".repeat(40)).length > 0, "an nvapi- key is caught by the secret scanner");

  const call = Providers.describeCall(nv, "chat", { model: "m/x", messages: [{ role: "user", content: "hi" }] }, "{{secret:NVIDIA_API_KEY}}");
  record("N-05", call.url === "https://integrate.api.nvidia.com/v1/chat/completions" && call.headers.Authorization === "Bearer {{secret:NVIDIA_API_KEY}}" && JSON.parse(call.body).model === "m/x", "chat request has the right URL, header and body");

  const settings = { providers: [{ id: "nvidia", secret: "NVIDIA_API_KEY", model: "meta/llama-3.1-70b-instruct" }] };
  const env = { values: { NVIDIA_API_KEY: "nvapi-" + "B".repeat(40) } };
  let log = [];
  const viaProxy = await LLM.call({ modeB: true, token: "tok", settings: settings, env: env, fetch: mockFetch(log, 200, { choices: [{ message: { content: "hello" } }], usage: { prompt_tokens: 3, completion_tokens: 1 } }) }, "nvidia", "chat", { messages: [{ role: "user", content: "hi" }] });
  const sent = JSON.parse(log[0].opts.body);
  record("N-06", viaProxy.text === "hello" && log[0].url === "/api/proxy" && log[0].opts.headers["X-Dewey-Token"] === "tok" && sent.headers.Authorization === "Bearer {{secret:NVIDIA_API_KEY}}" && log[0].opts.body.indexOf("nvapi-") === -1, "Mode B sends a {{secret}} placeholder, never the key");

  log = [];
  const direct = await LLM.call({ modeB: false, settings: settings, env: env, fetch: mockFetch(log, 200, { choices: [{ message: { content: "ok" } }] }) }, "nvidia", "chat", { messages: [{ role: "user", content: "hi" }] });
  record("N-07", direct.text === "ok" && log[0].url === "https://integrate.api.nvidia.com/v1/chat/completions" && log[0].opts.headers.Authorization.indexOf("Bearer nvapi-") === 0, "plain-file mode calls NIM directly");

  log = [];
  const models = await LLM.call({ modeB: true, token: "t", settings: settings, env: env, fetch: mockFetch(log, 200, { data: [{ id: "b/m2" }, { id: "a/m1" }] }) }, "nvidia", "models", {});
  record("N-08", models.models.join(",") === "a/m1,b/m2" && JSON.parse(log[0].opts.body).method === "GET", "Test connection lists models, sorted");

  async function fails(ctx, id, kind, payload, re) {
    try { await LLM.call(ctx, id, kind, payload); return false; } catch (e) { return re.test(e.message); }
  }
  const msg = [{ role: "user", content: "hi" }];
  record("N-09", await fails({ modeB: true, settings: settings, env: env, fetch: mockFetch([], 200, {}) }, "nvidia", "chat", { messages: msg, private: true }, /private/i), "private work is refused for a cloud provider");
  record("N-10", await fails({ modeB: true, settings: settings, env: { values: {} }, fetch: mockFetch([], 200, {}) }, "nvidia", "chat", { messages: msg }, /not configured/), "a missing key gives a plain message");
  record("N-11", await fails({ modeB: true, settings: settings, env: env, fetch: mockFetch([], 200, {}) }, "nvidia", "chat", { messages: [{ role: "user", content: "my key nvapi-" + "C".repeat(40) }] }, /key or password/), "a message containing a key is stopped");
  record("N-12", await fails({ modeB: true, settings: settings, env: env, fetch: mockFetch([], 401, "bad nvapi-" + "D".repeat(40)) }, "nvidia", "chat", { messages: msg }, /refused \(401\)/), "a 401 gives a plain message without echoing the key");
  record("N-13", await fails({ modeB: true, settings: { providers: [{ id: "nvidia", secret: "NVIDIA_API_KEY" }] }, env: env, fetch: mockFetch([], 200, {}) }, "nvidia", "chat", { messages: msg }, /Pick a model/), "chat needs a model to be chosen");

  const lp = LLM.chatProviders({ providers: [{ id: "nvidia" }, { id: "webllm" }, { id: "nim-local", model: "m" }] });
  record("N-14", lp.length === 2 && lp[0].secret === "NVIDIA_API_KEY", "only OpenAI-style providers are offered, with the default key name");

  // ---- Skill builder ----
  const d = SB.draftSkill({ name: "Weekly Client Update", purpose: "Writes a short update", when: "the owner asks for one", inputs: "notes\ncalendar", steps: "Read notes\nWrite update", output: "Under 120 words", check: "Owner reads it", never: "Never invent numbers" });
  const sk = d.files["skills/" + d.slug + "/SKILL.md"];
  const fm = Front.split(sk);
  const fmOk = fm && !fm.invalid && Front.parseYaml(fm.raw).name === d.slug;
  record("S-01", d.slug === "weekly-client-update" && fmOk && Object.keys(d.files).length === 4 && /\n1\. Read notes/.test(sk), "drafted skill has valid front matter, steps and the four files");

  function hist(items) {
    const deck = new Swipe.Deck();
    items.forEach(function (it) {
      const c = deck.addSkillCard({ skill: "s", input: it.in || "q", output: it.out, private: it.priv });
      if (it.ok) deck.confirm(c.card_id);
      else { deck.reject(c.card_id); if (it.note) deck.cards[c.card_id].note = it.note; deck.choose(c.card_id, it.why); }
    });
    return deck;
  }
  const w = function (n) { return new Array(n).fill("word").join(" "); };
  const deck = hist([{ ok: true, out: w(60) }, { ok: true, out: w(80) }, { ok: false, out: w(200), why: "too long" }, { ok: false, out: w(190), why: "too long", note: "ramble" }, { ok: false, out: "x", why: "missing step", note: "skipped the date" }]);
  record("S-02", Swipe.trainingLabels(deck.history).length === 0, "skill swipes never feed decision-model training");
  const sum = SB.summarize(deck.history, "s");
  record("S-03", sum.good.length === 2 && sum.bad.length === 3 && sum.open === 0, "summary uses each card's latest state");

  const base = "---\nname: s\ndescription: d\n---\n# S\n\n## Steps\n1. Do it\n";
  const imp = SB.proposeImprovement(base, sum);
  record("S-04", imp.changed && imp.changedLines <= 12 && /under 88 words/.test(imp.text) && /skipped the date/.test(imp.text), "improvement is small and built from the owner's own swipes (" + imp.changedLines + " lines)");
  const again = SB.proposeImprovement(imp.text, sum);
  record("S-05", !again.changed && (again.text.match(/## Learned from your swipes/g) || []).length === 1, "running it twice does not stack the same rules");
  record("S-06", SB.proposeImprovement(base, SB.summarize(hist([{ ok: true, out: "fine" }]).history, "s")).changed === false, "nothing rejected means no change");

  const lc = SB.learnedChecks(sum);
  const goodPass = [w(60), w(80)].every(function (o) { return SB.evaluateChecks(lc, o).pass; });
  record("S-07", lc.checks.length === 1 && lc.checks[0].type === "max_words" && goodPass && !SB.evaluateChecks(lc, w(200)).pass, "learned check passes approved outputs and fails the rejected one");

  const priv = SB.summarize(hist([{ ok: true, out: "secret plan", priv: true }, { ok: false, out: "bad private", why: "other", priv: true }, { ok: true, out: "public one" }]).history, "s");
  record("S-08", SB.testCaseLines(priv).length === 1 && SB.pendingLessonLines(priv).length === 0, "private cards are left out of saved test cases and lessons");

  const tc = SB.testCaseLines(sum);
  const r1 = SB.appendUnique("", tc);
  const r2 = SB.appendUnique(r1.text, tc);
  record("S-09", r1.added === 2 && r2.added === 0, "saving test cases twice adds nothing new");

  const prop = SB.proposalText("s", imp.text, ["x"]);
  record("S-10", /^target: skills\/s\/SKILL\.md$/m.test(prop) && prop.indexOf("\n## Proposed content\n" + imp.text) > 0 && SB.proposalPath("s", "20260101000000").indexOf("_proposed/") === 0, "proposal uses the Review tray format and path");

  record("S-11", Improve.changedLines(base, imp.text) === imp.changedLines && SB.stripLearned(imp.text).trim() === base.trim(), "learned block can be removed cleanly");

  // ---- wiring & docs ----
  const html = rd("dewey/dewey.html");
  record("S-12", /id="skillsScreen"/.test(html) && /DeweySkillBuilder/.test(html) && /DeweyLLM/.test(html) && /id="providerModel"/.test(html), "built app contains Skill Builder, LLM client and provider model field");
  record("S-13", /data-screen="skills"/.test(rd("src/dewey.shell.html")) && /id="qHowTo"/.test(rd("src/dewey.shell.html")), "nav button and Questionnaire how-to panel exist");
  const how = rd("dewey/_meta/questionnaire-howto.md");
  record("S-14", /Continue where I left off/.test(how) && /Create my folders and files/.test(how) && /Review tray/.test(how) && /Skill Builder/.test(how), "how-to guide covers start, resume, create and review");
  record("S-15", !/auto_training\W+true/.test(rd("dewey/_meta/decisions/policy.json")) && !/SKILL_AUTO|auto-merge/i.test(rd("src/skillbuilder.js")), "the builder never turns on auto-training or auto-merge");

  const failed = results.filter(function (r) { return !r.ok; });
  fs.writeFileSync(path.join(__dirname, "p11-last.json"), JSON.stringify({ date: new Date().toString(), results: results }, null, 2));
  if (failed.length) { console.error("Failed", failed.map(function (f) { return f.id + " " + f.detail; }).join("; ")); process.exit(1); }
}
main().catch(function (e) { console.error(e); process.exit(1); });
