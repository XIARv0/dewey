const { spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DEWEY = path.join(ROOT, "dewey");
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 8768;
const DEBUG = 9225;
const PROFILE = path.join(ROOT, "_build", "chrome-profile-overflow");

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
  return result.result && result.result.value;
}

const CHECK = `(() => {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const doc = document.documentElement;
  const issues = [];
  if (doc.scrollWidth > vw + 1 || document.body.scrollWidth > vw + 1) {
    issues.push("page scrollWidth " + doc.scrollWidth + " > " + vw);
  }
  document.querySelectorAll("*").forEach(function (el) {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") return;
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return;
    const scrollsX = (cs.overflowX === "auto" || cs.overflowX === "scroll") && el.scrollWidth > el.clientWidth + 1;
    if (scrollsX) issues.push((el.id || el.className || el.tagName) + " has horizontal scroll " + el.scrollWidth + ">" + el.clientWidth);
    if (r.right > vw + 1 || r.left < -1) {
      issues.push((el.id || String(el.className) || el.tagName) + " sticks out " + Math.round(r.left) + ".." + Math.round(r.right));
    }
  });
  const important = ["#screenNav button", "#paneNav button", "#newBtn", "#saveBtn", "#moreBtn", "#searchBtn", "#pathField", "#editor", "#searchBox"];
  important.forEach(function (sel) {
    document.querySelectorAll(sel).forEach(function (el) {
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") return;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return;
      if (r.right > vw + 1 || r.left < -1) issues.push(sel + " clipped horizontally");
      if (el.id === "moreBtn" || el.id === "saveBtn" || el.id === "newBtn") {
        if (r.bottom > vh + 1 && r.top < 0) issues.push(sel + " off screen");
      }
    });
  });
  const navButtons = Array.from(document.querySelectorAll("#screenNav button")).map(function (b) {
    const r = b.getBoundingClientRect();
    return { text: b.textContent, left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top) };
  });
  const colors = getComputedStyle(document.documentElement);
  return {
    vw: vw,
    issues: issues,
    navButtons: navButtons,
    bg: colors.getPropertyValue("--bg").trim(),
    accent: colors.getPropertyValue("--accent").trim()
  };
})()`;

async function openAt(width, height) {
  const created = await fetch("http://127.0.0.1:" + DEBUG + "/json/new?" + encodeURIComponent("http://127.0.0.1:" + PORT + "/dewey.html"), { method: "PUT" });
  const info = await created.json();
  const s = session(info.webSocketDebuggerUrl);
  await s.ready;
  await s.send("Emulation.setDeviceMetricsOverride", { width: width, height: height, deviceScaleFactor: 1, mobile: width < 800 });
  await sleep(400);
  for (let i = 0; i < 50; i++) {
    const ready = await evaluate(s, "document.body && document.body.dataset.deweyReady");
    if (ready === "1") break;
    await sleep(200);
  }
  return s;
}

async function check(s, label) {
  const data = await evaluate(s, CHECK);
  data.label = label;
  data.pass = data.issues.length === 0 && data.bg === "#f4efe6" && data.accent === "#8b3a2a";
  return data;
}

async function runViewport(label, width, height) {
  const s = await openAt(width, height);
  const steps = [];
  steps.push(await check(s, "open"));
  if (width < 800) {
    await evaluate(s, "document.querySelector('#paneNav button[data-pane=files]').click(); true");
    steps.push(await check(s, "files"));
    await evaluate(s, "document.querySelector('#paneNav button[data-pane=note]').click(); true");
    steps.push(await check(s, "note"));
    await evaluate(s, "document.querySelector('#paneNav button[data-pane=search]').click(); true");
    steps.push(await check(s, "search"));
    await evaluate(s, "document.getElementById('moreBtn').click(); true");
    steps.push(await check(s, "more"));
  } else {
    steps.push(await check(s, "files-note-search-visible"));
  }
  for (const screen of ["created", "storage", "voice", "agents", "outside", "notes"]) {
    await evaluate(s, "document.querySelector('#screenNav button[data-screen=" + screen + "]').click(); true");
    await sleep(150);
    steps.push(await check(s, screen));
  }

  if (width < 800) await evaluate(s, "document.querySelector('#paneNav button[data-pane=files]').click(); true");
  await evaluate(s, `(() => {
    const btn = Array.from(document.querySelectorAll('#noteList button')).find(b => /welcome/.test(b.textContent));
    if (btn) btn.click();
    return !!btn;
  })()`);
  await sleep(250);
  const token = "overflow-token-" + label + "-" + Date.now();
  await evaluate(s, `(() => {
    const ed = document.getElementById('editor');
    ed.value += "\\n" + ${JSON.stringify(token)} + "\\n";
    ed.dispatchEvent(new Event('input'));
    document.getElementById('saveBtn').click();
    return true;
  })()`);
  await sleep(400);
  if (width < 800) await evaluate(s, "document.querySelector('#paneNav button[data-pane=search]').click(); true");
  await evaluate(s, `document.getElementById('searchBox').value = ${JSON.stringify(token)}; document.getElementById('searchBtn').click(); true`);
  await sleep(350);
  const searchText = await evaluate(s, "document.getElementById('searchResults').innerText");
  const saved = await evaluate(s, "document.getElementById('status').textContent");
  steps.push(await check(s, "after-search"));
  s.close();
  const flowPass = /welcome/.test(String(searchText)) && /Saved/.test(String(saved));
  return {
    label: label,
    width: width,
    steps: steps,
    saved: saved,
    searchHit: /welcome/.test(String(searchText)),
    pass: steps.every(function (st) { return st.pass; }) && flowPass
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
    report.phone = await runViewport("phone", 390, 844);
    report.desktop = await runViewport("desktop", 1280, 800);
  } finally {
    chrome.kill();
    server.close();
  }
  fs.writeFileSync(path.join(ROOT, "tests", "overflow-flow-last.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    phone: { pass: report.phone.pass, saved: report.phone.saved, searchHit: report.phone.searchHit, fails: report.phone.steps.filter(function (s) { return !s.pass; }) },
    desktop: { pass: report.desktop.pass, saved: report.desktop.saved, searchHit: report.desktop.searchHit, fails: report.desktop.steps.filter(function (s) { return !s.pass; }) }
  }, null, 2));
  if (!report.phone.pass || !report.desktop.pass) process.exit(1);
}

main().catch(function (e) { console.error(e); process.exit(1); });
