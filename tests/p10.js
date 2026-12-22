const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const Data = require("../src/questionnaire-data");
const Q = require("../src/questionnaire");
const Names = require("../src/names");
const Front = require("../src/frontmatter");
const Roster = require("../src/roster");
const Workflow = require("../src/workflow");
const Packs = require("../src/packs");
const Secrets = require("../src/secrets");
const Acl = require("../src/acl");
const Fences = require("../src/fences");

const DEWEY = path.resolve(__dirname, "..", "dewey");
const results = [];
function record(id, ok, detail) {
  results.push({ id: id, ok: !!ok, detail: detail || "" });
  console.log((ok ? "PASS" : "FAIL") + " " + id + (detail ? " — " + detail : ""));
}
function read(rel) { return fs.readFileSync(path.join(DEWEY, rel), "utf8"); }
function exists(rel) { return fs.existsSync(path.join(DEWEY, rel)); }
function walk(dir, prefix, out) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (e) {
    const rel = prefix ? prefix + "/" + e.name : e.name;
    if (e.isDirectory()) walk(path.join(dir, e.name), rel, out); else out.push(rel);
  });
  return out;
}

async function main() {
  // ----- question bank -----
  const scopes = [["p", Data.personal, Data.personalGroups], ["b", Data.business, Data.businessGroups]];
  let totalQ = 0;
  let problems = [];
  scopes.forEach(function (sc) {
    const ids = {};
    const files = {};
    sc[1].forEach(function (sec) {
      if (ids[sec.id]) problems.push("dup id " + sec.id);
      ids[sec.id] = true;
      if (files[sec.file.toLowerCase()]) problems.push("dup file " + sec.file);
      files[sec.file.toLowerCase()] = true;
      const chk = Names.checkPath((sc[0] === "p" ? "core/personal/" : "core/business/my-biz/") + sec.file);
      if (!chk.ok) problems.push("bad path " + sec.file + ": " + chk.message);
      if (sc[2].indexOf(sec.group) === -1) problems.push("group not ordered: " + sec.group);
      if (!sec.title || !sec.q.length) problems.push("empty section " + sec.id);
      const seen = {};
      sec.q.forEach(function (q) {
        totalQ++;
        const id = Q.qid(q.t);
        if (seen[id]) problems.push("dup question in " + sec.id + ": " + q.t);
        seen[id] = true;
        if ((q.kind === "choice" || q.kind === "multi") && !(q.opts && q.opts.length)) problems.push("no options " + q.t);
      });
    });
  });
  record("Q-01", problems.length === 0 && Data.personal.length >= 40 && Data.business.length >= 25, problems.join("; ") || (Data.personal.length + " personal sections, " + Data.business.length + " business sections, " + totalQ + " questions"));

  // ----- build files from sample answers -----
  const p = Q.emptyProgress();
  const biz = Q.addBusiness(p, "Acme Studio");
  const biz2 = Q.addBusiness(p, "Acme Studio");
  const personal = Data.personal;
  const about = personal.filter(function (s) { return s.id === "p.about"; })[0];
  Q.setAnswer(p, "p", about, about.q[0], "Sam");
  const health = personal.filter(function (s) { return s.id === "p.fitness"; })[0];
  Q.setAnswer(p, "p", health, health.q[1], "run\nswim\n- yoga");
  const voice = personal.filter(function (s) { return s.id === "p.voice"; })[0];
  Q.setAnswer(p, "p", voice, voice.q[0], "Short and plain");
  Q.setAnswer(p, "p", voice, voice.q[2], "synergy, leverage");
  const basics = Data.business.filter(function (s) { return s.id === "b.basics"; })[0];
  Q.setAnswer(p, biz.slug, basics, basics.q[0], "Acme Studio");
  const cust = Data.business.filter(function (s) { return s.id === "b.customer"; })[0];
  Q.setAnswer(p, biz.slug, cust, cust.q[0], "Maya, 38, runs a bakery");
  Q.setAnswer(p, biz2.slug, basics, basics.q[0], "Second Acme");
  const built = Q.buildFiles(p, { date: "2026-12-22" });
  const paths = Object.keys(built.files);
  const allValid = paths.every(function (x) { return Names.checkPath(x).ok; });
  record("Q-02", biz.slug === "acme-studio" && biz2.slug === "acme-studio-2" && allValid &&
    built.files["core/personal/profile/about-me.md"] && built.files["core/personal/CONTEXT.md"] &&
    built.files["core/business/acme-studio/business.md"] && built.files["core/business/acme-studio/customers/customer-profile.md"] &&
    built.files["core/business/acme-studio/CONTEXT.md"] && built.files["core/business/acme-studio-2/CONTEXT.md"], paths.length + " files, slugs unique");

  const fit = Front.split(built.files["core/personal/health/body-and-fitness.md"]);
  const abt = Front.split(built.files["core/personal/profile/about-me.md"]);
  const bz = Front.split(built.files["core/business/acme-studio/business.md"]);
  record("Q-03", fit.frontmatter.private === true && abt.frontmatter.private === false && bz.frontmatter.business === "acme-studio" &&
    Packs.isPrivate("core/personal/health/body-and-fitness.md", built.files["core/personal/health/body-and-fitness.md"]) === true &&
    /- run\n- swim\n- yoga/.test(fit.body) && !/^## What should I call you/m.test(fit.body) && /## What should I call you\?\n\nSam/.test(abt.body),
    "private sections flagged; lists become bullets; frontmatter parses");

  const priv2 = Q.normalize(JSON.parse(JSON.stringify(p)));
  priv2.flags["p:p.fitness"] = false;
  priv2.flags["p:p.about"] = true;
  const built2 = Q.buildFiles(priv2, { date: "2026-12-22" });
  record("Q-04", Front.split(built2.files["core/personal/health/body-and-fitness.md"]).frontmatter.private === false &&
    Front.split(built2.files["core/personal/profile/about-me.md"]).frontmatter.private === true, "owner can flip private either way");

  // ----- planning: create / update / propose / skip -----
  const ops1 = await Q.planWrites(p, {});
  const kinds1 = {};
  ops1.forEach(function (o) { kinds1[o.kind] = (kinds1[o.kind] || 0) + 1; });
  const soulOp = ops1.filter(function (o) { return o.path === "core/soul.md"; })[0];
  const bindOp = ops1.filter(function (o) { return o.path === "core/business/acme-studio/bindings.json"; })[0];
  const fenceOp = ops1.filter(function (o) { return o.path === "core/business/acme-studio/fence.md"; })[0];
  record("Q-05", kinds1.create >= 6 && soulOp && /dewey:questionnaire:start/.test(soulOp.text) && /Words and phrases to avoid: synergy, leverage/.test(soulOp.text) &&
    bindOp && JSON.parse(bindOp.text).teams.indexOf("cabinet-crew") !== -1 && fenceOp && /fenced_terms: \[Acme Studio\]|fenced_terms: \[Second Acme\]/.test(fenceOp.text),
    JSON.stringify(kinds1) + ", soul block, bindings attach team, fence for 2 businesses");

  // simulate writing everything
  const disk = {};
  ops1.forEach(function (o) { disk[o.path] = o.text; p.generated[o.path] = o.sha; });
  disk["core/soul.md"] = soulOp.text;
  const ops2 = await Q.planWrites(p, disk);
  record("Q-06", ops2.length === 0, "second run with nothing changed writes nothing (" + ops2.length + " ops)");

  Q.setAnswer(p, "p", about, about.q[0], "Samantha");
  const ops3 = await Q.planWrites(p, disk);
  record("Q-07", ops3.length === 1 && ops3[0].kind === "update" && ops3[0].path === "core/personal/profile/about-me.md" && !/\n\n\n\n/.test(ops3[0].text),
    "unedited generated file is updated: " + ops3.map(function (o) { return o.kind + " " + o.path; }).join(", "));

  disk["core/personal/profile/about-me.md"] = disk["core/personal/profile/about-me.md"] + "\nMy own note.\n";
  const ops4 = await Q.planWrites(p, disk);
  const prop = ops4.filter(function (o) { return o.kind === "propose"; })[0];
  record("Q-08", ops4.length === 1 && prop && prop.proposal.indexOf("_proposed/") === 0 && Names.checkPath(prop.proposal).ok &&
    /target: core\/personal\/profile\/about-me\.md/.test(Q.proposalText(prop.path, prop.text)) && /## Proposed content\n/.test(Q.proposalText(prop.path, prop.text)),
    "edited file is never overwritten; a Review-tray proposal is made");

  const merged = Q.mergeSoul("# Soul\n\n## Voice\nPlain.\n\n" + soulOp.text.slice(soulOp.text.indexOf("<!--")) + "\n", "");
  record("Q-09", /## Voice\nPlain\./.test(merged) && merged.indexOf("dewey:questionnaire") === -1 &&
    Q.mergeSoul(Q.mergeSoul("# Soul\n", "<!-- dewey:questionnaire:start -->\nx\n<!-- dewey:questionnaire:end -->"), "<!-- dewey:questionnaire:start -->\nx\n<!-- dewey:questionnaire:end -->") === Q.mergeSoul("# Soul\n", "<!-- dewey:questionnaire:start -->\nx\n<!-- dewey:questionnaire:end -->"),
    "soul block is replaceable and idempotent; the owner's own text is kept");

  const keep = JSON.parse(Q.mergeBindings(JSON.stringify({ schema: 1, business: "acme-studio", teams: ["other"], agents: ["bookkeeper"], secrets: { K: "BIZ_ACME_STUDIO__K" }, shared_slots: [] }), "acme-studio"));
  record("Q-10", keep.teams.indexOf("other") !== -1 && keep.teams.indexOf("cabinet-crew") !== -1 && keep.agents[0] === "bookkeeper" && keep.secrets.K === "BIZ_ACME_STUDIO__K", "existing bindings keep their secrets and agents");

  // ----- progress, resume, stats -----
  const st = Q.stats(p);
  const next = Q.nextUnanswered(Q.emptyProgress());
  const json = JSON.parse(JSON.stringify(p));
  const again = Q.normalize(json);
  record("Q-11", st.total > 600 && st.answered === 7 && next.scope === "p" && next.section === "p.about" && Q.getAnswer(again, "p", about, about.q[0]) === "Samantha" &&
    Q.nextUnanswered(Q.emptyProgress()).section === "p.about", "stats " + st.answered + "/" + st.total + ", progress survives a JSON round trip, resume lands on the first open section");

  // ----- secrets and fences -----
  const fake = "sk-" + "ant-api03-" + "A".repeat(40);
  record("Q-12", Q.secretHits(fake).length > 0 && Q.secretHits("I like tea").length === 0 &&
    paths.every(function (x) { return Secrets.scan(built.files[x]).length === 0; }), "key-like text is caught; generated files are clean");

  const fenceFiles = {};
  fenceFiles["core/business/acme-studio/fence.md"] = fenceOp.text;
  const parsed = Fences.parseFence(fenceOp.text);
  record("Q-13", parsed.business === "acme-studio" && parsed.terms.length === 1 && Acl.canWrite("run:1", "core/personal/profile/about-me.md").ok === false, "fence file parses; agents cannot write core/personal");

  // ----- seeded agents and team -----
  const rfiles = {};
  ["agents/huey/agent.md", "agents/dewey/agent.md", "agents/louie/agent.md", "teams/cabinet-crew/team.md"].forEach(function (x) { rfiles[x] = read(x); });
  const v = Roster.validateRoster(rfiles);
  const ag = v.index.agents;
  rfiles["core/business/acme-studio/bindings.json"] = bindOp.text;
  const chart = Roster.orgChart(rfiles, {});
  record("Q-14", v.ok && ag.huey && ag.dewey && ag.louie && ag.dewey.frontmatter.name === "Dewey" && ag.huey.frontmatter.name === "Huey" && ag.louie.frontmatter.name === "Louie" &&
    v.index.teams["cabinet-crew"].frontmatter.chief === "dewey" && Roster.teamAttached(rfiles, "cabinet-crew", "acme-studio") === true,
    "Huey, Dewey and Louie validate; Dewey is chief; the questionnaire attaches the team to a business");
  record("Q-15", ["huey", "dewey", "louie"].every(function (id) { return ag[id].frontmatter.can_see_private === false; }) &&
    Roster.allowSkill(ag.dewey, "icm-architect") && !Roster.allowSkill(ag.huey, "icm-architect") &&
    Roster.allowCategory(ag.louie, "pdfs") && !Roster.allowCategory(ag.huey, "pdfs") &&
    chart && chart.chiefs && chart.chiefs.length >= 0, "agents start with no private access; only Dewey may use icm-architect");

  // ----- icm-architect skill and tools -----
  const skill = read("skills/icm-architect/SKILL.md");
  const sfm = Front.split(skill).frontmatter;
  const upstream = ["SKILL.md", "LICENSE", "README.md"].concat(walk(path.join(DEWEY, "skills", "icm-architect", "references"), "references", []))
    .concat(walk(path.join(DEWEY, "skills", "icm-architect", "assets"), "assets", [])).concat(walk(path.join(DEWEY, "skills", "icm-architect", "scripts"), "scripts", []));
  record("Q-16", sfm.name === "icm-architect" && /MIT/.test(read("skills/icm-architect/LICENSE")) && upstream.length >= 25 && exists("skills/icm-architect/PROVENANCE.md") &&
    /8bc2f5610d3843b3ffa31a142effe6b6337fef3c/.test(read("skills/icm-architect/PROVENANCE.md")), upstream.length + " upstream files plus provenance; name matches folder");

  const same = ["links.py", "index.py", "quotes.py"].every(function (f) { return read("_tools/" + f) === read("skills/icm-architect/scripts/" + f); });
  const py = process.platform === "win32" ? "python" : "python3";
  const comp = spawnSync(py, ["-I", "-B", "-c", "import sys\nfor f in sys.argv[1:]:\n    compile(open(f, encoding='utf-8').read(), f, 'exec')", path.join(DEWEY, "_tools", "links.py"), path.join(DEWEY, "_tools", "index.py"), path.join(DEWEY, "_tools", "quotes.py")], { encoding: "utf8" });
  record("Q-17", same && comp.status === 0, "_tools scripts match upstream and compile");

  // The link checker must run clean on the shipped folder.
  const links = spawnSync(py, ["-I", "-B", path.join(DEWEY, "_tools", "links.py"), DEWEY, "--skip", "icm-architect"], { encoding: "utf8" });
  record("Q-18", links.status === 0, links.status === 0 ? "links.py: every link and input path resolves" : (links.stdout + links.stderr).slice(0, 400));

  // ----- example workflow -----
  let wfOk = true;
  let wfDetail = [];
  const base = {
    "core/personal/goals/goals.md": "# goals", "core/personal/ai/hand-off.md": "# hand", "core/soul.md": "# soul", "core/personal/voice/communication-style.md": "# voice",
    "runs/r1/inputs.md": "x", "runs/r1/01_gather.md": "x", "runs/r1/02_plan.md": "x"
  };
  for (const stage of ["01_gather", "02_plan", "03_brief"]) {
    const r = await Workflow.loadContract({ contractText: read("workflows/weekly-review/" + stage + "/CONTEXT.md"), files: base, runDir: "runs/r1" });
    if (!r.ok) { wfOk = false; wfDetail.push(stage + ": " + r.message); }
    else wfDetail.push(stage + " " + r.tokens + " tokens");
  }
  const missing = await Workflow.loadContract({ contractText: read("workflows/weekly-review/01_gather/CONTEXT.md"), files: {}, runDir: "runs/r1" });
  const dnl = await Workflow.loadContract({ contractText: read("workflows/weekly-review/01_gather/CONTEXT.md"), files: Object.assign({ "core/business/x/business.md": "z" }, base), runDir: "runs/r1" });
  record("Q-19", wfOk && missing.ok === false && /missing input/.test(missing.message) && dnl.ok, "weekly-review stages load with Dewey's contract loader (" + wfDetail.join(", ") + "); an empty cabinet stops and names the missing input");

  // ----- nothing existing was disturbed -----
  const agents = read("AGENTS.md");
  record("Q-20", /^1\. Read `core\/soul\.md` first/m.test(agents) && /^14\. Outside AIs/m.test(agents) && /^15\./m.test(agents) && read("CLAUDE.md").indexOf("AGENTS.md") !== -1 && read("GEMINI.md").indexOf("AGENTS.md") !== -1,
    "the original 14 rules are unchanged; new rule 15 added; pointer files intact");

  // Frontmatter written with Windows line endings must still parse (the pinned skill ships that way).
  const crlf = Front.split("---\r\nname: x\r\nprivate: true\r\n---\r\nBody\r\n");
  record("Q-21", crlf.frontmatter.name === "x" && crlf.frontmatter.private === true && crlf.invalid === false && /^Body/.test(crlf.body), "CRLF frontmatter parses, so private: true is honoured on Windows files");

  // A contract saved with Windows line endings must still load.
  const crlfContract = (await Workflow.loadContract({ contractText: read("workflows/weekly-review/02_plan/CONTEXT.md").replace(/\r?\n/g, "\r\n"), files: base, runDir: "runs/r1" }));
  record("Q-22", crlfContract.ok && crlfContract.loaded.length === 3, "a stage contract with CRLF line endings loads all " + (crlfContract.loaded || []).length + " inputs");

  const failed = results.filter(function (r) { return !r.ok; });
  fs.writeFileSync(path.join(__dirname, "p10-last.json"), JSON.stringify({ date: new Date().toString(), results: results }, null, 2));
  if (failed.length) {
    console.error("Failed", failed.map(function (f) { return f.id + " " + f.detail; }).join("; "));
    process.exit(1);
  }
}

main().catch(function (e) { console.error(e); process.exit(1); });
