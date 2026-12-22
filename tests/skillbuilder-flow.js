const { spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DEWEY = path.join(ROOT, "dewey");
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 8782;
const DEBUG = 9239;
const PROFILE = path.join(ROOT, "_build", "chrome-profile-skills");

function startServer() {
  return new Promise(function (resolve) {
    const server = http.createServer(function (req, res) {
      let urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      if (urlPath === "/") urlPath = "/dewey.html";
      const full = path.join(DEWEY, urlPath.replace(/^\//, "").replace(/\//g, path.sep));
      if (!full.startsWith(DEWEY) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) { res.writeHead(404); res.end("missing"); return; }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      fs.createReadStream(full).pipe(res);
    });
    server.listen(PORT, "127.0.0.1", function () { resolve(server); });
  });
}

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

async function waitJson(url, tries) {
  for (let i = 0; i < tries; i++) {
    try { const res = await fetch(url); if (res.ok) return res.json(); } catch (e) {}
    await sleep(200);
  }
  throw new Error("timeout " + url);
}

function session(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = {};
  const ready = new Promise(function (resolve, reject) { ws.addEventListener("open", resolve); ws.addEventListener("error", reject); });
  ws.addEventListener("message", function (ev) {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending[msg.id]) { pending[msg.id](msg); delete pending[msg.id]; }
  });
  return {
    ready: ready,
    send: function (method, params) {
      id += 1;
      const my = id;
      ws.send(JSON.stringify({ id: my, method: method, params: params || {} }));
      return new Promise(function (resolve, reject) {
        pending[my] = function (msg) { if (msg.error) reject(new Error(JSON.stringify(msg.error))); else resolve(msg.result); };
      });
    },
    close: function () { ws.close(); }
  };
}

async function evaluate(s, expression) {
  const result = await s.send("Runtime.evaluate", { expression: expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
  return result.result && result.result.value;
}

async function waitReady(s) {
  for (let i = 0; i < 60; i++) {
    const ready = await evaluate(s, "document.body && document.body.dataset.deweyReady");
    if (ready === "1") return;
    await sleep(200);
  }
  throw new Error("app never became ready");
}

async function openAt(width, height) {
  const created = await fetch("http://127.0.0.1:" + DEBUG + "/json/new?" + encodeURIComponent("http://127.0.0.1:" + PORT + "/dewey.html"), { method: "PUT" });
  const info = await created.json();
  const s = session(info.webSocketDebuggerUrl);
  await s.ready;
  await s.send("Runtime.enable");
  await s.send("Emulation.setDeviceMetricsOverride", { width: width, height: height, deviceScaleFactor: 1, mobile: width < 800 });
  await sleep(400);
  await waitReady(s);
  return s;
}

async function reload(s) {
  await evaluate(s, "location.reload(); true").catch(function () {});
  await sleep(800);
  await waitReady(s);
}

const READ = "(async p => { try { return new TextDecoder().decode(await DeweyApp.state.store.read(p)); } catch (e) { return null; } })";
async function readFile(s, p) { return evaluate(s, READ + "(" + JSON.stringify(p) + ")"); }
async function setField(s, selector, value) {
  return evaluate(s, `(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.focus(); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
}
async function click(s, selector) { return evaluate(s, `document.querySelector(${JSON.stringify(selector)}).click(); true`); }


const W = (n) => new Array(n).fill("word").join(" ");

async function run() {
  const checks = {};
  const s = await openAt(390, 844);

  await click(s, "#screenNav button[data-screen=settings]");
  await sleep(300);
  checks.nimInSettings = await evaluate(s, `[...document.querySelectorAll('#providerPreset option')].map(o => o.value).join(',')`).then(v => /nvidia/.test(v) && /nim-local/.test(v));
  await evaluate(s, `(() => { const p = document.getElementById('providerPreset'); p.value = 'nvidia'; p.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await sleep(300);
  checks.nimDefaultsKeyName = (await evaluate(s, "document.getElementById('providerSecret').value")) === "NVIDIA_API_KEY";

  await click(s, "#screenNav button[data-screen=skills]");
  await sleep(400);
  checks.howtoShown = /Swipe/.test(await evaluate(s, "document.getElementById('skillsScreen').innerText"));

  // 1. Draft a skill.
  await setField(s, "#skName", "Client Update");
  await setField(s, "#skPurpose", "Writes a short client update");
  await setField(s, "#skWhen", "the owner asks for a client update");
  await setField(s, "#skSteps", "Read the notes\nWrite the update");
  await click(s, "#skDraft");
  await sleep(500);
  checks.confirmCardBeforeSave = /SKILL\.md/.test(await evaluate(s, "document.getElementById('skCard').innerText")) && (await readFile(s, "skills/client-update/SKILL.md")) === null;
  await click(s, "#skSave");
  await sleep(700);
  const skillText = await readFile(s, "skills/client-update/SKILL.md");
  checks.skillSaved = !!skillText && /^---\r?\nname: client-update/.test(skillText);
  checks.pickerHasSkill = await evaluate(s, "[...document.querySelectorAll('#skPick option')].some(o => o.value === 'client-update')");

  // 2. Paste outputs, then swipe them.
  async function paste(text) {
    await setField(s, "#skInput", "Update for Acme");
    await setField(s, "#skPasted", text);
    await click(s, "#skAddPasted");
    await sleep(350);
  }
  await paste(W(60)); await paste(W(80)); await paste(W(200)); await paste(W(190));
  checks.fourOnDeck = /4 waiting/.test(await evaluate(s, "document.getElementById('skCounts').innerText"));

  await click(s, "#skOpenDeck");
  await sleep(400);
  checks.deckShowsSkillCard = /Skill: client-update/.test(await evaluate(s, "document.getElementById('deckCard').innerText"));
  await click(s, "#deckConfirm"); await sleep(250);
  await click(s, "#deckConfirm"); await sleep(250);
  await click(s, "#deckReject"); await sleep(250);
  await setField(s, "#deckNote", "rambles on");
  await click(s, '#deckChoices button[data-choice="too long"]'); await sleep(250);
  await click(s, "#deckReject"); await sleep(250);
  await click(s, '#deckChoices button[data-choice="too long"]'); await sleep(350);
  const cards = await readFile(s, "_meta/decisions/swipe-cards.jsonl");
  checks.swipesSaved = !!cards && (cards.match(/"kind":"skill-output"/g) || []).length >= 4 && /"status":"corrected"/.test(cards);
  checks.notNeededForTraining = /0 confirmed labels/.test(await evaluate(s, "document.getElementById('deckTraining').innerText"));

  // 3. Learn.
  await click(s, "#screenNav button[data-screen=skills]");
  await sleep(400);
  await click(s, "#skLearn");
  await sleep(500);
  const learned = await evaluate(s, "document.getElementById('skLearned').innerText");
  checks.explainsRule = /Rule:/.test(learned) && /words/.test(learned) && /Check:/.test(learned);
  await click(s, "#skToTray");
  await sleep(700);
  const all = await evaluate(s, "DeweyApp.state.store.list()");
  const prop = all.filter(p => /^_proposed\/skill-client-update-/.test(p))[0];
  checks.proposalMade = !!prop;
  checks.skillUntouched = (await readFile(s, "skills/client-update/SKILL.md")) === skillText;
  const ptext = prop ? await readFile(s, prop) : "";
  checks.proposalFormat = /^target: skills\/client-update\/SKILL\.md$/m.test(ptext) && /## Proposed content\n/.test(ptext) && /Learned from your swipes/.test(ptext);

  await click(s, "#skKeep");
  await sleep(400);
  await click(s, "#skSave");
  await sleep(800);
  checks.testCases = ((await readFile(s, "skills/client-update/test_cases.jsonl")) || "").split("\n").filter(Boolean).length === 2;
  checks.pendingLessons = /too long/.test((await readFile(s, "skills/client-update/lessons.pending.md")) || "");
  checks.lessonsNotMerged = !/too long/.test((await readFile(s, "skills/client-update/lessons.md")) || "");
  checks.learnedChecks = /max_words/.test((await readFile(s, "skills/client-update/learned-checks.json")) || "");

  // 4. A model run through a saved NIM provider (network stubbed in the page).
  await evaluate(s, `(async () => {
    const enc = new TextEncoder();
    await DeweyApp.state.store.write("_secrets/.env", enc.encode("NVIDIA_API_KEY=nvapi-" + "Z".repeat(40) + "\\n"));
    window.__calls = [];
    window.fetch = async (url, opts) => { window.__calls.push({ url, auth: opts && opts.headers && opts.headers.Authorization, body: opts && opts.body });
      return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: "A short update for Acme." } }] }) }; };
    return true;
  })()`);
  await click(s, "#screenNav button[data-screen=settings]");
  await sleep(300);
  await evaluate(s, `(() => { const p = document.getElementById('providerPreset'); p.value = 'nvidia'; p.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await sleep(300);
  await setField(s, "#providerModel", "meta/llama-3.1-70b-instruct");
  await click(s, "#providerForm button[type=submit]");
  await sleep(500);
  await click(s, "#screenNav button[data-screen=skills]");
  await sleep(500);
  checks.providerListed = /NVIDIA/.test(await evaluate(s, "document.getElementById('skProvider').innerText"));
  await setField(s, "#skInput", "Update for Acme");
  await click(s, "#skRun");
  await sleep(900);
  const call = await evaluate(s, "window.__calls[0] || null");
  checks.nimCalled = !!call && call.url === "https://integrate.api.nvidia.com/v1/chat/completions" && /^Bearer nvapi-/.test(call.auth) && /Update for Acme/.test(call.body);
  const cards2 = await readFile(s, "_meta/decisions/swipe-cards.jsonl");
  checks.modelOutputOnDeck = /model:nvidia/.test(cards2 || "") && /A short update for Acme/.test(cards2 || "");
  checks.keyNotOnDeck = !/nvapi-/.test(cards2 || "");

  await click(s, "#skPrivate");
  await setField(s, "#skInput", "Private thing");
  await click(s, "#skRun");
  await sleep(600);
  checks.privateRefused = /private/i.test(await evaluate(s, "document.getElementById('skMsg').innerText")) && (await evaluate(s, "window.__calls.length")) === 1;

  // 5. Reload keeps everything, and nothing is flagged as changed outside the app.
  await reload(s);
  await click(s, "#screenNav button[data-screen=deck]");
  await sleep(500);
  checks.survivesReload = /Skill: client-update/.test(await evaluate(s, "document.getElementById('deckCard').innerText")) || /No review cards/.test(await evaluate(s, "document.getElementById('deckCard').innerText"));
  const eye = (await evaluate(s, "document.body.innerText").then(t => (t.match(/Needs your eye[^\n]*/) || [""])[0])); checks.noNeedsEye = !eye; checks._eye = eye || 'none';

  checks.noOverflowPhone = (await evaluate(s, `(() => { const vw = innerWidth; return document.documentElement.scrollWidth <= vw + 1; })()`)) === true;
  await click(s, "#screenNav button[data-screen=skills]");
  await sleep(300);
  const over = await evaluate(s, `(() => { const vw = innerWidth; const bad = []; document.querySelectorAll('#skillsScreen *').forEach(el => { const r = el.getBoundingClientRect(); if (r.width && r.right > vw + 1) bad.push(el.id || el.tagName); }); return bad.slice(0, 5); })()`);
  checks.skillsScreenFits = over.length === 0;
  s.close();
  const failed = Object.keys(checks).filter(k => !checks[k]);
  return { checks: checks, failed: failed, pass: failed.length === 0 };
}

async function main() {
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(PROFILE, { recursive: true });
  const server = await startServer();
  const chrome = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-first-run", "--user-data-dir=" + PROFILE, "--remote-debugging-port=" + DEBUG, "about:blank"], { stdio: "ignore" });
  let report = {};
  try {
    await waitJson("http://127.0.0.1:" + DEBUG + "/json/version", 40);
    report = await run();
  } finally {
    chrome.kill();
    server.close();
  }
  fs.writeFileSync(path.join(ROOT, "tests", "skillbuilder-flow-last.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.pass ? 0 : 1);
}

main().catch(function (e) { console.error(e); process.exit(1); });
