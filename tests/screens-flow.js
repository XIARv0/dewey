const { spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DEWEY = path.join(ROOT, "dewey");
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 8769;
const DEBUG = 9226;
const PROFILE = path.join(ROOT, "_build", "chrome-profile-screens");

function startServer() {
  return new Promise(function (resolve) {
    const server = http.createServer(function (req, res) {
      let urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      if (urlPath === "/") urlPath = "/dewey.html";
      const full = path.join(DEWEY, urlPath.replace(/^\//, "").replace(/\//g, path.sep));
      if (!full.startsWith(DEWEY) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404); res.end("missing"); return;
      }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      fs.createReadStream(full).pipe(res);
    });
    server.listen(PORT, "127.0.0.1", function () { resolve(server); });
  });
}

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

async function waitJson(url, tries) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return res.json();
    } catch (e) {}
    await sleep(200);
  }
  throw new Error("timeout " + url);
}

function session(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = {};
  const ready = new Promise(function (resolve, reject) {
    ws.addEventListener("open", resolve);
    ws.addEventListener("error", reject);
  });
  ws.addEventListener("message", function (ev) {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending[msg.id]) {
      pending[msg.id](msg);
      delete pending[msg.id];
    }
  });
  return {
    ready: ready,
    send: function (method, params) {
      id += 1;
      const my = id;
      ws.send(JSON.stringify({ id: my, method: method, params: params || {} }));
      return new Promise(function (resolve, reject) {
        pending[my] = function (msg) {
          if (msg.error) reject(new Error(JSON.stringify(msg.error)));
          else resolve(msg.result);
        };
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

async function openAt(width, height) {
  const created = await fetch("http://127.0.0.1:" + DEBUG + "/json/new?" + encodeURIComponent("http://127.0.0.1:" + PORT + "/dewey.html"), { method: "PUT" });
  const info = await created.json();
  const s = session(info.webSocketDebuggerUrl);
  await s.ready;
  await s.send("Runtime.enable");
  await s.send("Emulation.setDeviceMetricsOverride", { width: width, height: height, deviceScaleFactor: 1, mobile: width < 800 });
  await sleep(400);
  for (let i = 0; i < 50; i++) {
    const ready = await evaluate(s, "document.body && document.body.dataset.deweyReady");
    if (ready === "1") break;
    await sleep(200);
  }
  return s;
}

async function overflow(s) {
  return evaluate(s, `(() => {
    const vw = window.innerWidth;
    const issues = [];
    if (document.documentElement.scrollWidth > vw + 1 || document.body.scrollWidth > vw + 1) issues.push("page");
    document.querySelectorAll("#screenNav button, #saveBtn, #newBtn, #moreBtn").forEach(function (el) {
      const r = el.getBoundingClientRect();
      if (r.width && (r.right > vw + 1 || r.left < -1)) issues.push(el.textContent.trim());
    });
    document.querySelectorAll("*").forEach(function (el) {
      const cs = getComputedStyle(el);
      if ((cs.overflowX === "auto" || cs.overflowX === "scroll") && el.scrollWidth > el.clientWidth + 1) issues.push("scroll " + (el.id || el.className));
    });
    return { vw: vw, issues: issues, colors: getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() };
  })()`);
}

async function run(width, height, label) {
  const s = await openAt(width, height);
  const screens = ["notes", "created", "storage", "voice", "agents", "outside", "secrets", "deck", "onboarding", "review", "chat", "settings"];
  const seen = [];
  for (let i = 0; i < screens.length; i++) {
    await evaluate(s, "document.querySelector('#screenNav button[data-screen=" + screens[i] + "]').click(); true");
    await sleep(120);
    const vis = await evaluate(s, `(() => {
      const id = ${JSON.stringify(screens[i])} === "notes" ? "notesScreen" : ${JSON.stringify(screens[i])} + "Screen";
      const el = document.getElementById(id);
      return { id: id, hidden: !!(el && (el.hidden || el.classList.contains("hidden"))), text: (el && el.innerText || "").slice(0, 80) };
    })()`);
    const ov = await overflow(s);
    seen.push({ screen: screens[i], vis: vis, overflow: ov });
  }

  await evaluate(s, "document.querySelector('#screenNav button[data-screen=secrets]').click(); true");
  await evaluate(s, "document.getElementById('secretName').value='DEWEY_TEST_KEY'; document.getElementById('secretValue').value='plain-value'; document.getElementById('secretForm').requestSubmit(); true");
  await sleep(300);
  const secretShown = await evaluate(s, "document.getElementById('secretList').innerText");

  await evaluate(s, "document.querySelector('#screenNav button[data-screen=agents]').click(); true");
  await evaluate(s, "document.getElementById('agentId').value='talker'; document.getElementById('agentName').value='Talker'; document.getElementById('agentForm').requestSubmit(); true");
  await sleep(150);
  const draft = await evaluate(s, "document.getElementById('agentDraft').innerText");
  await evaluate(s, "document.getElementById('agentSave') && document.getElementById('agentSave').click(); true");
  await sleep(250);

  await evaluate(s, "document.querySelector('#screenNav button[data-screen=outside]').click(); true");
  await evaluate(s, "document.getElementById('packForm').requestSubmit(); true");
  await sleep(250);
  const pack = await evaluate(s, "document.getElementById('packOut').textContent");

  await evaluate(s, "document.querySelector('#screenNav button[data-screen=onboarding]').click(); true");
  await evaluate(s, "document.getElementById('onboardAnswer').value='I keep notes in Dewey.'; document.getElementById('onboardDraft').click(); true");
  await sleep(100);
  const onboard = await evaluate(s, "document.getElementById('onboardCard').innerText");

  await evaluate(s, "document.querySelector('#screenNav button[data-screen=notes]').click(); true");
  if (width < 800) await evaluate(s, "document.querySelector('#paneNav button[data-pane=files]').click(); true");
  await evaluate(s, `(() => {
    const btn = Array.from(document.querySelectorAll('#noteList button')).find(b => /welcome/.test(b.textContent));
    if (btn) btn.click();
    return !!btn;
  })()`);
  await sleep(200);
  const token = "screen-token-" + label + "-" + Date.now();
  await evaluate(s, `(() => {
    const ed = document.getElementById('editor');
    ed.value += "\\n" + ${JSON.stringify(token)} + "\\n";
    ed.dispatchEvent(new Event('input'));
    document.getElementById('saveBtn').click();
    return true;
  })()`);
  await sleep(400);
  if (width < 800) await evaluate(s, "document.querySelector('#paneNav button[data-pane=search]').click(); true");
  await evaluate(s, `document.getElementById('searchBox').value=${JSON.stringify(token)}; document.getElementById('searchBtn').click(); true`);
  await sleep(300);
  const searchText = await evaluate(s, "document.getElementById('searchResults').innerText");
  const saved = await evaluate(s, "document.getElementById('status').textContent");
  const finalOv = await overflow(s);
  s.close();

  const screensOk = seen.every(function (row) { return !row.vis.hidden && row.overflow.issues.length === 0 && row.overflow.colors === "#f4efe6"; });
  return {
    label: label,
    screensOk: screensOk,
    secretOk: /DEWEY_TEST_KEY/.test(secretShown),
    draftOk: /Confirm before save/.test(draft),
    packOk: /OUTSIDE-AI-GUIDE|Dewey is the owner/.test(pack),
    onboardOk: /Confirm before save/.test(onboard),
    saved: saved,
    searchHit: /welcome/.test(searchText),
    overflow: finalOv,
    fails: seen.filter(function (row) { return row.vis.hidden || row.overflow.issues.length; }),
    pass: screensOk && /DEWEY_TEST_KEY/.test(secretShown) && /Confirm before save/.test(draft) && /Dewey is the owner|OUTSIDE-AI-GUIDE/.test(pack) && /Confirm before save/.test(onboard) && /Saved/.test(saved) && /welcome/.test(searchText) && finalOv.issues.length === 0
  };
}

async function main() {
  fs.mkdirSync(PROFILE, { recursive: true });
  const server = await startServer();
  const chrome = spawn(CHROME, [
    "--headless=new", "--disable-gpu", "--no-first-run",
    "--user-data-dir=" + PROFILE, "--remote-debugging-port=" + DEBUG, "about:blank"
  ], { stdio: "ignore" });
  const report = {};
  try {
    await waitJson("http://127.0.0.1:" + DEBUG + "/json/version", 40);
    report.phone = await run(390, 844, "phone");
    report.desktop = await run(1280, 800, "desktop");
  } finally {
    chrome.kill();
    server.close();
  }
  fs.writeFileSync(path.join(ROOT, "tests", "screens-flow-last.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.phone.pass || !report.desktop.pass) process.exit(1);
}

main().catch(function (e) { console.error(e); process.exit(1); });
