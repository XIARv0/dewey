(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyVoice = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  const Secrets = (typeof module === "object" && module.exports) ? require("./secrets") : root.DeweySecrets;
  const Created = (typeof module === "object" && module.exports) ? require("./created") : root.DeweyCreated;
  const Hash = (typeof module === "object" && module.exports) ? require("./hash") : root.DeweyHash;

  const CLOUD_TTS = { elevenlabs: 1, "fish-audio": 1, "openai-speech": 1, "custom-rest": 1 };
  const CLOUD_STT = { "openai-transcriptions": 1, "custom-rest": 1, browser: 1 };
  const LOCAL_TTS = { system: 1, "modeb-system": 1, "local-server": 1, "in-browser": 1 };
  const LOCAL_STT = { "local-server": 1, "in-browser": 1 };

  function keysIn(obj) {
    const text = JSON.stringify(obj || {});
    return /sk-|api[_-]?key"\s*:\s*"[^{]/.test(text) && text.indexOf("{{secret:") === -1;
  }

  function resolveVoice(opts) {
    const globalTts = ((opts.settings || {}).voice || {}).tts || { backend: "system", fallback: ["system"] };
    const voices = opts.voices || { agents: {}, skills: {}, personas: {} };
    const skillFm = opts.skillFrontmatter || {};
    let chosen = Object.assign({}, globalTts);
    if (skillFm.voice) chosen = Object.assign(chosen, typeof skillFm.voice === "object" ? skillFm.voice : { backend: skillFm.voice });
    if (opts.agentId && voices.agents && voices.agents[opts.agentId] && voices.agents[opts.agentId].tts) {
      chosen = Object.assign(chosen, voices.agents[opts.agentId].tts);
    }
    if (opts.skillName && voices.skills && voices.skills[opts.skillName] && voices.skills[opts.skillName].tts) {
      chosen = Object.assign(chosen, voices.skills[opts.skillName].tts);
    }
    if (opts.agentVoice === "muted" || chosen.backend === "muted") chosen.backend = "muted";
    return chosen;
  }

  function isCloudTts(backend, voiceMeta) {
    if (backend === "system" && voiceMeta && voiceMeta.online) return true;
    return !!CLOUD_TTS[backend];
  }

  function isCloudStt(backend) {
    return !!CLOUD_STT[backend];
  }

  function makeTts(backend, cfg, fetchImpl) {
    cfg = cfg || {};
    const recorded = [];
    async function speak(text, voiceConfig) {
      voiceConfig = voiceConfig || {};
      recorded.push({ backend: backend, text: text, voiceConfig: voiceConfig });
      if (backend === "muted") return { ok: true, backend: "muted", audio: null, played: false };
      if (backend === "system") {
        if (cfg.unavailable) return { ok: false, backend: backend, reason: "system voice unavailable" };
        return { ok: true, backend: backend, audio: Hash.utf8("SYSTEM:" + text), played: true, voice: voiceConfig.voice || "system" };
      }
      if (backend === "modeb-system") {
        if (!cfg.available) return { ok: false, backend: backend, reason: "not available" };
        return { ok: true, backend: backend, audio: Hash.utf8("OS:" + text), played: true };
      }
      if (backend === "in-browser") {
        if (!cfg.enabled) return { ok: false, backend: backend, reason: "in-browser TTS is off by default" };
        return { ok: true, backend: backend, audio: Hash.utf8("WASM:" + text), played: true };
      }
      const fetchFn = fetchImpl || cfg.fetch;
      if (!fetchFn) return { ok: false, backend: backend, reason: "network unavailable" };
      let url = cfg.url;
      let headers = { "Content-Type": "application/json" };
      let body = JSON.stringify({ text: text, voice: voiceConfig.voice || cfg.voice || "" });
      if (backend === "elevenlabs") {
        url = "https://api.elevenlabs.io/v1/text-to-speech/" + (voiceConfig.voice_id || cfg.voice_id || "default");
        headers["xi-api-key"] = cfg.api_key || "";
        body = JSON.stringify({ text: text, model_id: voiceConfig.model_id || cfg.model_id, voice_settings: { stability: cfg.stability, style: cfg.style } });
      } else if (backend === "fish-audio") {
        url = cfg.url || "https://api.fish.audio/v1/tts";
        headers.Authorization = "Bearer " + (cfg.api_key || "");
        body = JSON.stringify({ text: text, reference_id: voiceConfig.reference_id || cfg.reference_id, model: cfg.model });
      } else if (backend === "openai-speech" || backend === "local-server") {
        url = (cfg.base_url || "https://api.openai.com/v1").replace(/\/$/, "") + "/audio/speech";
        if (cfg.api_key) headers.Authorization = "Bearer " + cfg.api_key;
        body = JSON.stringify({ model: cfg.model, voice: voiceConfig.voice || cfg.voice, input: text });
      } else if (backend === "custom-rest") {
        url = cfg.url;
        if (cfg.auth_header) {
          const line = String(cfg.auth_header);
          const idx = line.indexOf(":");
          if (idx !== -1) headers[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
        }
        body = String(cfg.body_template || "{\"text\":\"{text}\"}").replace("{text}", text).replace("{voice}", voiceConfig.voice || "").replace("{model}", cfg.model || "").replace("{speed}", String(cfg.speed || 1));
      }
      try {
        const res = await fetchFn(url, { method: "POST", headers: headers, body: body });
        if (!res.ok) return { ok: false, backend: backend, reason: "HTTP " + res.status };
        const buf = new Uint8Array(await res.arrayBuffer());
        return { ok: buf.length > 0, backend: backend, audio: buf, played: true, voice: voiceConfig.voice_id || voiceConfig.reference_id || cfg.voice };
      } catch (e) {
        return { ok: false, backend: backend, reason: String(e.message || e) };
      }
    }
    async function test(voiceConfig) {
      const r = await speak("Dewey voice test.", voiceConfig || {});
      return { ok: !!r.ok, backend: backend, voice: r.voice || "", reason: r.reason || (r.ok ? "passed" : "failed") };
    }
    function stop() { return { ok: true }; }
    return { speak: speak, test: test, stop: stop, recorded: recorded, backend: backend };
  }

  function makeStt(backend, cfg, fetchImpl) {
    cfg = cfg || {};
    const recorded = [];
    async function transcribe(audioBlob, sttConfig) {
      sttConfig = sttConfig || {};
      recorded.push({ backend: backend, bytes: audioBlob && audioBlob.length });
      const started = Date.now();
      if (backend === "browser") {
        if (cfg.unavailable) return { text: "", language: "", backend: backend, ms: 0, reason: "browser speech recognition unavailable" };
        return { text: cfg.transcript || "dewey voice test", language: sttConfig.language || "en", backend: backend, ms: Date.now() - started, notice: "Browser speech recognition uses the browser vendor's speech service." };
      }
      if (backend === "in-browser") {
        if (!cfg.enabled) return { text: "", language: "", backend: backend, ms: 0, reason: "in-browser Whisper is off by default" };
        return { text: cfg.transcript || "dewey voice test", language: "en", backend: backend, ms: Date.now() - started };
      }
      const fetchFn = fetchImpl || cfg.fetch;
      if (!fetchFn) return { text: "", language: "", backend: backend, ms: 0, reason: "network unavailable" };
      let url = cfg.url;
      const headers = {};
      if (backend === "openai-transcriptions" || backend === "local-server") {
        url = (cfg.base_url || "https://api.openai.com/v1").replace(/\/$/, "") + "/audio/transcriptions";
        if (cfg.api_key) headers.Authorization = "Bearer " + cfg.api_key;
      } else if (backend === "custom-rest") {
        url = cfg.url;
        if (cfg.auth_header) {
          const line = String(cfg.auth_header);
          const idx = line.indexOf(":");
          if (idx !== -1) headers[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
        }
      }
      try {
        const res = await fetchFn(url, { method: "POST", headers: headers, body: audioBlob });
        const json = await res.json();
        const field = cfg.text_field || "text";
        return { text: json[field] || json.transcript || "", language: json.language || "", backend: backend, ms: Date.now() - started };
      } catch (e) {
        return { text: "", language: "", backend: backend, ms: Date.now() - started, reason: String(e.message || e) };
      }
    }
    async function test(sttConfig) {
      const clip = cfg.fixture || Hash.utf8("fixture-clip");
      const r = await transcribe(clip, sttConfig || {});
      return { ok: !!(r.text && r.text.length), backend: backend, transcript: r.text, reason: r.reason || (r.text ? "passed" : "empty transcript") };
    }
    return { transcribe: transcribe, test: test, recorded: recorded, backend: backend };
  }

  async function speakWithFallback(opts) {
    const chosen = resolveVoice(opts);
    const order = [chosen.backend].concat(chosen.fallback || []).concat(["system"]);
    const privateText = !!opts.private;
    if (chosen.backend === "muted") return { ok: true, backend: "muted", spokenBy: "muted", audio: null };
    for (let i = 0; i < order.length; i++) {
      const backend = order[i];
      if (privateText && isCloudTts(backend, opts.voiceMeta)) continue;
      const factory = (opts.backends && opts.backends[backend]) || makeTts(backend, (opts.configs && opts.configs[backend]) || {}, opts.fetch);
      const r = await factory.speak(opts.text, chosen);
      if (r.ok) return { ok: true, backend: backend, spokenBy: backend, audio: r.audio, fallback: i > 0 };
    }
    if (privateText) return { ok: false, muted: true, indicator: "Muted: this is private and only cloud voices are set up." };
    return { ok: false, reason: "no voice available" };
  }

  async function transcribePrivate(opts) {
    const backend = opts.backend || "browser";
    if (opts.private && isCloudStt(backend)) {
      const local = opts.localBackend;
      if (!local) return { ok: false, indicator: "Muted: this is private and only cloud voices are set up.", typing: true };
      const stt = (opts.backends && opts.backends[local]) || makeStt(local, (opts.configs && opts.configs[local]) || {}, opts.fetch);
      const r = await stt.transcribe(opts.audio, opts.sttConfig);
      const hits = Secrets.scan(r.text || "");
      if (hits.length) return { ok: false, reason: "secret-intake", hits: hits };
      return { ok: true, result: r };
    }
    const stt = (opts.backends && opts.backends[backend]) || makeStt(backend, (opts.configs && opts.configs[backend]) || {}, opts.fetch);
    const r = await stt.transcribe(opts.audio, opts.sttConfig);
    const hits = Secrets.scan(r.text || "");
    if (hits.length) return { ok: false, reason: "secret-intake", hits: hits };
    return { ok: true, result: r };
  }

  async function saveClip(opts) {
    return Created.saveDeliverable({
      category: "audio",
      filename: opts.filename || "clip.mp3",
      content: opts.bytes || "",
      title: opts.title || "Voice clip",
      run_id: opts.run_id,
      agent: opts.agent,
      private: !!opts.private,
      target: opts.target,
      settings: opts.settings,
      files: opts.files || {},
      media_type: "audio/mpeg",
      summary: opts.private ? "private item" : ("voice backend " + (opts.backend || ""))
    });
  }

  function settingsSafe(settings, voices) {
    return !keysIn(settings) && !keysIn(voices) && JSON.stringify(settings || {}).indexOf("{{secret:") !== -1 || JSON.stringify((settings || {}).voice || {}).indexOf("api_key") === -1;
  }

  return {
    resolveVoice: resolveVoice,
    makeTts: makeTts,
    makeStt: makeStt,
    speakWithFallback: speakWithFallback,
    transcribePrivate: transcribePrivate,
    saveClip: saveClip,
    isCloudTts: isCloudTts,
    isCloudStt: isCloudStt,
    settingsSafe: settingsSafe,
    LOCAL_TTS: LOCAL_TTS,
    LOCAL_STT: LOCAL_STT
  };
});
