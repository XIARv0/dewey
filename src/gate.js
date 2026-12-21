(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyGate = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  const Secrets = (typeof module === "object" && module.exports) ? require("./secrets") : root.DeweySecrets;

  function words(text) {
    return String(text || "").trim().split(/\s+/).filter(Boolean);
  }

  function validateSchema(value, schema) {
    if (!schema) return true;
    if (schema.type === "object") {
      if (!value || typeof value !== "object" || Array.isArray(value)) return false;
      const req = schema.required || [];
      for (let i = 0; i < req.length; i++) if (!(req[i] in value)) return false;
      const props = schema.properties || {};
      const keys = Object.keys(props);
      for (let i = 0; i < keys.length; i++) {
        if (keys[i] in value && !validateSchema(value[keys[i]], props[keys[i]])) return false;
      }
      return true;
    }
    if (schema.type === "array") {
      if (!Array.isArray(value)) return false;
      return value.every(function (v) { return validateSchema(v, schema.items || {}); });
    }
    if (schema.type === "string" && typeof value !== "string") return false;
    if (schema.type === "number" && typeof value !== "number") return false;
    if (schema.enum && schema.enum.indexOf(value) === -1) return false;
    if (schema.minLength != null && String(value).length < schema.minLength) return false;
    if (schema.maxLength != null && String(value).length > schema.maxLength) return false;
    if (schema.pattern && !(new RegExp(schema.pattern).test(String(value)))) return false;
    return true;
  }

  function runCheck(check, output, ctx) {
    const text = String(output || "");
    if (check.type === "min_words") return words(text).length >= check.value;
    if (check.type === "max_words") return words(text).length <= check.value;
    if (check.type === "max_chars") return text.length <= check.value;
    if (check.type === "must_match") return new RegExp(check.pattern).test(text);
    if (check.type === "must_not_match") return !(new RegExp(check.pattern).test(text));
    if (check.type === "banned_words") return !(check.list || []).some(function (w) { return text.toLowerCase().indexOf(String(w).toLowerCase()) !== -1; });
    if (check.type === "required_sections") return (check.list || []).every(function (s) { return text.indexOf(s) !== -1; });
    if (check.type === "links_resolve") {
      const links = text.match(/\[[^\]]*\]\(([^)]+)\)/g) || [];
      return links.every(function (raw) {
        const href = raw.replace(/^.*\(/, "").replace(/\)$/, "");
        if (/^https?:\/\//i.test(href)) {
          try { new URL(href); return true; } catch (e) { return false; }
        }
        return !ctx || !ctx.files || ctx.files[href] != null || href.startsWith("#");
      });
    }
    if (check.type === "json_schema") {
      try { return validateSchema(JSON.parse(text), check.schema); } catch (e) { return false; }
    }
    if (check.type === "no_secrets") return Secrets.scan(text).length === 0;
    if (check.type === "fence_clean") {
      const terms = (ctx && ctx.fenced_terms) || [];
      return !terms.some(function (t) { return text.toLowerCase().indexOf(String(t).toLowerCase()) !== -1; });
    }
    return false;
  }

  function runGate(cases, output, ctx) {
    const results = [];
    let pass = true;
    (cases || []).forEach(function (c) {
      (c.checks || []).forEach(function (check) {
        const ok = runCheck(check, output, ctx);
        results.push({ case: c.id, type: check.type, ok: ok });
        if (!ok) pass = false;
      });
    });
    return { deterministic: pass ? "pass" : "fail", results: results };
  }

  function judgeAllowed(workerModel, judgeModel) {
    return workerModel && judgeModel && workerModel !== judgeModel;
  }

  function judgeTrusted(calibrationLines) {
    const lines = (calibrationLines || []).filter(Boolean);
    if (lines.length < 10) return { trusted: false, reason: "fewer than 10 owner grades" };
    let agree = 0;
    lines.forEach(function (line) {
      const m = String(line).match(/owner (\w+), judge (\w+)/);
      if (m && m[1] === m[2]) agree++;
    });
    const rate = agree / lines.length;
    return { trusted: rate >= 0.8, reason: rate >= 0.8 ? "calibrated" : "below 80% agreement", rate: rate };
  }

  return { runGate: runGate, runCheck: runCheck, judgeAllowed: judgeAllowed, judgeTrusted: judgeTrusted };
});
