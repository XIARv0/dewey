const { spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DEWEY = path.join(ROOT, "dewey");
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 8767;
const DEBUG = 9224;
const PROFILE = path.join(ROOT, "_build", "chrome-profile-mobile");

function mime(p) {
  if (p.endsWith(".html")) return "text/html; charset=utf-8";
  if (p.endsWith(".wasm")) return "application/wasm";
  return "application/octet-stream";
}

function startServer() {
  return new Promise(function (resolve) {
    const server = http.createServer(function (req, res) {
      let urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      if (urlPath === "/") urlPath = "/dewey.html";
      const full = path.join(DEWEY, urlPath.replace(/^\//, "").replace(/\//g, path.sep));
      if (!full.startsWith(DEWEY) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404); res.end("missing"); return;
      }
      res.writeHead(200, { "Content-Type": mime(full) });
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

async function openPage(url) {
  const created = await fetch("http://127.0.0.1:" + DEBUG + "/json/new?" + encodeURIComponent(url), { method: "PUT" });
  const info = await created.json();
  return info.webSocketDebuggerUrl;
}

async function waitReady(s) {
  for (let i = 0; i < 50; i++) {
    const ready = await evaluate(s, "document.body && document.body.dataset.deweyReady");
    if (ready === "1") return true;
    await sleep(200);
  }
  return false;
}

async function runViewport(label, width, height) {
  const wsUrl = await openPage("http://127.0.0.1:" + PORT + "/dewey.html");
  const s = session(wsUrl);
  await s.ready;
  await s.send("Emulation.setDeviceMetricsOverride", {
    width: width,
    height: height,
    deviceScaleFactor: 1,
    mobile: width < 800
  });
  await sleep(400);
  const ready = await waitReady(s);
  const layout = await evaluate(s, `(() => {
    const nav = getComputedStyle(document.getElementById('paneNav')).display;
    const files = getComputedStyle(document.getElementById('filesPane')).display;
    const note = getComputedStyle(document.getElementById('notePane')).display;
    const search = getComputedStyle(document.getElementById('searchPane')).display;
    const tap = document.getElementById('saveBtn').getBoundingClientRect().height;
    const more = getComputedStyle(document.getElementById('moreBtn')).display;
    return { nav, files, note, search, tap, more, width: window.innerWidth };
  })()`);

  if (width < 800) {
    await evaluate(s, "document.querySelector('#paneNav button[data-pane=files]').click(); true");
  }
  await evaluate(s, `(() => {
    const btn = Array.from(document.querySelectorAll('#noteList button')).find(b => /welcome/.test(b.textContent));
    if (btn) btn.click();
    return !!btn;
  })()`);
  await sleep(300);
  const token = "mobile-token-" + label + "-" + Date.now();
  await evaluate(s, `(() => {
    const ed = document.getElementById('editor');
    ed.value += "\\n" + ${JSON.stringify(token)} + "\\n";
    ed.dispatchEvent(new Event('input'));
    document.getElementById('saveBtn').click();
    return true;
  })()`);
  await sleep(500);
  if (width < 800) {
    await evaluate(s, "document.querySelector('#paneNav button[data-pane=search]').click(); true");
  }
  await evaluate(s, `document.getElementById('searchBox').value = ${JSON.stringify(token)}; document.getElementById('searchBtn').click(); true`);
  await sleep(400);
  const searchText = await evaluate(s, "document.getElementById('searchResults').innerText");
  const saved = await evaluate(s, "document.getElementById('status').textContent");
  const colors = await evaluate(s, `(() => {
    const cs = getComputedStyle(document.documentElement);
    return { bg: cs.getPropertyValue('--bg').trim(), accent: cs.getPropertyValue('--accent').trim(), ink: cs.getPropertyValue('--ink').trim() };
  })()`);
  s.close();
  const phoneOk = width >= 800 || (layout.nav !== "none" && layout.files !== "none" && layout.tap >= 44);
  const desktopOk = width < 800 || (layout.nav === "none" && layout.files !== "none" && layout.note !== "none");
  return {
    label: label,
    width: width,
    ready: ready,
    layout: layout,
    saved: saved,
    searchHit: String(searchText).indexOf("welcome") !== -1,
    searchText: searchText,
    colors: colors,
    pass: !!(ready && phoneOk && desktopOk && String(searchText).indexOf("welcome") !== -1 && colors.bg === "#f4efe6" && colors.accent === "#8b3a2a")
  };
}

async function main() {
  fs.mkdirSync(PROFILE, { recursive: true });
  const server = await startServer();
  const chrome = spawn(CHROME, [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--user-data-dir=" + PROFILE,
    "--remote-debugging-port=" + DEBUG,
    "about:blank"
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
  fs.writeFileSync(path.join(ROOT, "tests", "mobile-flow-last.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.phone.pass || !report.desktop.pass) process.exit(1);
}

main().catch(function (e) {
  console.error(e);
  process.exit(1);
});
