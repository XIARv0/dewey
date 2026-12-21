const fs = require("fs");
const path = require("path");
const Roster = require("../src/roster");
const Front = require("../src/frontmatter");
const Secrets = require("../src/secrets");
const Acl = require("../src/acl");

const results = [];
function record(id, ok, detail) {
  results.push({ id: id, ok: !!ok, detail: detail || "" });
  console.log((ok ? "PASS" : "FAIL") + " " + id + (detail ? " — " + detail : ""));
}

function agentMd(fields, extra) {
  return Roster.buildAgentFile(fields, extra || "## Persona\nWriter\n");
}

function teamMd(fields) {
  const lines = ["---"];
  Object.keys(fields).forEach(function (k) {
    const v = fields[k];
    if (Array.isArray(v)) lines.push(k + ": [" + v.join(", ") + "]");
    else if (v && typeof v === "object") lines.push(k + ": {tokens: " + v.tokens + ", cost: " + v.cost + "}");
    else lines.push(k + ": " + v);
  });
  lines.push("---", "## Purpose", "Team");
  return lines.join("\n") + "\n";
}

function fixture() {
  const files = {};
  files["agents/marketing-lead/agent.md"] = agentMd({ id: "marketing-lead", name: "Marketing Lead", role: "Leads marketing", skills: ["*"], created_categories: ["notes"], llm: { connection: "openai", model: "gpt", thinking: false, tool_trimming: true, temperature: 0.4, token_budget: 4000 }, decision_model: "inherit", voice: "marketing-lead", can_see_private: false, business_scope: "dynamic" });
  files["agents/content-writer/agent.md"] = agentMd({ id: "content-writer", name: "Content Writer", role: "Writes posts", skills: ["blog-post"], created_categories: ["notes"], llm: { connection: "ollama", model: "local", thinking: false, tool_trimming: true, temperature: 0.7, token_budget: 8000 }, decision_model: "laya-local", voice: "content-writer", can_see_private: false, business_scope: "dynamic" });
  files["agents/designer/agent.md"] = agentMd({ id: "designer", name: "Designer", role: "Makes images", skills: [], created_categories: ["images"], llm: { connection: "openai", model: "gpt", thinking: false, tool_trimming: true, temperature: 0.5, token_budget: 4000 }, voice: "muted", can_see_private: true, business_scope: "dynamic" });
  files["agents/content-lead/agent.md"] = agentMd({ id: "content-lead", name: "Content Lead", role: "Leads content", skills: ["*"], created_categories: ["notes"], llm: { connection: "ollama", model: "local" }, voice: "content-lead" });
  files["agents/ads-lead/agent.md"] = agentMd({ id: "ads-lead", name: "Ads Lead", role: "Leads ads", skills: ["*"], created_categories: ["notes"] });
  files["agents/bookkeeper/agent.md"] = agentMd({ id: "bookkeeper", name: "Bookkeeper", role: "Books", skills: [], created_categories: ["notes"], business_scope: "acme-studio" });
  files["agents/solo/agent.md"] = agentMd({ id: "solo", name: "Solo", role: "Standalone", skills: ["*"], created_categories: ["notes"] });
  files["teams/holding-org/team.md"] = teamMd({ id: "holding-org", name: "Holding Org", kind: "org", chief: "marketing-lead", agents: [], sub_teams: ["marketing-team", "support-team"], shared_allowed: true, max_depth: 4 });
  files["teams/marketing-team/team.md"] = teamMd({ id: "marketing-team", name: "Marketing Team", kind: "team", chief: "marketing-lead", agents: ["designer"], sub_teams: ["content-team", "ads-team"], shared_allowed: true });
  files["teams/content-team/team.md"] = teamMd({ id: "content-team", name: "Content Team", kind: "team", chief: "content-lead", agents: ["content-writer"], sub_teams: [], shared_allowed: false });
  files["teams/ads-team/team.md"] = teamMd({ id: "ads-team", name: "Ads Team", kind: "team", chief: "ads-lead", agents: [], sub_teams: [], shared_allowed: false });
  files["teams/support-team/team.md"] = teamMd({ id: "support-team", name: "Support Team", kind: "team", chief: "bookkeeper", agents: [], sub_teams: [], shared_allowed: false });
  files["core/business/acme-studio/business.md"] = "---\nbusiness: acme-studio\n---\nCANARY_ACME_ONLY\n";
  files["core/business/acme-studio/fence.md"] = "---\nbusiness: acme-studio\nfenced_terms: [Northwind Bakery]\n---\n";
  files["core/business/acme-studio/bindings.json"] = JSON.stringify({ schema: 1, business: "acme-studio", teams: ["marketing-team"], agents: ["bookkeeper"], secrets: { STRIPE_KEY: "BIZ_ACME_STUDIO__STRIPE_KEY" }, shared_slots: [] });
  files["core/business/northwind/business.md"] = "---\nbusiness: northwind\n---\nCANARY_NORTHWIND_ONLY\n";
  files["core/business/northwind/fence.md"] = "---\nbusiness: northwind\nfenced_terms: [Acme Studio]\n---\n";
  files["core/business/northwind/bindings.json"] = JSON.stringify({ schema: 1, business: "northwind", teams: ["marketing-team"], agents: [], secrets: {}, shared_slots: [] });
  files["core/notes/shared.md"] = "---\nbusiness: shared\n---\nshared note\n";
  files["core/notes/private.md"] = "---\nprivate: true\n---\nsecret diary\n";
  return files;
}

