(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweySecrets = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const NAME_RE = /^[A-Z][A-Z0-9_]{1,63}$/;

  function parseEnv(text) {
    const src = String(text || "");
    const nl = src.indexOf("\r\n") !== -1 ? "\r\n" : "\n";
    const lines = src.split(/\r?\n/);
    const values = {};
    const settings = {};
    const order = [];
    let pending = null;
    lines.forEach(function (line) {
      const trimmed = line.trim();
      if (!trimmed) return;
      if (trimmed.startsWith("# dewey:")) {
        pending = parseDeweyComment(trimmed.slice(8));
        return;
      }
      if (trimmed.startsWith("#")) return;
      let body = trimmed;
      if (body.startsWith("export ")) body = body.slice(7).trim();
      const eq = body.indexOf("=");
      if (eq < 1) return;
      const name = body.slice(0, eq).trim();
      if (!NAME_RE.test(name)) return;
      let value = body.slice(eq + 1);
      value = unquote(value);
      values[name] = value;
      if (pending) settings[name] = pending;
      pending = null;
      if (order.indexOf(name) === -1) order.push(name);
    });
    return { values: values, settings: settings, order: order, newline: nl, raw: src };
  }

  function parseDeweyComment(text) {
    const out = { scope: "global", allow: [], ask: "first", allow_shared_fallback: false, label: "" };
    String(text).split(";").forEach(function (part) {
      const kv = part.split("=");
      if (kv.length < 2) return;
      const k = kv[0].trim();
      const v = kv.slice(1).join("=").trim();
      if (k === "scope") out.scope = v;
      else if (k === "allow") out.allow = v.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
      else if (k === "ask") out.ask = v;
      else if (k === "allow_shared_fallback") out.allow_shared_fallback = v === "true";
      else if (k === "label") out.label = v;
    });
    return out;
  }

  function unquote(value) {
    let v = String(value);
    if (v.startsWith("'") && v.endsWith("'") && v.length >= 2) return v.slice(1, -1);
    if (v.startsWith('"') && v.endsWith('"') && v.length >= 2) {
      return v.slice(1, -1).replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    }
    const hash = v.search(/\s#/);
    if (hash !== -1) v = v.slice(0, hash);
    return v.replace(/\s+$/, "");
  }

  function serializeEnv(parsed) {
    const nl = parsed.newline || "\n";
    const lines = [];
    parsed.order.forEach(function (name) {
      const st = parsed.settings[name];
      if (st) {
        const bits = [];
        if (st.label) bits.push("label=" + st.label);
        bits.push("scope=" + (st.scope || "global"));
        if (st.allow && st.allow.length) bits.push("allow=" + st.allow.join(","));
        bits.push("ask=" + (st.ask || "first"));
        if (st.allow_shared_fallback) bits.push("allow_shared_fallback=true");
        lines.push("# dewey: " + bits.join("; "));
      }
      const val = parsed.values[name] == null ? "" : String(parsed.values[name]);
      const needsQuote = /[\s#"']/.test(val);
      lines.push(name + "=" + (needsQuote ? JSON.stringify(val) : val));
    });
    return lines.join(nl) + (lines.length ? nl : "");
  }

  function shannon(s) {
    const freq = {};
    for (let i = 0; i < s.length; i++) freq[s[i]] = (freq[s[i]] || 0) + 1;
    let h = 0;
    Object.keys(freq).forEach(function (k) {
      const p = freq[k] / s.length;
      h -= p * Math.log2(p);
    });
    return h;
  }

  const BUILTIN = [
    { id: "private-key", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
    { id: "aws", re: /\bAKIA[0-9A-Z]{16}\b/ },
    { id: "sk", re: /\bsk-[A-Za-z0-9_\-]{20,}\b/ },
    { id: "xai", re: /\bxai-[A-Za-z0-9_\-]{16,}\b/ },
    { id: "nvidia", re: /\bnvapi-[A-Za-z0-9_\-]{20,}\b/ },
    { id: "ghp", re: /\bghp_[A-Za-z0-9]{20,}\b/ },
    { id: "github_pat", re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
    { id: "aiza", re: /\bAIza[A-Za-z0-9_\-]{20,}\b/ },
    { id: "bearer", re: /\bBearer\s+[A-Za-z0-9._\-]{16,}\b/ },
    { id: "auth-header", re: /Authorization:\s*\S+/i },
    { id: "assign", re: /\b(password|passwd|api_key|token)\s*[:=]\s*\S+/i },
    { id: "url-cred", re: /[a-z][a-z0-9+.-]*:\/\/[^/\s:]+:[^/\s]+@/i }
  ];

  function scan(text, extraPatterns) {
    const src = String(text || "");
    const hits = [];
    const lines = src.split(/\r?\n/);
    lines.forEach(function (line, idx) {
      if (/^[0-9a-f]{64}  \d+  /.test(line)) return;
      BUILTIN.forEach(function (p) {
        const m = line.match(p.re);
        if (m) hits.push({ line: idx + 1, id: p.id, match: m[0], masked: mask(m[0]) });
      });
      (extraPatterns || []).forEach(function (pat, i) {
        try {
          const re = new RegExp(pat);
          const m = line.match(re);
          if (m) hits.push({ line: idx + 1, id: "owner-" + i, match: m[0], masked: mask(m[0]) });
        } catch (e) {}
      });
      const tokens = line.match(/[A-Za-z0-9+/=_-]{32,}/g) || [];
      tokens.forEach(function (tok) {
        if (/^[0-9a-f]{64}$/i.test(tok)) return;
        if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tok)) return;
        if (shannon(tok) >= 4.0) hits.push({ line: idx + 1, id: "entropy", match: tok, masked: mask(tok) });
      });
    });
    return hits;
  }

  function mask(s) {
    const t = String(s);
    if (t.length <= 8) return "****";
    return t.slice(0, 3) + "…" + t.slice(-2);
  }

  function placeholdersOnly(text) {
    return String(text || "").replace(/\{\{secret:[A-Z][A-Z0-9_]{1,63}\}\}/g, "");
  }

  function scrub(text, valuesByName) {
    let out = String(text || "");
    Object.keys(valuesByName || {}).forEach(function (name) {
      const val = valuesByName[name];
      if (!val) return;
      const forms = [val, encodeURIComponent(val)];
      try { forms.push(btoa(val)); } catch (e) {
        if (typeof Buffer !== "undefined") forms.push(Buffer.from(val, "utf8").toString("base64"));
      }
      forms.forEach(function (f) {
        if (f) out = out.split(f).join("[[secret:" + name + "]]");
      });
    });
    return out;
  }

  function resolveBusinessSecret(slot, business, env, bindings) {
    const values = env.values || {};
    const settings = env.settings || {};
    if (bindings && bindings.secrets && bindings.secrets[slot] && values[bindings.secrets[slot]] != null) {
      const actual = bindings.secrets[slot];
      const st = settings[actual] || {};
      if (st.scope && st.scope.indexOf("business:") === 0 && business && st.scope !== "business:" + business) {
        return { ok: false, reason: "cross-business", name: actual };
      }
      return { ok: true, name: actual, value: values[actual] };
    }
    if (business) {
      const conv = "BIZ_" + business.toUpperCase().replace(/-/g, "_") + "__" + slot;
      if (values[conv] != null) return { ok: true, name: conv, value: values[conv] };
    }
    const shared = (bindings && bindings.shared_slots || []).indexOf(slot) !== -1;
    const st = settings[slot] || {};
    if (values[slot] != null && (shared || st.allow_shared_fallback)) {
      if (st.scope && st.scope.indexOf("business:") === 0 && business && st.scope !== "business:" + business) {
        return { ok: false, reason: "cross-business", name: slot };
      }
      return { ok: true, name: slot, value: values[slot] };
    }
    if (business) return { ok: false, reason: "missing", message: "No " + slot + " is set for business " + business };
    if (values[slot] != null) return { ok: true, name: slot, value: values[slot] };
    return { ok: false, reason: "missing", message: "No " + slot + " is set" };
  }

  return {
    parseEnv: parseEnv,
    serializeEnv: serializeEnv,
    scan: scan,
    scrub: scrub,
    mask: mask,
    NAME_RE: NAME_RE,
    resolveBusinessSecret: resolveBusinessSecret,
    placeholdersOnly: placeholdersOnly
  };
});
