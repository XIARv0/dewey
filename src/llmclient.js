(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyLLM = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  const isNode = typeof module === "object" && module.exports;
  const Providers = isNode ? require("./providers") : root.DeweyProviders;
  const Secrets = isNode ? require("./secrets") : root.DeweySecrets;

  function entryFor(settings, id) {
    const list = (settings && settings.providers) || [];
    for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  // Providers the owner saved that can answer a chat (OpenAI-style API).
  function chatProviders(settings) {
    return ((settings && settings.providers) || []).filter(function (p) {
      const preset = Providers.PRESETS[p.id];
      return preset && preset.style === "openai";
    }).map(function (p) {
      const preset = Providers.PRESETS[p.id];
      return { id: p.id, kind: preset.kind, model: p.model || "", secret: p.secret || preset.secretName || "", label: preset.label || p.id };
    });
  }

  // ctx: { modeB, token, fetch, settings, env: {values}, origin }
  // kind: "models" or "chat". payload: { model, messages, temperature, maxTokens, private }
  async function call(ctx, providerId, kind, payload) {
    const preset = Providers.PRESETS[providerId];
    if (!preset || preset.style !== "openai") throw new Error(providerId + " is not an OpenAI-style provider.");
    const entry = entryFor(ctx.settings, providerId) || {};
    const p = Object.assign({}, payload || {});
    if (p.private && preset.kind === "cloud") throw new Error("This is private, and " + providerId + " is a cloud service. Use a provider on this PC, or turn off private.");
    const text = JSON.stringify(p.messages || []);
    if (Secrets.scan(text).length) throw new Error("Stopped: the text looks like it contains a key or password.");
    const secretName = entry.secret || preset.secretName || "";
    const values = (ctx.env && ctx.env.values) || {};
    if (preset.kind === "cloud" && (!secretName || !values[secretName])) {
      throw new Error(providerId + " is not configured. Add the key " + (secretName || "(name it in Settings)") + " on the Secrets screen.");
    }
    if (kind === "chat") {
      p.model = p.model || entry.model;
      if (!p.model) throw new Error("Pick a model for " + providerId + " in Settings (use Test connection to list them).");
    }
    const useProxy = !!ctx.modeB && preset.kind === "cloud";
    let keyRef = "";
    if (secretName && values[secretName]) keyRef = useProxy ? "{{secret:" + secretName + "}}" : values[secretName];
    const spec = Providers.describeCall(preset, kind, p, keyRef);
    const doFetch = ctx.fetch || (typeof fetch !== "undefined" ? fetch : null);
    if (!doFetch) throw new Error("fetch is not available");
    let res;
    try {
    if (useProxy) {
      res = await doFetch((ctx.origin || "") + "/api/proxy", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Dewey-Token": ctx.token || "" },
        body: JSON.stringify({ url: spec.url, method: spec.method, headers: spec.headers, body: spec.body, private: !!p.private })
      });
    } else {
      res = await doFetch(spec.url, { method: spec.method, headers: spec.headers, body: spec.method === "GET" ? undefined : spec.body });
    }
    } catch (e) {
      if (e && e.name === "TypeError") throw new Error("Could not reach " + providerId + ". If Dewey is open as a plain file, the browser may block this call. Run Dewey with python runtime/os.py (Mode B) and try again.");
      throw e;
    }
    const raw = await res.text();
    if (!res.ok) {
      let msg = raw.slice(0, 160).replace(/nvapi-[A-Za-z0-9_\-]+/g, "[key]");
      if (res.status === 401 || res.status === 403) msg = "the key was refused (" + res.status + "). Check the key on the Secrets screen.";
      throw new Error(providerId + " HTTP " + res.status + ": " + msg);
    }
    let json;
    try { json = JSON.parse(raw); } catch (e) { throw new Error(providerId + " returned something that is not JSON."); }
    return kind === "models" ? { models: Providers.parseModelList(json) } : Providers.parseChatReply(json);
  }

  return { entryFor: entryFor, chatProviders: chatProviders, call: call };
});