function main() {
  const built = Roster.buildAgentFile({
    id: "content-writer", name: "Content Writer", role: "Writes posts", avatar: "pen", color: "#3b82f6",
    llm: { connection: "openai", model: "gpt", thinking: false, tool_trimming: true, temperature: 0.7, token_budget: 8000 },
    decision_model: "inherit", voice: "content-writer", skills: ["blog-post"], created_categories: ["notes"],
    can_see_private: false, business_scope: "dynamic", delegates_to: [], version: 1,
    extra: { custom_flag: "keep-me" }
  });
  const parsed = Roster.parseAgent(built);
  const round = Roster.serializeAgent(parsed);
  const again = Roster.parseAgent(round);
  record("A-01", Roster.AGENT_FIELDS.every(function (k) { return k in parsed.frontmatter; }) && again.frontmatter.custom_flag === "keep-me", "agent files");

  const draft = Roster.talkingDraft({ id: "talker", name: "Talker", role: "Talks" });
  const unsaved = Roster.confirmTalking(draft, false);
  const saved = Roster.confirmTalking(draft, true);
  record("A-02", draft.card === "confirm-before-save" && !unsaved.written && saved.written, "edit by talking");

  const runWrite = Roster.protectWrite("run:1", "agents/content-writer/agent.md");
  const teamWrite = Roster.protectWrite("agent:chief", "teams/marketing-team/team.md");
  const bindWrite = Acl.canWrite("run:1", "core/business/acme-studio/bindings.json");
  record("A-03", !runWrite.ok && runWrite.proposal && !teamWrite.ok && !bindWrite.ok, "roster protection");

  const agent = Roster.parseAgent(built);
  const llmOk = Roster.agentLlm(agent, { openai: { id: "openai" } }, { fast: "ollama" });
  const llmMiss = Roster.agentLlm(agent, {}, { fast: "ollama" });
  record("A-04", !llmOk.fallback && llmOk.temperature === 0.7 && llmMiss.fallback && /tier/.test(llmMiss.log), "agent LLM settings");

  const writer = Roster.parseAgent(agentMd({ id: "content-writer", name: "Content Writer", decision_model: "laya-local", skills: ["blog-post"], created_categories: ["notes"], voice: "content-writer" }));
  const inherit = Roster.parseAgent(agentMd({ id: "x", name: "X", decision_model: "inherit", skills: [], created_categories: [] }));
  record("A-05", Roster.decisionBackend(writer, "jev-cloud") === "laya-local" && Roster.decisionBackend(inherit, "jev-cloud") === "jev-cloud", "decision override");

  const voices = { agents: { "content-writer": { tts: { backend: "elevenlabs", voice_id: "v1" } } } };
  const muted = Roster.parseAgent(agentMd({ id: "designer", name: "Designer", voice: "muted", skills: [], created_categories: [] }));
  record("A-06", Roster.agentVoice(writer, voices).tts.backend === "elevenlabs" && Roster.agentVoice(muted, voices).muted, "agent voice");

  record("A-07", Roster.allowSkill(writer, "blog-post") && !Roster.allowSkill(writer, "payroll"), "skill allow-list");
  record("A-08", Roster.allowCategory(writer, "notes") && !Roster.allowCategory(writer, "pdfs"), "created categories");

  const notes = [{ path: "core/notes/a.md", private: false }, { path: "core/notes/private.md", private: true }];
  const loaded = Roster.loadNotes(writer, notes, true);
  record("A-09", loaded.loaded.length === 1 && loaded.withheld[0] === "core/notes/private.md" && /withheld/.test(loaded.log), "privacy clearance");

  const files = fixture();
  const valid = Roster.validateRoster(files);
  const chart = Roster.orgChart(files, { openai: {}, ollama: {} });
  record("A-10", valid.ok && chart.top.length >= 1 && chart.standalone.some(function (a) { return a.id === "solo"; }) && chart.chiefs.length >= 1, "nested teams");

  const node = chart.top[0];
  record("A-11", chart.top.length && chart.standalone.length && JSON.stringify(chart).indexOf("marketing-team") !== -1 && JSON.stringify(chart).indexOf("openai") !== -1, "org chart data");

  record("A-12", Roster.canTalkTo(files, "marketing-lead") && Roster.canTalkTo(files, "content-lead") && Roster.canTalkTo(files, "solo"), "talk to any node");

  const team = Roster.parseTeam(files["teams/marketing-team/team.md"]);
  const forA = Roster.bindBusinessData(files, team, "acme-studio");
  const forB = Roster.bindBusinessData(files, team, "northwind");
  const promptA = JSON.stringify(forA.files);
  const promptB = JSON.stringify(forB.files);
  record("A-13", forA.ok && forB.ok && promptA.indexOf("CANARY_ACME_ONLY") !== -1 && promptA.indexOf("CANARY_NORTHWIND_ONLY") === -1 && promptB.indexOf("CANARY_NORTHWIND_ONLY") !== -1 && promptB.indexOf("CANARY_ACME_ONLY") === -1, "reusable team");

  const contentTeam = Roster.parseTeam(files["teams/content-team/team.md"]);
  files["core/business/acme-studio/bindings.json"] = JSON.stringify({ schema: 1, business: "acme-studio", teams: ["marketing-team", "content-team"], agents: ["bookkeeper"], secrets: { STRIPE_KEY: "BIZ_ACME_STUDIO__STRIPE_KEY" }, shared_slots: [] });
  const noShared = Roster.bindBusinessData(files, contentTeam, "acme-studio");
  const marketing = Roster.parseTeam(files["teams/marketing-team/team.md"]);
  const withShared = Roster.bindBusinessData(files, marketing, "acme-studio");
  record("A-14", noShared.ok && JSON.stringify(noShared.files).indexOf("shared note") === -1 && JSON.stringify(withShared.files).indexOf("shared note") !== -1, "shared content");

  const refused = Roster.bindBusinessData(files, team, "other-biz");
  record("A-15", !refused.ok && /marketing-team/.test(refused.reason) && /other-biz/.test(refused.reason), refused.reason);

  const envMap = "# dewey: scope=business:acme-studio\nBIZ_ACME_STUDIO__STRIPE_KEY=mapped\nSTRIPE_KEY=global\n";
  const mapped = Roster.resolveSlot("STRIPE_KEY", "acme-studio", envMap, { secrets: { STRIPE_KEY: "BIZ_ACME_STUDIO__STRIPE_KEY" }, shared_slots: [] });
  record("A-16", mapped.ok && mapped.name === "BIZ_ACME_STUDIO__STRIPE_KEY", mapped.name);

  const envConv = "BIZ_ACME_STUDIO__STRIPE_KEY=conv\nSTRIPE_KEY=global\n";
  const conv = Roster.resolveSlot("STRIPE_KEY", "acme-studio", envConv, { secrets: {}, shared_slots: [] });
  record("A-17", conv.ok && conv.name === "BIZ_ACME_STUDIO__STRIPE_KEY", conv.name);

  const envGlobal = "STRIPE_KEY=global\n";
  const noShare = Roster.resolveSlot("STRIPE_KEY", "acme-studio", envGlobal, { secrets: {}, shared_slots: [] });
  record("A-18", !noShare.ok && noShare.message === "No STRIPE_KEY is set for business acme-studio", noShare.message);

  const allowed = Roster.resolveSlot("STRIPE_KEY", "acme-studio", envGlobal, { secrets: {}, shared_slots: ["STRIPE_KEY"] });
  record("A-19", allowed.ok && allowed.name === "STRIPE_KEY", allowed.name);

  const envCross = "# dewey: scope=business:northwind\nBIZ_NORTHWIND__STRIPE_KEY=other\n";
  const cross = Roster.resolveSlot("STRIPE_KEY", "acme-studio", envCross, { secrets: { STRIPE_KEY: "BIZ_NORTHWIND__STRIPE_KEY" }, shared_slots: [] });
  const jsRes = Secrets.resolveBusinessSecret("STRIPE_KEY", "acme-studio", Secrets.parseEnv(envCross), { secrets: { STRIPE_KEY: "BIZ_NORTHWIND__STRIPE_KEY" } });
  record("A-20", !cross.ok && cross.reason === "cross-business" && !jsRes.ok, "no cross-business credentials");

  const lead = Roster.parseAgent(files["agents/marketing-lead/agent.md"]);
  const options = Roster.delegateOptions(team, lead);
  const act = Roster.delegateTo({ team: team, lead: lead, task: "write", decision: { answer: "content-team", confidence: 0.9, band: "act", probabilities: { self: 0.1, "content-team": 0.9 } } });
  const review = Roster.delegateTo({ team: team, lead: lead, task: "write", decision: { answer: "designer", confidence: 0.6, band: "ask", probabilities: { designer: 0.6, self: 0.4 } } });
  record("A-21", options.indexOf("self") !== -1 && options.indexOf("content-team") !== -1 && options.indexOf("ads-team") !== -1 && act.answer === "content-team" && review.wait && review.card, "delegation decision");

  const cyclic = fixture();
  cyclic["teams/ads-team/team.md"] = teamMd({ id: "ads-team", name: "Ads Team", kind: "team", chief: "ads-lead", agents: [], sub_teams: ["marketing-team"] });
  const cycle = Roster.validateRoster(cyclic);
  record("A-22", !cycle.ok && cycle.errors.some(function (e) { return /cycle/.test(e); }) && Roster.runtimeCycle(["marketing-lead", "content-team"], "marketing-lead") && !Roster.depthOk(5, 4), cycle.errors.join("; "));

  let ledger = { tokens: 0, cost: 0 };
  const first = Roster.chargeBudget(ledger, { tokens: 50 }, { tokens: 40 });
  const brief = Roster.scopedBrief({ goal: "write", expected: "post", constraints: "short" }, ["core/business/acme-studio/business.md"], { terms: ["Northwind Bakery"], caseSensitive: false });
  const badBrief = Roster.scopedBrief({ goal: "mention Northwind Bakery", expected: "x", constraints: "" }, [], { terms: ["Northwind Bakery"], caseSensitive: false });
  record("A-23", !first.ok && first.status === "waiting-owner" && brief.ok && !badBrief.ok, "budget and fence");

  const blocked = Roster.privateDelegate({ private: true, agent: "content-writer", agentKind: "cloud" });
  const reroute = Roster.privateDelegate({ private: true, agent: "content-writer", agentKind: "cloud", localAgent: "local-writer" });
  const self = Roster.noSelfApproval("agent:chief", "agent:chief");
  const state = Roster.recordHandoff({ business_slug: "acme-studio", team_id: "marketing-team" }, { hop: 1, from: "marketing-lead", to: "content-team" });
  record("A-24", !blocked.ok && /Blocked: this request is private/.test(blocked.indicator) && reroute.rerouted && !self && state.delegation.length === 1, blocked.indicator);

  const failed = results.filter(function (r) { return !r.ok; });
  fs.writeFileSync(path.join(__dirname, "p8-last.json"), JSON.stringify({ date: new Date().toString(), results: results }, null, 2));
  if (failed.length) {
    console.error("Failed", failed.map(function (f) { return f.id + " " + f.detail; }).join("; "));
    process.exit(1);
  }
}

main();
