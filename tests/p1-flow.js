const { spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DEWEY = path.join(ROOT, "dewey");
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 8767;
const DEBUG = 9224;
const PROFILE = path.join(ROOT, "_build", "chrome-profile-flow");

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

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

async function withPage(url, fn) {
  const created = await fetch("http://127.0.0.1:" + DEBUG + "/json/new?" + encodeURIComponent(url), { method: "PUT" });
  const info = await created.json();
  const ws = new WebSocket(info.webSocketDebuggerUrl);
  await new Promise(function (resolve, reject) {
    ws.addEventListener("open", resolve);
    ws.addEventListener("error", reject);
  });
  let id = 0;
  function send(method, params) {
    id += 1;
    const my = id;
    ws.send(JSON.stringify({ id: my, method: method, params: params || {} }));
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
  async function evaluate(expression) {
    const result = await send("Runtime.evaluate", { expression: expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result && result.result.value;
  }
  try {
    return await fn(evaluate);
  } finally {
    ws.close();
  }
}

async function main() {
  fs.mkdirSync(PROFILE, { recursive: true });
  const server = await startServer();
  const chrome = spawn(CHROME, [
    "--headless=new", "--disable-gpu", "--no-first-run",
    "--user-data-dir=" + PROFILE,
    "--remote-debugging-port=" + DEBUG,
    "about:blank"
  ], { stdio: "ignore" });
  const report = {};
  try {
    await waitJson("http://127.0.0.1:" + DEBUG + "/json/version", 40);
    await withPage("http://127.0.0.1:" + PORT + "/dewey.html", async function (evaluate) {
      for (let i = 0; i < 40; i++) {
        const ready = await evaluate("document.body.dataset.deweyReady || ''");
        if (ready === "1") break;
        await sleep(200);
      }
      report.ready = await evaluate("document.body.dataset.deweyReady");
      report.status = await evaluate("document.getElementById('status').textContent");
      await evaluate("window.DeweyApp.openPath('core/notes/welcome.md')");
      await evaluate("document.getElementById('editor').value += '\\nUniqueFlowTokenXYZ\\n'; document.getElementById('saveBtn').click(); true");
      await sleep(400);
      report.saved = await evaluate("window.DeweyApp.state.store.read('core/notes/welcome.md').then(b => new TextDecoder().decode(b))");
      await evaluate("document.getElementById('searchBox').value='UniqueFlowTokenXYZ'; document.getElementById('searchBtn').click(); true");
      await sleep(200);
      report.search = await evaluate("document.getElementById('searchResults').innerText");
      report.exportType = await evaluate("typeof window.DeweyApp.exportZip");
    });
  } finally {
    chrome.kill();
    server.close();
  }
  report.pass = report.ready === "1"
    && /UniqueFlowTokenXYZ/.test(report.saved || "")
    && /welcome\\.md|UniqueFlowTokenXYZ/.test(report.search || "");
  console.log(JSON.stringify(report, null, 2));
  if (!report.pass) process.exit(1);
}

main().catch(function (e) { console.error(e); process.exit(1); });
