const { spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DEWEY = path.join(ROOT, "dewey");
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 8769;
const DEBUG = 9228;
const PROFILE = path.join(ROOT, "_build", "chrome-profile-stack");

function startServer() {
  return new Promise(function (resolve) {
    const server = http.createServer(function (req, res) {
      let urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      if (urlPath === "/") urlPath = "/dewey.html";
      const full = path.join(DEWEY, urlPath.replace(/^\//, "").replace(/\//g, path.sep));
      if (!full.startsWith(DEWEY) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404); res.end("missing"); return;
      }
      const type = full.endsWith(".html") ? "text/html; charset=utf-8" : "application/octet-stream";
      res.writeHead(200, { "Content-Type": type });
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

const LAYOUT = `(() => {
  function box(el) {
    const r = el.getBoundingClientRect();
    return { top: Math.round(r.top), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height) };
  }
  function stacked(pane) {
    const kids = Array.from(pane.children).filter(function (el) {
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden") return false;
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1;
    });
    const boxes = kids.map(box);
    let vertical = true;
    for (let i = 1; i < boxes.length; i++) {
      if (boxes[i].top < boxes[i - 1].top + 8) vertical = false;
    }
    const paneBox = box(pane);
    const wide = boxes.every(function (b) { return b.width >= paneBox.width * 0.7; });
    return { direction: getComputedStyle(pane).flexDirection, count: boxes.length, vertical: vertical, wide: wide, boxes: boxes, pane: paneBox };
  }
  const doc = document.documentElement;
  const editor = document.querySelector(".editor");
  const search = document.querySelector(".search-pane");
  return {
    vw: window.innerWidth,
    scrollWidth: doc.scrollWidth,
    overflow: doc.scrollWidth > window.innerWidth + 1 || document.body.scrollWidth > window.innerWidth + 1,
    editor: stacked(editor),
    search: stacked(search),
    bg: getComputedStyle(document.documentElement).getPropertyValue("--bg").trim(),
    accent: getComputedStyle(document.documentElement).getPropertyValue("--accent").trim()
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
    if (await evaluate(s, "document.body && document.body.dataset.deweyReady") === "1") break;
    await sleep(200);
  }
  return s;
}

async function runViewport(width, height) {
  const s = await openAt(width, height);
  if (width < 1100) {
    await evaluate(s, "document.querySelector('#paneNav button[data-pane=note]').click(); true");
    await sleep(150);
  }
  const emptyEditor = await evaluate(s, LAYOUT);
  if (width < 1100) {
    await evaluate(s, "document.querySelector('#paneNav button[data-pane=search]').click(); true");
    await sleep(150);
  }
  const searchLayout = await evaluate(s, LAYOUT);
  if (width < 800) await evaluate(s, "document.querySelector('#paneNav button[data-pane=files]').click(); true");
  await evaluate(s, `(() => {
    const btn = Array.from(document.querySelectorAll('#noteList button')).find(b => /welcome/.test(b.textContent));
    if (btn) btn.click();
    return !!btn;
  })()`);
  await sleep(250);
  const token = "stack-token-" + width + "-" + Date.now();
  await evaluate(s, `(() => {
    const ed = document.getElementById('editor');
    ed.value += "\\n" + ${JSON.stringify(token)} + "\\n";
    ed.dispatchEvent(new Event('input'));
    document.getElementById('saveBtn').click();
    return true;
  })()`);
  await sleep(400);
  const saved = await evaluate(s, "document.getElementById('status').textContent");
  const opened = await evaluate(s, "document.getElementById('editor').value.indexOf('Welcome to Dewey') !== -1");
  if (width < 1100) await evaluate(s, "document.querySelector('#paneNav button[data-pane=search]').click(); true");
  await evaluate(s, `document.getElementById('searchBox').value = ${JSON.stringify(token)}; document.getElementById('searchBtn').click(); true`);
  await sleep(350);
  const searchText = await evaluate(s, "document.getElementById('searchResults').innerText");
  const after = await evaluate(s, LAYOUT);
  s.close();
  const editorOk = emptyEditor.editor.direction === "column" && emptyEditor.editor.vertical && emptyEditor.editor.wide;
  const searchOk = searchLayout.search.direction === "column" && searchLayout.search.vertical && searchLayout.search.wide;
  const noScroll = !emptyEditor.overflow && !searchLayout.overflow && !after.overflow;
  return {
    width: width,
    editor: emptyEditor.editor,
    search: searchLayout.search,
    saved: saved,
    opened: opened,
    searchHit: /welcome/.test(String(searchText)),
    colors: emptyEditor.bg + " " + emptyEditor.accent,
    noScroll: noScroll,
    pass: editorOk && searchOk && noScroll && opened && /Saved/.test(String(saved)) && /welcome/.test(String(searchText)) && emptyEditor.bg === "#f4efe6" && emptyEditor.accent === "#8b3a2a"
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
    report.w390 = await runViewport(390, 844);
    report.w800 = await runViewport(800, 800);
    report.w1280 = await runViewport(1280, 800);
  } finally {
    chrome.kill();
    server.close();
  }
  fs.writeFileSync(path.join(ROOT, "tests", "stack-flow-last.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.w390.pass || !report.w800.pass || !report.w1280.pass) process.exit(1);
}

main().catch(function (e) { console.error(e); process.exit(1); });
