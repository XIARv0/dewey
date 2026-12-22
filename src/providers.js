(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyProviders = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  const PRESETS = {
    openai: { id: "openai", kind: "cloud", style: "openai", base: "https://api.openai.com/v1", host: "api.openai.com" },
    anthropic: { id: "anthropic", kind: "cloud", style: "anthropic", base: "https://api.anthropic.com/v1", host: "api.anthropic.com" },
    xai: { id: "xai", kind: "cloud", style: "openai", base: "https://api.x.ai/v1", host: "api.x.ai" },
    gemini: { id: "gemini", kind: "cloud", style: "gemini", base: "https://generatively.googleapis.com/v1beta", host: "generatively.googleapis.com" },
    openrouter: { id: "openrouter", kind: "cloud", style: "openai", base: "https://openrouter.ai/api/v1", host: "openrouter.ai" },
    nvidia: { id: "nvidia", kind: "cloud", style: "openai", base: "https://integrate.api.nvidia.com/v1", host: "integrate.api.nvidia.com", secretName: "NVIDIA_API_KEY", label: "NVIDIA NIM (cloud API)" },
    "nim-local": { id: "nim-local", kind: "local", style: "openai", base: "http://127.0.0.1:8000/v1", host: "127.0.0.1", label: "NVIDIA NIM (container on this PC)" },
    ollama: { id: "ollama", kind: "local", style: "openai", base: "http://127.0.0.1:11434/v1", host: "127.0.0.1" },
    lmstudio: { id: "lmstudio", kind: "local", style: "openai", base: "http://127.0.0.1:1234/v1", host: "127.0.0.1" },
    llamacpp: { id: "llamacpp", kind: "local", style: "openai", base: "http://127.0.0.1:8080/v1", host: "127.0.0.1" },
    vllm: { id: "vllm", kind: "local", style: "openai", base: "http://127.0.0.1:8000/v1", host: "127.0.0.1" },
    webllm: { id: "webllm", kind: "browser", style: "browser", base: "", host: "" },
    transformersjs: { id: "transformersjs", kind: "browser", style: "browser", base: "", host: "" },
    "jev-cloud": { id: "jev-cloud", kind: "cloud", style: "systemone", base: "https://api.typesafe.ai/v1", host: "api.typesafe.ai" },
    "laya-local": { id: "laya-local", kind: "local", style: "systemone", base: "http://127.0.0.1:8766/v1", host: "127.0.0.1" },
    "vegaml-local": { id: "vegaml-local", kind: "local", style: "vegaml", base: "http://127.0.0.1:8777", host: "127.0.0.1" },
    "laya-browser": { id: "laya-browser", kind: "browser", style: "onnx", base: "", host: "" }
  };

  function ChatProvider(cfg, fetchImpl) {
    this.id = cfg.id;
    this.kind = cfg.kind;
    this.cfg = cfg;
    this.fetch = fetchImpl || (typeof fetch !== "undefined" ? fetch : null);
    this.recorded = [];
  }
  ChatProvider.prototype.listModels = async function () { return this.cfg.models || []; };
  ChatProvider.prototype.chat = async function (req) {
    this.recorded.push({ type: "chat", req: req });
    if (this.cfg.mockChat) return this.cfg.mockChat(req);
    if (this.kind === "browser") throw new Error(this.id + " is not enabled or its model is not downloaded.");
    if (!this.fetch) throw new Error("fetch is not available");
    const url = this.cfg.base.replace(/\/$/, "") + (this.cfg.style === "anthropic" ? "/messages" : "/chat/completions");
    const headers = { "Content-Type": "application/json" };
    if (this.cfg.apiKey && this.cfg.apiKey.indexOf("{{secret:") !== 0) headers.Authorization = "Bearer " + this.cfg.apiKey;
    const body = this.cfg.style === "anthropic"
      ? { model: req.model, messages: req.messages, max_tokens: req.maxTokens || 256 }
      : { model: req.model, messages: req.messages, temperature: req.temperature || 0.2 };
    const res = await this.fetch(url, { method: "POST", headers: headers, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(this.id + " connection failed: HTTP " + res.status);
    const json = await res.json();
    const text = this.cfg.style === "anthropic"
      ? (((json.content || [])[0] || {}).text || "")
      : ((((json.choices || [])[0] || {}).message || {}).content || "");
    const usage = json.usage ? { in: json.usage.prompt_tokens || json.usage.input_tokens, out: json.usage.completion_tokens || json.usage.output_tokens } : null;
    return { text: text, usage: usage };
  };
  ChatProvider.prototype.test = async function () {
    try {
      if (this.kind === "browser") return { ok: false, detail: this.id + " is optional and off until the owner enables and downloads a model." };
      const r = await this.chat({ model: this.cfg.model || "test", messages: [{ role: "user", content: "Reply with OK" }], maxTokens: 8 });
      return { ok: true, detail: (r.text || "").slice(0, 80) };
    } catch (e) {
      return { ok: false, detail: e.message };
    }
  };

  function DecisionProvider(cfg, fetchImpl) {
    this.id = cfg.id;
    this.kind = cfg.kind;
    this.family = cfg.family || "typed-decision";
    this.cfg = cfg;
    this.fetch = fetchImpl || (typeof fetch !== "undefined" ? fetch : null);
    this.recorded = [];
    this.trainable = cfg.trainable || "none";
    this.configured = cfg.configured !== false;
  }
  DecisionProvider.prototype.capabilities = function () {
    return { choice: true, score: true, boolean: true, maxOptions: 50, maxStateTokens: 2000 };
  };
  DecisionProvider.prototype.decide = async function (req) {
    this.recorded.push({ type: "decide", req: req });
    if (this.cfg.mockDecide) return this.cfg.mockDecide(req);
    if (this.kind === "browser") throw new Error(this.id + " in-browser model is not available on this device.");
    if (!this.fetch) throw new Error("fetch is not available");
    if (this.cfg.style === "vegaml") {
      const res = await this.fetch(this.cfg.base.replace(/\/$/, "") + "/v1/decide", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req)
      });
      if (!res.ok) throw new Error(this.id + " decide failed: HTTP " + res.status);
      return res.json();
    }
    const res = await this.fetch(this.cfg.base.replace(/\/$/, "") + "/systemone", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req)
    });
    if (!res.ok) throw new Error(this.id + " decide failed: HTTP " + res.status);
    return res.json();
  };
  DecisionProvider.prototype.test = async function () {
    try {
      if (this.kind === "browser") return { ok: false, detail: this.id + " is offered only where the device can run the ONNX model." };
      const req = {
        question_id: "risk_gate", type: "choice",
        options: [{ id: "proceed" }, { id: "refuse" }],
        state: { request: "connection test" }, privacy: "normal"
      };
      const ans = await this.decide(req);
      return { ok: true, detail: JSON.stringify(ans).slice(0, 120) };
    } catch (e) {
      return { ok: false, detail: e.message };
    }
  };

  function EmbedProvider(cfg, fetchImpl) {
    this.id = cfg.id;
    this.kind = cfg.kind;
    this.cfg = cfg;
    this.fetch = fetchImpl || (typeof fetch !== "undefined" ? fetch : null);
    this.recorded = [];
  }
  EmbedProvider.prototype.modelId = function () { return this.cfg.modelId || (this.id + ":" + (this.cfg.model || "default")); };
  EmbedProvider.prototype.dims = async function () { return this.cfg.dims || 4; };
  EmbedProvider.prototype.embed = async function (texts) {
    this.recorded.push({ type: "embed", texts: texts });
    if (this.cfg.mockEmbed) return this.cfg.mockEmbed(texts);
    if (this.kind === "browser") throw new Error(this.id + " embedding model is not downloaded.");
    throw new Error(this.id + " embedding endpoint is not reachable.");
  };
  EmbedProvider.prototype.test = async function () {
    try {
      const v = await this.embed(["dewey"]);
      return { ok: true, detail: "dims " + (v[0] && v[0].length) };
    } catch (e) { return { ok: false, detail: e.message }; }
  };


  // Describe an OpenAI-style call without sending it. keyRef is the real key (browser direct)
  // or a {{secret:NAME}} placeholder (Mode B proxy fills it in on the server).
  function describeCall(cfg, kind, payload, keyRef) {
    const base = String(cfg.base || "").replace(/\/$/, "");
    const headers = { "Content-Type": "application/json" };
    if (keyRef) headers.Authorization = "Bearer " + keyRef;
    if (kind === "models") return { url: base + "/models", method: "GET", headers: headers, body: "" };
    const p = payload || {};
    const body = { model: p.model, messages: p.messages || [], temperature: p.temperature == null ? 0.2 : p.temperature, stream: false };
    if (p.maxTokens) body.max_tokens = p.maxTokens;
    return { url: base + "/chat/completions", method: "POST", headers: headers, body: JSON.stringify(body) };
  }

  function parseModelList(json) {
    const rows = (json && json.data) || [];
    return rows.map(function (m) { return m && m.id; }).filter(Boolean).sort();
  }

  function parseChatReply(json) {
    const choice = ((json && json.choices) || [])[0] || {};
    const text = (choice.message && choice.message.content) || "";
    const u = json && json.usage;
    return { text: text, usage: u ? { in: u.prompt_tokens, out: u.completion_tokens } : null };
  }

  function makeChat(id, extra, fetchImpl) {
    const p = Object.assign({}, PRESETS[id] || { id: id, kind: "cloud", style: "openai", base: "" }, extra || {});
    return new ChatProvider(p, fetchImpl);
  }
  function makeDecision(id, extra, fetchImpl) {
    const p = Object.assign({}, PRESETS[id] || { id: id, kind: "local", style: "systemone" }, extra || {});
    return new DecisionProvider(p, fetchImpl);
  }

  return {
    PRESETS: PRESETS,
    describeCall: describeCall,
    parseModelList: parseModelList,
    parseChatReply: parseChatReply,
    ChatProvider: ChatProvider,
    DecisionProvider: DecisionProvider,
    EmbedProvider: EmbedProvider,
    makeChat: makeChat,
    makeDecision: makeDecision
  };
});
