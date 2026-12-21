(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyDecisions = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const QUESTIONS = {
    meta_route: { type: "choice", options: ["decision_only", "decision_then_worker", "worker_only"] },
    business_scope: { type: "choice", options: ["shared"] },
    route_skill: { type: "choice", options: ["none"] },
    retrieval_mode: { type: "choice", options: ["bm25", "vector", "hybrid", "contract", "none"] },
    model_tier: { type: "choice", options: ["fast", "frontier", "local"] },
    risk_gate: { type: "choice", options: ["proceed", "draft_only", "ask_owner", "refuse"] },
    delegate_to: { type: "choice", options: ["self"] },
    next_stage: { type: "choice", options: ["repeat_stage", "stop_for_owner"] },
    output_verdict: { type: "choice", options: ["accept", "fix", "ask_owner"] }
  };

  function optionIds(options) {
    return (options || []).map(function (o) { return typeof o === "string" ? o : o.id; });
  }

  function sumProbs(probs) {
    return Object.keys(probs || {}).reduce(function (s, k) { return s + Number(probs[k]); }, 0);
  }

  function validateResult(result, options) {
    const ids = optionIds(options);
    if (!result || typeof result !== "object") return { ok: false, error: "invalid result" };
    if (ids.indexOf(result.answer) === -1) return { ok: false, error: "answer names an unlisted option" };
    const probs = result.probabilities || {};
    const keys = Object.keys(probs);
    if (keys.some(function (k) { return ids.indexOf(k) === -1; })) return { ok: false, error: "probabilities name unlisted options" };
    const sum = sumProbs(probs);
    if (Math.abs(sum - 1) > 0.02) return { ok: false, error: "probabilities do not sum to 1" };
    const conf = result.confidence;
    if (typeof conf !== "number" || conf < 0 || conf > 1) return { ok: false, error: "confidence outside [0, 1]" };
    return { ok: true };
  }

  function validateGenerativeJson(text, options) {
    let obj;
    try { obj = JSON.parse(text); } catch (e) { return { ok: false, error: "invalid JSON" }; }
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return { ok: false, error: "invalid JSON" };
    const allowed = { question: 1, answer: 1, probabilities: 1, confidence: 1, reason: 1 };
    const extra = Object.keys(obj).filter(function (k) { return !allowed[k]; });
    if (extra.length) return { ok: false, error: "extra keys" };
    if (!obj.question || !obj.answer || !obj.probabilities || typeof obj.confidence !== "number") {
      return { ok: false, error: "missing required fields" };
    }
    return validateResult(obj, options);
  }

  function bandFor(confidence, policy) {
    const act = (policy && policy.bands && policy.bands.act) || 0.8;
    const ask = (policy && policy.bands && policy.bands.ask) || 0.5;
    if (confidence >= act) return "act";
    if (confidence >= ask) return "ask";
    return "escalate";
  }

  function applyVegamlFlags(result) {
    const flags = result.flags || {};
    const set = flags.prediction_set || [];
    if (flags.unbound || flags.abstain || set.length > 1) {
      result.band = "ask";
      result.reason = (result.reason || "") + " VegaML flag forced ask.";
    }
    return result;
  }

  function applyRiskOverride(questionId, answer, skill) {
    if (questionId === "risk_gate" && skill && skill.risk_tier === "high" && answer === "proceed") {
      return "ask_owner";
    }
    return answer;
  }

  function rulesAnswer(questionId, state, options) {
    const ids = optionIds(options);
    let answer = ids[0];
    if (questionId === "meta_route") {
      const req = String((state && state.request) || "").toLowerCase();
      answer = /\b(tag|sort|classify)\b/.test(req) ? "decision_only" : "decision_then_worker";
    } else if (questionId === "route_skill") {
      answer = ids.indexOf("none") !== -1 ? "none" : ids[0];
      const req = String((state && state.request) || "").toLowerCase();
      (state && state.skill_summaries || []).forEach(function (s) {
        if (req.indexOf(String(s.name).toLowerCase()) !== -1 || req.indexOf(String(s.description || "").toLowerCase().split(" ")[0]) !== -1) {
          if (ids.indexOf(s.name) !== -1) answer = s.name;
        }
      });
    } else if (questionId === "retrieval_mode") {
      answer = state && state.has_inputs ? "contract" : (state && state.vectors_usable ? "hybrid" : "bm25");
    } else if (questionId === "model_tier") {
      answer = (state && state.skill_tier) || "fast";
    } else if (questionId === "risk_gate") {
      const tier = (state && state.risk_tier) || "low";
      answer = tier === "high" ? "ask_owner" : tier === "medium" ? "draft_only" : "proceed";
    } else if (questionId === "business_scope") {
      answer = (state && state.business) || "shared";
    } else if (questionId === "next_stage") {
      answer = (state && state.next_stage) || ids[0];
    } else if (questionId === "output_verdict") {
      answer = state && state.gate_passed ? "accept" : "ask_owner";
    } else if (questionId === "delegate_to") {
      answer = "self";
    }
    if (ids.indexOf(answer) === -1) answer = ids[0];
    const probs = {};
    ids.forEach(function (id) { probs[id] = id === answer ? 1 : 0; });
    return {
      backend: "rules",
      model_id: "rules",
      answer: answer,
      probabilities: probs,
      confidence: null,
      confidence_raw: null,
      calibrated_by: null,
      flags: { abstain: false, unbound: false, prediction_set: [answer] },
      readout: "rules",
      band: "act",
      fallback_chain: []
    };
  }

  function normalize(raw, backend, options) {
    const ids = optionIds(options);
    const answer = raw.answer || raw.choice || raw.label;
    let probs = raw.probabilities || raw.probs || {};
    if (!Object.keys(probs).length && answer) {
      ids.forEach(function (id) { probs[id] = id === answer ? (raw.confidence || 1) : 0; });
      const rest = 1 - (probs[answer] || 0);
      const others = ids.filter(function (id) { return id !== answer; });
      others.forEach(function (id) { probs[id] = others.length ? rest / others.length : 0; });
    }
    const confidence = typeof raw.confidence === "number" ? raw.confidence : (probs[answer] || 0);
    return {
      backend: backend,
      model_id: raw.model_id || backend,
      answer: answer,
      probabilities: probs,
      confidence: confidence,
      confidence_raw: raw.confidence_raw != null ? raw.confidence_raw : confidence,
      calibrated_by: raw.calibrated_by || null,
      flags: raw.flags || { abstain: !!raw.abstain, unbound: !!raw.unbound, prediction_set: raw.prediction_set || [answer] },
      readout: raw.readout || "engine",
      latency_ms: raw.latency_ms || 0
    };
  }

  async function decide(req, ctx) {
    ctx = ctx || {};
    const policy = ctx.policy || { bands: { act: 0.8, ask: 0.5 } };
    const chain = [];
    const backends = ctx.backends || [];
    const privacy = req.privacy || "normal";
    for (let i = 0; i < backends.length; i++) {
      const b = backends[i];
      if (!b || b.configured === false) { chain.push({ backend: b && b.id, reason: "not configured" }); continue; }
      if (privacy === "private" && b.kind === "cloud") { chain.push({ backend: b.id, reason: "private request skips cloud" }); continue; }
      if (ctx.offline && b.kind === "cloud") { chain.push({ backend: b.id, reason: "offline" }); continue; }
      try {
        if (b.test) {
          const t = await b.test();
          if (!t.ok) { chain.push({ backend: b.id, reason: t.detail || "test failed" }); continue; }
        }
        let raw;
        let tries = 0;
        let lastErr = "";
        while (tries < 2) {
          tries++;
          raw = await b.decide(req);
          if (b.family === "generative-json") {
            const text = typeof raw === "string" ? raw : (raw && raw.text) || JSON.stringify(raw);
            const v = validateGenerativeJson(text, req.options);
            if (!v.ok) { lastErr = v.error; raw = null; continue; }
            raw = JSON.parse(text);
          }
          const norm = normalize(raw, b.id, req.options);
          const v2 = validateResult(norm, req.options);
          if (!v2.ok) { lastErr = v2.error; raw = null; continue; }
          raw = norm;
          break;
        }
        if (!raw) { chain.push({ backend: b.id, reason: lastErr || "invalid answer" }); continue; }
        raw.fallback_chain = chain.slice();
        raw.band = raw.confidence == null ? "act" : bandFor(raw.confidence, policy);
        applyVegamlFlags(raw);
        raw.answer = applyRiskOverride(req.question_id, raw.answer, ctx.skill);
        if (req.question_id === "risk_gate" && ctx.skill && ctx.skill.risk_tier === "high" && raw.answer === "proceed") {
          raw.answer = "ask_owner";
        }
        return raw;
      } catch (e) {
        chain.push({ backend: b.id, reason: e.message });
      }
    }
    const ruled = rulesAnswer(req.question_id, req.state, req.options);
    ruled.fallback_chain = chain;
    ruled.answer = applyRiskOverride(req.question_id, ruled.answer, ctx.skill);
    if (req.question_id === "risk_gate" && ctx.skill && ctx.skill.risk_tier === "high") ruled.answer = "ask_owner";
    return ruled;
  }

  return {
    QUESTIONS: QUESTIONS,
    validateResult: validateResult,
    validateGenerativeJson: validateGenerativeJson,
    bandFor: bandFor,
    applyVegamlFlags: applyVegamlFlags,
    applyRiskOverride: applyRiskOverride,
    rulesAnswer: rulesAnswer,
    normalize: normalize,
    decide: decide,
    optionIds: optionIds
  };
});
