const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DEWEY = path.join(ROOT, "dewey");
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 8774;
const DEBUG = 9227;
const PROFILE = path.join(ROOT, "_build", "chrome-profile-modeb");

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

async function main() {
  fs.mkdirSync(PROFILE, { recursive: true });
  const child = spawn("python", ["runtime/os.py", "--port", String(PORT), "--no-browser"], { cwd: DEWEY });
  let token = "";
  await new Promise(function (resolve, reject) {
    const t = setTimeout(function () { reject(new Error("Mode B start timeout")); }, 8000);
    child.stdout.on("data", function (buf) {
      const m = String(buf).match(/#t=([0-9a-f]+)/);
      if (m) { token = m[1]; clearTimeout(t); resolve(); }
    });
  });
  const chrome = spawn(CHROME, [
    "--headless=new", "--disable-gpu", "--no-first-run",
    "--user-data-dir=" + PROFILE, "--remote-debugging-port=" + DEBUG, "about:blank"
  ], { stdio: "ignore" });
  const report = {};
  const welcome = path.join(DEWEY, "core", "notes", "welcome.md");
  const before = fs.readFileSync(welcome, "utf8");
  try {
    await waitJson("http://127.0.0.1:" + DEBUG + "/json/version", 40);
    for (const vp of [{ name: "phone", w: 390, h: 844 }, { name: "desktop", w: 1280, h: 800 }]) {
      const created = await fetch("http://127.0.0.1:" + DEBUG + "/json/new?" + encodeURIComponent("http://127.0.0.1:" + PORT + "/#t=" + token), { method: "PUT" });
      const info = await created.json();
      const s = session(info.webSocketDebuggerUrl);
      await s.ready;
      await s.send("Emulation.setDeviceMetricsOverride", { width: vp.w, height: vp.h, deviceScaleFactor: 1, mobile: vp.w < 800 });
      await sleep(500);
      for (let i = 0; i < 50; i++) {
        if (await evaluate(s, "document.body && document.body.dataset.deweyReady") === "1") break;
        await sleep(200);
      }
      const kind = await evaluate(s, "window.DeweyApp && DeweyApp.state.store && DeweyApp.state.store.kind");
      const overflow = await evaluate(s, "document.documentElement.scrollWidth <= window.innerWidth + 1");
      if (vp.w < 800) await evaluate(s, "document.querySelector('#paneNav button[data-pane=files]').click(); true");
      await evaluate(s, `(() => {
        const btn = Array.from(document.querySelectorAll('#noteList button')).find(b => /welcome/.test(b.textContent));
        if (btn) btn.click();
        return !!btn;
      })()`);
      await sleep(250);
      const tokenText = "modeb-token-" + vp.name + "-" + Date.now();
      await evaluate(s, `(() => {
        const ed = document.getElementById('editor');
        ed.value += "\\n" + ${JSON.stringify(tokenText)} + "\\n";
        ed.dispatchEvent(new Event('input'));
        document.getElementById('saveBtn').click();
        return true;
      })()`);
      await sleep(500);
      const disk = fs.readFileSync(welcome, "utf8");
      if (vp.w < 800) await evaluate(s, "document.querySelector('#paneNav button[data-pane=search]').click(); true");
      await evaluate(s, `document.getElementById('searchBox').value=${JSON.stringify(tokenText)}; document.getElementById('searchBtn').click(); true`);
      await sleep(300);
      const searchText = await evaluate(s, "document.getElementById('searchResults').innerText");
      await evaluate(s, "document.getElementById('exportBtn').click(); true");
      let exportSummary = "";
      for (let k = 0; k < 25 && !exportSummary; k++) {
        await sleep(200);
        exportSummary = await evaluate(s, "document.getElementById('exportSummary').textContent");
      }
      s.close();
      report[vp.name] = {
        kind: kind,
        overflowOk: overflow,
        diskWrite: disk.indexOf(tokenText) !== -1,
        searchHit: /welcome/.test(searchText),
        exportSummary: exportSummary,
        pass: kind === "modeb" && overflow && disk.indexOf(tokenText) !== -1 && /welcome/.test(searchText) && /full/.test(exportSummary)
      };
      fs.writeFileSync(welcome, before);
    }
  } finally {
    fs.writeFileSync(welcome, before);
    chrome.kill();
    child.kill();
  }
  fs.writeFileSync(path.join(ROOT, "tests", "modeb-flow-last.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.phone.pass || !report.desktop.pass) process.exit(1);
}

main().catch(function (e) { console.error(e); process.exit(1); });
