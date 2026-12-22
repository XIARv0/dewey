const { spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DEWEY = path.join(ROOT, "dewey");
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 8771;
const DEBUG = 9228;
const PROFILE = path.join(ROOT, "_build", "chrome-profile-questionnaire");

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

async function overflow(s) {
  return evaluate(s, `(() => {
    const vw = window.innerWidth; const issues = [];
    if (document.documentElement.scrollWidth > vw + 1 || document.body.scrollWidth > vw + 1) issues.push("page");
    document.querySelectorAll("#questionnaireScreen *").forEach(function (el) {
      const r = el.getBoundingClientRect();
      if (r.width && r.right > vw + 1) issues.push((el.id || el.tagName) + " right " + Math.round(r.right));
    });
    return issues.slice(0, 5);
  })()`);
}

async function run(width, height) {
  const checks = {};
  const s = await openAt(width, height);

  // Starter material is seeded.
  const have = await evaluate(s, "DeweyApp.state.store.list()");
  checks.seeded = ["agents/huey/agent.md", "agents/dewey/agent.md", "agents/louie/agent.md", "teams/cabinet-crew/team.md", "skills/icm-architect/SKILL.md",
    "_tools/links.py", "_templates/record-template/CONTEXT.md", "workflows/weekly-review/01_gather/CONTEXT.md"].every(function (p) { return have.indexOf(p) !== -1; });

  await click(s, "#screenNav button[data-screen=agents]");
  await sleep(500);
  const agentsText = await evaluate(s, "document.getElementById('agentsScreen').innerText");
  checks.agentsListed = /Huey/.test(agentsText) && /Dewey/.test(agentsText) && /Louie/.test(agentsText);

  // Questionnaire opens on the first section.
  await click(s, "#screenNav button[data-screen=questionnaire]");
  await sleep(500);
  checks.opens = /About me/.test(await evaluate(s, "document.getElementById('qSection').innerText")) && /0 of \d+ questions answered/.test(await evaluate(s, "document.getElementById('qProgress').innerText"));

  // Typing saves; a reload resumes.
  await setField(s, "#qf-0", "Sam");
  await setField(s, "#qf-1", "Lisbon, WET");
  await sleep(900);
  const prog1 = await readFile(s, "_meta/questionnaire/progress.json");
  checks.autosaved = !!prog1 && /Sam/.test(prog1) && /Lisbon/.test(prog1);

  const fake = "sk-" + "ant-api03-" + "A".repeat(40);
  await setField(s, "#qf-2", fake);
  await sleep(900);
  const prog2 = await readFile(s, "_meta/questionnaire/progress.json");
  checks.secretBlocked = !/api03/.test(prog2) && !(await evaluate(s, "document.getElementById('qf-2-warn').classList.contains('hidden')"));
  await setField(s, "#qf-2", "English");
  await sleep(700);

  await evaluate(s, "(() => { const j = document.getElementById('qJump'); j.value = 'p.fitness'; j.dispatchEvent(new Event('change')); return true; })()");
  await sleep(300);
  await setField(s, "#qf-1", "running\nswimming");
  await sleep(900);

  await reload(s);
  await click(s, "#screenNav button[data-screen=questionnaire]");
  await sleep(600);
  const resumedText = await evaluate(s, "document.getElementById('qProgress').innerText + ' | ' + document.getElementById('qSection').innerText");
  checks.resumed = /4 of \d+ questions answered/.test(resumedText) && /Body and fitness/.test(resumedText);
  const remembered = await evaluate(s, "document.querySelector('#qf-1').value");
  checks.fieldRestored = /running/.test(remembered);

  // A business.
  await setField(s, "#qBizName", "Acme Studio");
  await click(s, "#qBizAdd");
  await sleep(400);
  checks.businessAdded = /Acme Studio/.test(await evaluate(s, "document.getElementById('qBizList').innerText")) && /The business/.test(await evaluate(s, "document.getElementById('qSection').innerText"));
  await setField(s, "#qf-0", "Acme Studio");
  await setField(s, "#qf-1", "We design packaging for bakeries.");
  await sleep(900);
  checks.noOverflow = (await overflow(s)).length === 0;

  // Continue where I left off lands on an unfinished section.
  await click(s, "#qResume");
  await sleep(300);
  checks.resumeButton = /\(\d+\/\d+\)/.test(await evaluate(s, "document.getElementById('qJump').selectedOptions[0].textContent"));

  // Build the folders.
  await click(s, "#qBuild");
  await sleep(700);
  const cardText = await evaluate(s, "document.getElementById('qCard').innerText");
  checks.confirmCard = /Confirm before save/.test(cardText) && /core\/personal\/profile\/about-me\.md/.test(cardText) && /acme-studio/.test(cardText);
  await click(s, "#qCardSave");
  await sleep(1500);
  const about = await readFile(s, "core/personal/profile/about-me.md");
  const fitness = await readFile(s, "core/personal/health/body-and-fitness.md");
  const biz = await readFile(s, "core/business/acme-studio/business.md");
  const bind = await readFile(s, "core/business/acme-studio/bindings.json");
  const idx = await readFile(s, "core/personal/CONTEXT.md");
  checks.filesWritten = !!about && /## What should I call you\?\s+Sam/.test(about) && /private: false/.test(about) && !!fitness && /private: true/.test(fitness) && /- running\n- swimming/.test(fitness) &&
    !!biz && /business: acme-studio/.test(biz) && !!bind && /cabinet-crew/.test(bind) && !!idx && /about-me\.md/.test(idx);
  const soul = await readFile(s, "core/soul.md");
  checks.soulOriginalKept = /Write plainly/.test(soul);

  // Search finds the new answer; protected ledger raises no false alarm after a reload.
  await setField(s, "#qBizName", "x");
  await reload(s);
  const eye = await evaluate(s, "(DeweyApp.state.needsEye || []).length");
  checks.noFalseNeedsEye = eye === 0;
  const found = await evaluate(s, "(async () => { await DeweyApp.reindex(); const r = await DeweyApp.state.index.search('bakeries', 5); return JSON.stringify(r); })()").catch(function () { return ""; });
  checks.searchable = /business\.md/.test(found || "");

  // Editing a generated file, then changing the answer, makes a proposal and keeps the edit.
  await evaluate(s, "(async () => { const p = 'core/personal/profile/about-me.md'; const t = new TextDecoder().decode(await DeweyApp.state.store.read(p)); await DeweyApp.state.store.write(p, new TextEncoder().encode(t + '\\nMy own line.\\n')); return true; })()");
  await click(s, "#screenNav button[data-screen=questionnaire]");
  await sleep(500);
  await evaluate(s, "(() => { const j = document.getElementById('qJump'); j.value = 'p.about'; j.dispatchEvent(new Event('change')); return true; })()");
  await sleep(300);
  await setField(s, "#qf-0", "Samantha");
  await sleep(800);
  await click(s, "#qBuild");
  await sleep(700);
  const card2 = await evaluate(s, "document.getElementById('qCard').innerText");
  checks.proposalCard = /1 proposed|proposal/.test(card2);
  await click(s, "#qCardSave");
  await sleep(1200);
  const kept = await readFile(s, "core/personal/profile/about-me.md");
  const proposals = await evaluate(s, "DeweyApp.state.store.list().then(l => l.filter(p => p.indexOf('_proposed/questionnaire-') === 0))");
  checks._debug = { keptTail: (kept || '').slice(-160), proposals: proposals, card2: card2.slice(0, 300) };
  checks.editKept = /My own line/.test(kept) && /Sam\b/.test(kept) && proposals.length === 1;
  await click(s, "#screenNav button[data-screen=review]");
  await sleep(500);
  checks.inReviewTray = /questionnaire-core--personal--profile--about-me\.md/.test(await evaluate(s, "document.getElementById('reviewList').innerText"));
  await evaluate(s, "document.querySelector('#reviewList [data-approve=\"_proposed/questionnaire-core--personal--profile--about-me.md\"]').click(); true");
  await sleep(900);
  const approved = await readFile(s, "core/personal/profile/about-me.md");
  checks.proposalApplies = /Samantha/.test(approved);
  checks._debug2 = { approvedHead: (approved || '').slice(0, 400), review: (await evaluate(s, "document.getElementById('reviewList').innerText")).slice(0, 300) };

  s.close();
  const bad = Object.keys(checks).filter(function (k) { return k[0] !== '_' && !checks[k]; });
  return { checks: checks, failed: bad, pass: bad.length === 0 };
}

async function main() {
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(PROFILE, { recursive: true });
  const server = await startServer();
  const chrome = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-first-run", "--user-data-dir=" + PROFILE, "--remote-debugging-port=" + DEBUG, "about:blank"], { stdio: "ignore" });
  const report = {};
  try {
    await waitJson("http://127.0.0.1:" + DEBUG + "/json/version", 40);
    report.phone = await run(390, 844);
    // A second pass on desktop width with a clean profile would need a new browser; reuse the phone data and only check layout.
    const s = await openAt(1280, 800);
    await click(s, "#screenNav button[data-screen=questionnaire]");
    await sleep(600);
    report.desktop = { overflow: await overflow(s), showsAnswers: /answered/.test(await evaluate(s, "document.getElementById('qProgress').innerText")) };
    report.desktop.pass = report.desktop.overflow.length === 0 && report.desktop.showsAnswers;
    s.close();
  } finally {
    chrome.kill();
    server.close();
  }
  fs.writeFileSync(path.join(ROOT, "tests", "questionnaire-flow-last.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.phone.pass && report.desktop.pass ? 0 : 1);
}

main().catch(function (e) { console.error(e); process.exit(1); });
