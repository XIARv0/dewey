const { spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DEWEY = path.join(ROOT, "dewey");
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 8766;
const DEBUG = 9223;
const PROFILE = path.join(ROOT, "_build", "chrome-profile");

function mime(p) {
  if (p.endsWith(".html")) return "text/html; charset=utf-8";
  if (p.endsWith(".wasm")) return "application/wasm";
  if (p.endsWith(".json")) return "application/json";
  if (p.endsWith(".md")) return "text/markdown; charset=utf-8";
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

async function cdp(wsUrl, method, params) {
  const ws = new WebSocket(wsUrl);
  await new Promise(function (resolve, reject) {
    ws.addEventListener("open", resolve);
    ws.addEventListener("error", reject);
  });
  let id = 0;
  function send(m, p) {
    id += 1;
    const my = id;
    ws.send(JSON.stringify({ id: my, method: m, params: p || {} }));
    return new Promise(function (resolve, reject) {
      function onMsg(ev) {
        const msg = JSON.parse(ev.data);
        if (msg.id === my) {
          ws.removeEventListener("message", onMsg);
          if (msg.error) reject(new Error(JSON.stringify(msg.error)));
          else resolve(msg.result);
        }
      }
      ws.addEventListener("message", onMsg);
    });
  }
  const result = await send(method, params);
  ws.close();
  return result;
}

async function evaluate(wsUrl, expression) {
  const result = await cdp(wsUrl, "Runtime.evaluate", {
    expression: expression,
    awaitPromise: true,
    returnByValue: true
  });
  return result.result && result.result.value;
}

async function openPage(url) {
  const created = await fetch("http://127.0.0.1:" + DEBUG + "/json/new?" + encodeURIComponent(url), { method: "PUT" });
  const info = await created.json();
  return info.webSocketDebuggerUrl;
}

async function waitReady(wsUrl) {
  for (let i = 0; i < 50; i++) {
    const title = await evaluate(wsUrl, "document.title + '|' + (document.body && document.body.dataset.deweyReady) + '|' + ((document.getElementById('banner')||{}).textContent||'')");
    if (title && (String(title).indexOf("DEWEY_SELFTEST_") === 0 || String(title).indexOf("|1|") !== -1 || /memory|blocked|integrity|could not start/i.test(String(title)))) {
      return title;
    }
    await sleep(200);
  }
  return evaluate(wsUrl, "document.title + '|' + document.body.dataset.deweyReady + '|' + (document.getElementById('banner')||{}).textContent");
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

  const report = { p1_19: null, p1_20: null, flow: null };
  try {
    await waitJson("http://127.0.0.1:" + DEBUG + "/json/version", 40);

    const ws1 = await openPage("http://127.0.0.1:" + PORT + "/dewey.html?selftest=1");
    await sleep(500);
    const t1 = await waitReady(ws1);
    const self1 = await evaluate(ws1, "(document.getElementById('selftest-out')||{}).textContent || ''");
    const parsed1 = self1 ? JSON.parse(self1) : { ok: false, raw: t1 };

    const ws2 = await openPage("http://127.0.0.1:" + PORT + "/dewey.html?selftest=1");
    await sleep(500);
    await waitReady(ws2);
    const self2 = await evaluate(ws2, "(document.getElementById('selftest-out')||{}).textContent || ''");
    const parsed2 = self2 ? JSON.parse(self2) : { ok: false };
    const persisted = parsed2.ok && parsed2.steps && parsed2.steps.some(function (s) { return s.name === "persist-read" && s.pass; });
    report.p1_19 = { pass: !!(parsed1.ok && persisted), first: parsed1, reload: parsed2 };

    const fileUrl = "file:///" + DEWEY.replace(/\\/g, "/") + "/dewey.html";
    const ws3 = await openPage(fileUrl);
    await sleep(800);
    const t3 = await waitReady(ws3);
    const banner = await evaluate(ws3, "(document.getElementById('banner')||{}).textContent || ''");
    const ready = await evaluate(ws3, "document.body.dataset.deweyReady || ''");
    const status = await evaluate(ws3, "(document.getElementById('status')||{}).textContent || ''");
    const fileOk = ready === "1" || /memory|Export a \.dewey\.zip|blocked local/i.test(banner + status + t3);
    report.p1_20 = { pass: !!fileOk, ready: ready, banner: banner, status: status, title: t3 };

    const ws4 = await openPage("http://127.0.0.1:" + PORT + "/dewey.html");
    await sleep(500);
    await waitReady(ws4);
    await evaluate(ws4, "document.getElementById('searchBox').value='cabinet'; document.getElementById('searchBtn').click(); true");
    await sleep(300);
    const searchText = await evaluate(ws4, "document.getElementById('searchResults').innerText");
    await evaluate(ws4, "document.querySelector('#noteList button') && document.querySelector('#noteList button').click(); true");
    await sleep(300);
    const editor = await evaluate(ws4, "document.getElementById('editor').value.slice(0,80)");
    report.flow = {
      pass: /welcome|cabinet|Dewey/i.test(searchText + editor),
      searchText: searchText,
      editor: editor
    };
  } finally {
    chrome.kill();
    server.close();
  }

  fs.writeFileSync(path.join(ROOT, "tests", "p1-browser-last.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.p1_19.pass || !report.p1_20.pass || !report.flow.pass) process.exit(1);
}

main().catch(function (e) {
  console.error(e);
  process.exit(1);
});
