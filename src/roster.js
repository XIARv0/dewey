(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyRoster = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  const Front = (typeof module === "object" && module.exports) ? require("./frontmatter") : root.DeweyFrontmatter;
  const Acl = (typeof module === "object" && module.exports) ? require("./acl") : root.DeweyAcl;
  const Secrets = (typeof module === "object" && module.exports) ? require("./secrets") : root.DeweySecrets;
  const Fences = (typeof module === "object" && module.exports) ? require("./fences") : root.DeweyFences;
  const Privacy = (typeof module === "object" && module.exports) ? require("./privacy") : root.DeweyPrivacy;
  const Decisions = (typeof module === "object" && module.exports) ? require("./decisions") : root.DeweyDecisions;
  const Hash = (typeof module === "object" && module.exports) ? require("./hash") : root.DeweyHash;

  const AGENT_FIELDS = ["id", "name", "role", "avatar", "color", "llm", "decision_model", "voice", "skills", "created_categories", "can_see_private", "business_scope", "delegates_to", "version"];
  const TEAM_FIELDS = ["id", "name", "kind", "chief", "agents", "sub_teams", "businesses", "shared_allowed", "max_depth", "budget", "version"];

  function parseAgent(text) {
    const p = Front.split(text);
    return { frontmatter: p.frontmatter, body: p.body, raw: p.raw, text: text };
  }

  function parseTeam(text) {
    const p = Front.split(text);
    return { frontmatter: p.frontmatter, body: p.body, raw: p.raw, text: text };
  }

  function yamlLines(fields, record) {
    const fm = record.frontmatter || {};
    const lines = ["---"];
    fields.forEach(function (k) {
      if (fm[k] == null && record.unknown && record.unknown[k] == null) return;
      const v = fm[k];
      if (v && typeof v === "object" && !Array.isArray(v)) {
        lines.push(k + ":");
        Object.keys(v).forEach(function (ik) { lines.push("  " + ik + ": " + JSON.stringify(v[ik]).replace(/^"|"$/g, "")); });
      } else if (Array.isArray(v)) {
        lines.push(k + ": [" + v.join(", ") + "]");
      } else {
        lines.push(k + ": " + v);
      }
    });
    Object.keys(fm).forEach(function (k) {
      if (fields.indexOf(k) === -1) lines.push(k + ": " + fm[k]);
    });
    lines.push("---");
    return lines;
  }

  function serializeAgent(agent) {
    return yamlLines(AGENT_FIELDS, agent).join("\n") + "\n" + (agent.body || "");
  }

  function serializeTeam(team) {
    return yamlLines(TEAM_FIELDS, team).join("\n") + "\n" + (team.body || "");
  }

  function buildAgentFile(fields, body) {
    const fm = Object.assign({
      id: fields.id,
      name: fields.name,
      role: fields.role || "",
      avatar: fields.avatar || "",
      color: fields.color || "#3b82f6",
      llm: fields.llm || { connection: "", model: "", thinking: false, tool_trimming: true, temperature: 0.7, token_budget: 8000 },
      decision_model: fields.decision_model || "inherit",
      voice: fields.voice || "",
      skills: fields.skills || [],
      created_categories: fields.created_categories || [],
      can_see_private: !!fields.can_see_private,
      business_scope: fields.business_scope || "dynamic",
      delegates_to: fields.delegates_to || [],
      version: fields.version || 1
    }, fields.extra || {});
    return serializeAgent({ frontmatter: fm, body: body || "## Persona\n\n## Standing instructions\n\n## Never\n" });
  }

  function buildTeamFile(fields, body) {
    const fm = {
      id: fields.id,
      name: fields.name || "",
      kind: fields.kind || "team",
      chief: fields.chief || "",
      agents: fields.agents || [],
      sub_teams: fields.sub_teams || [],
      businesses: fields.businesses || [],
      shared_allowed: !!fields.shared_allowed,
      max_depth: fields.max_depth || 4,
      budget: fields.budget || { tokens: null, cost: null },
      version: fields.version || 1
    };
    return serializeTeam({ frontmatter: fm, body: body || "## Purpose\n\n## How work is split\n" });
  }

  function talkingDraft(fields, body) {
    return { card: "confirm-before-save", written: false, draft: buildAgentFile(fields, body) };
  }

  function confirmTalking(draft, save) {
    if (!save) return { written: false };
    return { written: true, text: draft.draft };
  }

  function protectWrite(actor, path) {
    const acl = Acl.canWrite(actor, path);
    if (!acl.ok) return { ok: false, reason: acl.reason, proposal: true, log: { actor: actor, path: path, action: "refused" } };
    return { ok: true };
  }

  function agentLlm(agent, connections, tiers) {
    const llm = (agent.frontmatter && agent.frontmatter.llm) || {};
    const conn = connections && connections[llm.connection];
    if (!conn) return { fallback: true, connection: (tiers && tiers.fast) || "fast", log: "missing connection; fell back to tier mapping" };
    return { fallback: false, connection: llm.connection, model: llm.model, thinking: llm.thinking, tool_trimming: llm.tool_trimming, temperature: llm.temperature, token_budget: llm.token_budget };
  }

  function decisionBackend(agent, deweyDefault) {
    const over = agent.frontmatter && agent.frontmatter.decision_model;
    if (!over || over === "inherit") return deweyDefault;
    return over;
  }

  function agentVoice(agent, voices) {
    const key = agent.frontmatter && agent.frontmatter.voice;
    if (key === "muted") return { muted: true };
    if (key && voices && voices.agents && voices.agents[key]) return voices.agents[key];
    return { global: true };
  }

  function allowSkill(agent, skill) {
    const list = (agent.frontmatter && agent.frontmatter.skills) || [];
    if (list === "*" || (Array.isArray(list) && list.indexOf("*") !== -1)) return true;
    return Array.isArray(list) && list.indexOf(skill) !== -1;
  }

  function allowCategory(agent, category) {
    const list = (agent.frontmatter && agent.frontmatter.created_categories) || [];
    return list.indexOf(category) !== -1;
  }

  function loadNotes(agent, notes, requestPrivate) {
    const can = agent.frontmatter && agent.frontmatter.can_see_private;
    const loaded = [];
    const withheld = [];
    (notes || []).forEach(function (n) {
      if (n.private && !can) withheld.push(n.path);
      else loaded.push(n);
    });
    return { loaded: loaded, withheld: withheld, log: withheld.length ? "withheld: " + withheld.join(", ") : "" };
  }

  function indexRoster(files) {
    const agents = {};
    const teams = {};
    Object.keys(files).forEach(function (p) {
      let m = p.match(/^agents\/([^/]+)\/agent\.md$/);
      if (m) agents[m[1]] = parseAgent(files[p]);
      m = p.match(/^teams\/([^/]+)\/team\.md$/);
      if (m) teams[m[1]] = parseTeam(files[p]);
    });
    return { agents: agents, teams: teams };
  }

  function findTeamCycle(teams, id, stack) {
    stack = stack || [];
    if (stack.indexOf(id) !== -1) return stack.concat([id]);
    const team = teams[id];
    if (!team) return null;
    const next = stack.concat([id]);
    const subs = team.frontmatter.sub_teams || [];
    for (let i = 0; i < subs.length; i++) {
      const c = findTeamCycle(teams, subs[i], next);
      if (c) return c;
    }
    return null;
  }

  function findAgentCycle(agents, id, stack) {
    stack = stack || [];
    if (stack.indexOf(id) !== -1) return stack.concat([id]);
    const agent = agents[id];
    if (!agent) return null;
    const next = stack.concat([id]);
    const dels = agent.frontmatter.delegates_to || [];
    for (let i = 0; i < dels.length; i++) {
      if (!agents[dels[i]]) continue;
      const c = findAgentCycle(agents, dels[i], next);
      if (c) return c;
    }
    return null;
  }

  function validateRoster(files) {
    const idx = indexRoster(files);
    const errors = [];
    Object.keys(idx.teams).forEach(function (id) {
      const t = idx.teams[id].frontmatter;
      (t.agents || []).forEach(function (a) { if (!idx.agents[a]) errors.push("missing agent " + a); });
      (t.sub_teams || []).forEach(function (s) { if (!idx.teams[s]) errors.push("missing team " + s); });
      if (t.chief && !idx.agents[t.chief]) errors.push("missing agent " + t.chief);
      const cycle = findTeamCycle(idx.teams, id, []);
      if (cycle) errors.push("cycle " + cycle.join(" -> "));
    });
    Object.keys(idx.agents).forEach(function (id) {
      const cycle = findAgentCycle(idx.agents, id, []);
      if (cycle) errors.push("cycle " + cycle.join(" -> "));
    });
    return { ok: errors.length === 0, errors: errors, index: idx };
  }

  function attachedBusinesses(files, teamId) {
    const out = [];
    Object.keys(files).forEach(function (p) {
      const m = p.match(/^core\/business\/([^/]+)\/bindings\.json$/);
      if (!m) return;
      try {
        const b = JSON.parse(files[p]);
        if ((b.teams || []).indexOf(teamId) !== -1) out.push(m[1]);
      } catch (e) {}
    });
    return out;
  }

  function orgChart(files, connections) {
    const v = validateRoster(files);
    const idx = v.index;
    const child = {};
    Object.keys(idx.teams).forEach(function (id) {
      (idx.teams[id].frontmatter.sub_teams || []).forEach(function (s) { child[s] = true; });
    });
    const inTeam = {};
    Object.keys(idx.teams).forEach(function (id) {
      const t = idx.teams[id].frontmatter;
      if (t.chief) inTeam[t.chief] = true;
      (t.agents || []).forEach(function (a) { inTeam[a] = true; });
    });
    function teamDepth(id, seen) {
      if (!idx.teams[id] || seen.indexOf(id) !== -1) return 0;
      const next = seen.concat([id]);
      let deepest = 1;
      (idx.teams[id].frontmatter.sub_teams || []).forEach(function (sub) {
        deepest = Math.max(deepest, 1 + teamDepth(sub, next));
      });
      return deepest;
    }
    function teamNode(id) {
      const t = idx.teams[id];
      const problems = v.errors.filter(function (e) { return e.indexOf(id) !== -1; });
      const limit = Number(t.frontmatter.max_depth) || 4;
      if (teamDepth(id, []) > limit) problems.push("depth over the limit");
      return {
        id: id,
        kind: t.frontmatter.kind || "team",
        chief: t.frontmatter.chief,
        businesses: attachedBusinesses(files, id),
        agents: (t.frontmatter.agents || []).map(function (a) { return agentNode(a); }),
        sub_teams: (t.frontmatter.sub_teams || []).map(teamNode),
        problems: problems
      };
    }
    function agentNode(id) {
      const a = idx.agents[id] || { frontmatter: { name: id } };
      const llm = a.frontmatter.llm || {};
      const problems = [];
      if (!idx.agents[id]) problems.push("missing agent");
      if (llm.connection && connections && !connections[llm.connection]) problems.push("LLM connection not set up");
      const skills = a.frontmatter.skills;
      if (Array.isArray(skills)) {
        skills.forEach(function (skill) {
          if (skill && skill !== "*" && !files["skills/" + skill + "/SKILL.md"]) problems.push("missing skill " + skill);
        });
      }
      return { id: id, name: a.frontmatter.name, role: a.frontmatter.role, color: a.frontmatter.color, avatar: a.frontmatter.avatar, llm: llm.connection, model: llm.model, voice: a.frontmatter.voice, problems: problems };
    }
    return {
      chiefs: Object.keys(idx.teams).map(function (id) { return idx.teams[id].frontmatter.chief; }).filter(Boolean),
      top: Object.keys(idx.teams).filter(function (id) { return !child[id]; }).map(teamNode),
      standalone: Object.keys(idx.agents).filter(function (id) { return !inTeam[id]; }).map(agentNode),
      errors: v.errors
    };
  }

  function canTalkTo(files, id) {
    const idx = indexRoster(files);
    return !!(idx.agents[id] || idx.teams[id]);
  }

  function teamAttached(files, teamId, business) {
    if (attachedBusinesses(files, teamId).indexOf(business) !== -1) return true;
    const idx = indexRoster(files);
    return Object.keys(idx.teams).some(function (parent) {
      return (idx.teams[parent].frontmatter.sub_teams || []).indexOf(teamId) !== -1 && attachedBusinesses(files, parent).indexOf(business) !== -1;
    });
  }

  function bindBusinessData(files, team, business) {
    if (!teamAttached(files, team.frontmatter.id, business)) {
      return { ok: false, reason: "Team " + team.frontmatter.id + " is not attached to business " + business };
    }
    const shared = team.frontmatter.shared_allowed === true;
    const loaded = {};
    Object.keys(files).forEach(function (p) {
      const b = Fences.fileBusiness(p, files[p]);
      if (p.indexOf("core/business/" + business + "/") === 0) loaded[p] = files[p];
      else if (!b || b === business) loaded[p] = files[p];
      else if (shared && (b === "shared" || !b)) loaded[p] = files[p];
    });
    return { ok: true, files: loaded };
  }

  function resolveSlot(slot, business, envText, bindings) {
    const env = Secrets.parseEnv(envText);
    return Secrets.resolveBusinessSecret(slot, business, env, bindings);
  }

  function delegateOptions(team, lead) {
    const opts = ["self"];
    (team.frontmatter.agents || []).forEach(function (a) { opts.push(a); });
    (team.frontmatter.sub_teams || []).forEach(function (s) { opts.push(s); });
    ((lead && lead.frontmatter && lead.frontmatter.delegates_to) || []).forEach(function (d) {
      if (opts.indexOf(d) === -1) opts.push(d);
    });
    return opts;
  }

  function delegateTo(opts) {
    const options = delegateOptions(opts.team, opts.lead);
    const decision = opts.decision || Decisions.rulesAnswer("delegate_to", { request: opts.task }, options);
    if (options.indexOf(decision.answer) === -1) return { ok: false, reason: "answer not in options" };
    const band = decision.band || Decisions.bandFor(decision.confidence || 1, opts.policy);
    if (band === "ask" || band === "escalate") {
      return { ok: true, wait: true, card: { kind: "delegate_to", proposed: decision.answer, band: band }, decision: decision };
    }
    return { ok: true, wait: false, answer: decision.answer, decision: decision };
  }

  function runtimeCycle(chain, next) {
    return (chain || []).indexOf(next) !== -1;
  }

  function depthOk(hops, limit) {
    return hops <= (limit == null ? 4 : limit);
  }

  function scopedBrief(task, inputs, fence) {
    const brief = { goal: task.goal, expected: task.expected, constraints: task.constraints, inputs: inputs || [] };
    const text = JSON.stringify(brief);
    if (fence) {
      const hits = Fences.findTerms(text, fence);
      if (hits.length) return { ok: false, terms: hits };
    }
    return { ok: true, brief: brief };
  }

  function chargeBudget(ledger, call, budget) {
    const next = { tokens: (ledger.tokens || 0) + (call.tokens || 0), cost: (ledger.cost || 0) + (call.cost || 0) };
    if (budget && budget.tokens != null && next.tokens > budget.tokens) return { ok: false, ledger: ledger, status: "waiting-owner" };
    if (budget && budget.cost != null && next.cost > budget.cost) return { ok: false, ledger: ledger, status: "waiting-owner" };
    return { ok: true, ledger: next };
  }

  function privateDelegate(opts) {
    if (!opts.private) return { ok: true, agent: opts.agent };
    const kind = opts.agentKind;
    if (kind !== "cloud") return { ok: true, agent: opts.agent };
    if (opts.localAgent) return { ok: true, agent: opts.localAgent, rerouted: true };
    return { ok: false, indicator: "Blocked: this request is private and " + opts.agent + " uses a cloud model." };
  }

  function noSelfApproval(proposalActor, approver) {
    return proposalActor !== approver;
  }

  function recordHandoff(state, hop) {
    state.delegation = state.delegation || [];
    state.delegation.push(hop);
    return state;
  }

  return {
    AGENT_FIELDS: AGENT_FIELDS,
    parseAgent: parseAgent,
    parseTeam: parseTeam,
    serializeAgent: serializeAgent,
    buildAgentFile: buildAgentFile,
    buildTeamFile: buildTeamFile,
    serializeTeam: serializeTeam,
    talkingDraft: talkingDraft,
    confirmTalking: confirmTalking,
    protectWrite: protectWrite,
    agentLlm: agentLlm,
    decisionBackend: decisionBackend,
    agentVoice: agentVoice,
    allowSkill: allowSkill,
    allowCategory: allowCategory,
    loadNotes: loadNotes,
    indexRoster: indexRoster,
    validateRoster: validateRoster,
    orgChart: orgChart,
    canTalkTo: canTalkTo,
    teamAttached: teamAttached,
    bindBusinessData: bindBusinessData,
    resolveSlot: resolveSlot,
    delegateOptions: delegateOptions,
    delegateTo: delegateTo,
    runtimeCycle: runtimeCycle,
    depthOk: depthOk,
    scopedBrief: scopedBrief,
    chargeBudget: chargeBudget,
    privateDelegate: privateDelegate,
    noSelfApproval: noSelfApproval,
    recordHandoff: recordHandoff,
    attachedBusinesses: attachedBusinesses
  };
});
