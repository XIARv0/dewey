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

const PROBE = `(() => {
  const vw = window.innerWidth;
  const doc = document.documentElement;
  const body = document.body;
  const offenders = [];
  document.querySelectorAll("*").forEach(function (el) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") return;
    if (r.right > vw + 1 || r.left < -1 || el.scrollWidth > el.clientWidth + 1) {
      offenders.push({
        tag: el.tagName.toLowerCase(),
        id: el.id || "",
        cls: el.className && String(el.className).slice(0, 80),
        left: Math.round(r.left),
        right: Math.round(r.right),
        width: Math.round(r.width),
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        overflowX: cs.overflowX
      });
    }
  });
  return {
    vw: vw,
    docScroll: doc.scrollWidth,
    bodyScroll: body.scrollWidth,
    pageOverflow: doc.scrollWidth > vw + 1 || body.scrollWidth > vw + 1,
    offenders: offenders.slice(0, 40)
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

async function snap(s, label) {
  const data = await evaluate(s, PROBE);
  data.label = label;
  return data;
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
    for (const vp of [{ name: "phone", w: 390, h: 844 }, { name: "desktop", w: 1280, h: 800 }]) {
      const s = await openAt(vp.w, vp.h);
      const steps = [];
      steps.push(await snap(s, "open"));
      await evaluate(s, "document.querySelector('#paneNav button[data-pane=files]') && document.querySelector('#paneNav button[data-pane=files]').click(); true");
      steps.push(await snap(s, "files"));
      await evaluate(s, "document.querySelector('#paneNav button[data-pane=note]') && document.querySelector('#paneNav button[data-pane=note]').click(); true");
      steps.push(await snap(s, "note"));
      await evaluate(s, "document.querySelector('#paneNav button[data-pane=search]') && document.querySelector('#paneNav button[data-pane=search]').click(); true");
      steps.push(await snap(s, "search"));
      await evaluate(s, "document.getElementById('moreBtn') && document.getElementById('moreBtn').click(); true");
      steps.push(await snap(s, "more"));
      for (const screen of ["created", "storage", "voice", "agents", "outside", "notes"]) {
        await evaluate(s, "document.querySelector('#screenNav button[data-screen=" + screen + "]').click(); true");
        await sleep(150);
        steps.push(await snap(s, screen));
      }
      report[vp.name] = steps;
      s.close();
    }
  } finally {
    chrome.kill();
    server.close();
  }
  fs.writeFileSync(path.join(ROOT, "tests", "overflow-probe-last.json"), JSON.stringify(report, null, 2));
  ["phone", "desktop"].forEach(function (name) {
    console.log("=== " + name + " ===");
    report[name].forEach(function (step) {
      console.log(step.label, "pageOverflow=" + step.pageOverflow, "doc=" + step.docScroll, "vw=" + step.vw);
      step.offenders.forEach(function (o) {
        console.log("  ", o.tag, o.id, o.cls, "right=" + o.right, "sw=" + o.scrollWidth, "cw=" + o.clientWidth, "ox=" + o.overflowX);
      });
    });
  });
}

main().catch(function (e) { console.error(e); process.exit(1); });
