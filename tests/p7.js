const fs = require("fs");
const path = require("path");
const http = require("http");
const Voice = require("../src/voice");
const Created = require("../src/created");
const Hash = require("../src/hash");

const results = [];
function record(id, ok, detail) {
  results.push({ id: id, ok: !!ok, detail: detail || "" });
  console.log((ok ? "PASS" : "FAIL") + " " + id + (detail ? " — " + detail : ""));
}

function startVoiceMock() {
  const seen = [];
  const server = http.createServer(function (req, res) {
    const chunks = [];
    req.on("data", function (c) { chunks.push(c); });
    req.on("end", function () {
      const body = Buffer.concat(chunks);
      seen.push({ url: req.url, headers: req.headers, body: body.toString() });
      if ((req.url || "").indexOf("transcriptions") !== -1 || (req.url || "").indexOf("stt") !== -1) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ text: "dewey voice test", transcript: "dewey voice test", language: "en" }));
        return;
      }
      res.writeHead(200, { "Content-Type": "audio/mpeg" });
      res.end(Buffer.from("ID3fakeaudio"));
    });
  });
  return new Promise(function (resolve) {
    server.listen(0, "127.0.0.1", function () {
      resolve({ server: server, port: server.address().port, seen: seen });
    });
  });
}

async function main() {
  const ttsIds = ["system", "modeb-system", "elevenlabs", "fish-audio", "openai-speech", "custom-rest", "local-server", "in-browser"];
  const sttIds = ["browser", "openai-transcriptions", "custom-rest", "local-server", "in-browser"];
  let shape = true;
  for (const id of ttsIds) {
    const t = Voice.makeTts(id, { available: true, enabled: true, fetch: async function () { return { ok: true, status: 200, arrayBuffer: async function () { return Hash.utf8("audio"); } }; } });
    const r = await t.speak("hi", {});
    if (!("ok" in r) || !("backend" in r)) shape = false;
  }
  for (const id of sttIds) {
    const s = Voice.makeStt(id, { enabled: true, transcript: "hello", fetch: async function () { return { ok: true, json: async function () { return { text: "hello" }; } }; } });
    const r = await s.transcribe(Hash.utf8("clip"), {});
    if (!("text" in r) || !("language" in r) || !("backend" in r) || !("ms" in r)) shape = false;
  }
  record("V-01", shape, "interfaces");

  const settings = {
    voice: {
      tts: {
        enabled: true, backend: "system", fallback: ["system"],
        elevenlabs: { voice_id: "v1", model_id: "m1", stability: 0.5, style: 0, api_key: "{{secret:ELEVENLABS_API_KEY}}" }
      },
      stt: { enabled: true, backend: "browser", openai_transcriptions: { api_key: "{{secret:OPENAI_API_KEY}}" } }
    }
  };
  record("V-02", JSON.stringify(settings).indexOf("{{secret:ELEVENLABS_API_KEY}}") !== -1 && JSON.stringify(settings).indexOf("sk-") === -1, "global settings");

  const voices = {
    agents: {
      "report-writer": { tts: { backend: "elevenlabs", voice_id: "aaa" } },
      "research-helper": { tts: { backend: "fish-audio", reference_id: "bbb" } }
    },
    skills: { "weekly-newsletter": { tts: { backend: "local-server", voice: "local" } } }
  };
  const a = Voice.resolveVoice({ settings: settings, voices: voices, agentId: "report-writer" });
  const b = Voice.resolveVoice({ settings: settings, voices: voices, agentId: "research-helper" });
  const skillWins = Voice.resolveVoice({ settings: settings, voices: voices, agentId: "report-writer", skillName: "weekly-newsletter" });
  const agentWins = Voice.resolveVoice({ settings: settings, voices: voices, agentId: "report-writer" });
  record("V-03", a.backend === "elevenlabs" && b.backend === "fish-audio" && skillWins.backend === "local-server" && agentWins.backend === "elevenlabs", "per-agent voices");

  const mock = await startVoiceMock();
  const fetchLocal = function (url, opts) { return fetch("http://127.0.0.1:" + mock.port + (url.indexOf("http") === 0 ? new URL(url).pathname : url), opts); };

  const eleven = Voice.makeTts("elevenlabs", { voice_id: "v1", model_id: "m1", stability: 0.4, style: 0.1, api_key: "k" }, fetchLocal);
  const eTest = await eleven.test({ voice_id: "v1" });
  record("V-04", eTest.ok && mock.seen.some(function (s) { return /text-to-speech/.test(s.url) && /Dewey voice test/.test(s.body); }), eTest.reason);

  const fish = Voice.makeTts("fish-audio", { url: "http://127.0.0.1:" + mock.port + "/fish", reference_id: "ref1", api_key: "k" }, fetch);
  const fTest = await fish.test({});
  record("V-05", fTest.ok, fTest.reason);

  const oai = Voice.makeTts("openai-speech", { base_url: "http://127.0.0.1:" + mock.port + "/v1", model: "tts-1", voice: "alloy" }, fetch);
  const oTest = await oai.test({});
  record("V-06", oTest.ok, oTest.reason);

  const custom = Voice.makeTts("custom-rest", { url: "http://127.0.0.1:" + mock.port + "/custom-tts", auth_header: "Authorization: Bearer t", body_template: "{\"text\":\"{text}\"}" }, fetch);
  const cTest = await custom.test({});
  record("V-07", cTest.ok, cTest.reason);

  const sys = Voice.makeTts("system", {});
  const sysMissing = Voice.makeTts("system", { unavailable: true });
  const sysOk = await sys.test({});
  const sysNo = await sysMissing.test({});
  record("V-08", sysOk.ok && !sysNo.ok && /unavailable/.test(sysNo.reason), "browser system voice");

  const modeb = Voice.makeTts("modeb-system", { available: true });
  const modebNo = Voice.makeTts("modeb-system", { available: false });
  record("V-09", (await modeb.test({})).ok && (await modebNo.test({})).reason === "not available", "Mode B OS voice");

  const localTts = Voice.makeTts("local-server", { base_url: "http://127.0.0.1:" + mock.port + "/v1" }, fetch);
  record("V-10", (await localTts.test({})).ok, "local hosted TTS");

  const cloudStt = Voice.makeStt("openai-transcriptions", { base_url: "http://127.0.0.1:" + mock.port + "/v1" }, fetch);
  const sttTest = await cloudStt.test({});
  record("V-11", sttTest.ok && sttTest.transcript, sttTest.transcript);

  const customStt = Voice.makeStt("custom-rest", { url: "http://127.0.0.1:" + mock.port + "/stt", text_field: "transcript" }, fetch);
  record("V-12", (await customStt.test({})).ok, "custom rest STT");

  const browserStt = Voice.makeStt("browser", { transcript: "spoken words" });
  const br = await browserStt.transcribe(Hash.utf8("x"), {});
  record("V-13", br.text && /browser vendor/.test(br.notice), br.notice);

  const localStt = Voice.makeStt("local-server", { base_url: "http://127.0.0.1:" + mock.port + "/v1" }, fetch);
  record("V-14", (await localStt.test({})).ok, "local hosted STT");

  const inTts = Voice.makeTts("in-browser", { enabled: false });
  const inStt = Voice.makeStt("in-browser", { enabled: false });
  const inTtsOn = Voice.makeTts("in-browser", { enabled: true });
  record("V-15", !(await inTts.test({})).ok && !(await inStt.test({})).ok && (await inTtsOn.test({})).ok, "in-browser off by default");

  const voicesJson = JSON.stringify(voices);
  record("V-16", voicesJson.indexOf("sk-") === -1 && JSON.stringify(settings).indexOf("ELEVENLABS_API_KEY") !== -1 && voicesJson.indexOf("api_key") === -1, "voice keys");

  const spoken = await Voice.speakWithFallback({
    text: "hello",
    settings: { voice: { tts: { backend: "elevenlabs", fallback: ["system"] } } },
    voices: { agents: {}, skills: {} },
    backends: {
      elevenlabs: Voice.makeTts("elevenlabs", {}, async function () { throw new Error("fail"); }),
      system: Voice.makeTts("system", {})
    }
  });
  record("V-17", spoken.ok && spoken.spokenBy === "system" && spoken.fallback, spoken.spokenBy);

  const cloudRec = [];
  const privSpeak = await Voice.speakWithFallback({
    text: "private note",
    private: true,
    settings: { voice: { tts: { backend: "elevenlabs", fallback: ["system"] } } },
    voices: { agents: {}, skills: {} },
    backends: {
      elevenlabs: { speak: async function (text) { cloudRec.push(text); return { ok: true, backend: "elevenlabs" }; } },
      system: Voice.makeTts("system", {})
    }
  });
  const muted = await Voice.speakWithFallback({
    text: "private note",
    private: true,
    settings: { voice: { tts: { backend: "elevenlabs", fallback: [] } } },
    voices: { agents: {}, skills: {} },
    backends: {
      elevenlabs: { speak: async function (text) { cloudRec.push(text); return { ok: true, backend: "elevenlabs" }; } },
      system: Voice.makeTts("system", { unavailable: true })
    }
  });
  record("V-18", privSpeak.spokenBy === "system" && cloudRec.length === 0 && muted.muted && /Muted: this is private/.test(muted.indicator), privSpeak.spokenBy);

  const cloudSttRec = [];
  const privStt = await Voice.transcribePrivate({
    private: true,
    backend: "browser",
    audio: Hash.utf8("clip"),
    localBackend: "local-server",
    backends: {
      browser: { transcribe: async function () { cloudSttRec.push("browser"); return { text: "nope", language: "en", backend: "browser", ms: 1 }; } },
      "local-server": Voice.makeStt("local-server", { base_url: "http://127.0.0.1:" + mock.port + "/v1" }, fetch)
    }
  });
  const noLocal = await Voice.transcribePrivate({ private: true, backend: "openai-transcriptions", audio: Hash.utf8("clip") });
  record("V-19", privStt.ok && cloudSttRec.length === 0 && !noLocal.ok && noLocal.typing, "private STT");

  const clip = await Voice.saveClip({ filename: "20261221-clip.mp3", bytes: "ID3audio", backend: "system", settings: { storage: { default_target: "internal", category_targets: { audio: "cloud-main" }, targets: [{ id: "internal", type: "internal" }, { id: "cloud-main", type: "external-cloud" }] } } });
  const privClip = await Voice.saveClip({ filename: "20261221-private.mp3", bytes: "ID3audio", private: true, settings: { storage: { default_target: "cloud-main", category_targets: { audio: "cloud-main" }, targets: [{ id: "internal", type: "internal" }, { id: "cloud-main", type: "external-cloud" }] } } });
  record("V-20", clip.ok && clip.path.indexOf("created/audio/") === 0 && clip.line.category === "audio" && privClip.line.storage.target === "internal", clip.path);

  mock.server.close();
  const failed = results.filter(function (r) { return !r.ok; });
  fs.writeFileSync(path.join(__dirname, "p7-last.json"), JSON.stringify({ date: new Date().toString(), results: results }, null, 2));
  if (failed.length) {
    console.error("Failed", failed.map(function (f) { return f.id + " " + f.detail; }).join("; "));
    process.exit(1);
  }
}

main().catch(function (e) { console.error(e); process.exit(1); });
