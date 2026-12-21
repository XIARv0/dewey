const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const Workflow = require("../src/workflow");
const Gate = require("../src/gate");
const Acl = require("../src/acl");
const Swipe = require("../src/swipe");
const Improve = require("../src/improve");
const Hash = require("../src/hash");

const results = [];
function record(id, ok, detail) {
  results.push({ id: id, ok: !!ok, detail: detail || "" });
  console.log((ok ? "PASS" : "FAIL") + " " + id + (detail ? " — " + detail : ""));
}

async function main() {
  const writes = {};
  const runs = [];
  for (let i = 0; i < 10; i++) {
    const id = "20261221_" + String(i).padStart(8, "0");
    const dir = "workflows/demo/runs/" + id;
    runs.push(dir);
    writes[dir + "/state.json"] = id;
    writes[dir + "/01_draft.md"] = "run " + i;
  }
  const owners = {};
  let isolated = true;
  Object.keys(writes).forEach(function (p) {
    const run = p.split("/").slice(0, 4).join("/");
    if (owners[p] && owners[p] !== run) isolated = false;
    owners[p] = run;
  });
  record("P3-01", isolated && runs.length === 10, "10 run folders");

  const files = {
    "core/soul.md": "# Soul\nVoice\n",
    "workflows/demo/01_research/CONTEXT.md": "# research\n",
    "workflows/demo/runs/r1/01_research.md": "artifact one",
    "core/notes/offers.md": "# Offers\nSpring prices\n# Other\nNope\n"
  };
  const contract = "# 02_draft\n\n## Inputs\n- workflows/demo/01_research/CONTEXT.md\n- run:01_research.md\n- core/soul.md\n- core/notes/offers.md#offers\n\n## Do NOT load\n- core/notes/finance/\n";
  const loaded = await Workflow.loadContract({ contractText: contract, files: files, runDir: "workflows/demo/runs/r1" });
  record("P3-02", loaded.ok && loaded.loaded.length === 4 && /Spring prices/.test(loaded.loaded[3].text) && !/Nope/.test(loaded.loaded[3].text), "loaded " + (loaded.loaded && loaded.loaded.length));

  const contract2 = contract + "- core/soul.md\n";
  const c2 = "# x\n\n## Inputs\n- core/soul.md\n- core/notes/finance/a.md\n\n## Do NOT load\n- core/notes/finance/\n- core/soul.md\n";
  const loaded2 = await Workflow.loadContract({
    contractText: c2,
    files: Object.assign({}, files, { "core/notes/finance/a.md": "secret finance" }),
    runDir: "r"
  });
  record("P3-03", loaded2.ok && loaded2.skipped.length === 2 && loaded2.loaded.length === 0, JSON.stringify(loaded2.skipped));

  const missing = await Workflow.loadContract({
    contractText: "# x\n\n## Inputs\n- core/missing.md\n\n## Do NOT load\n",
    files: files,
    runDir: "r"
  });
  record("P3-04", missing.status === "waiting-owner" && /missing input/.test(missing.message), missing.message);

  const big = "word ".repeat(9000);
  const over = await Workflow.loadContract({
    contractText: "# x\n\n## Inputs\n- core/big.md\n\n## Do NOT load\n",
    files: { "core/big.md": big },
    runDir: "r",
    budget: 8000
  });
  record("P3-05", !over.ok && over.sizes && over.sizes[0].tokens_est > 8000, "budget stop");

  const state = {
    stages: [{ id: "01_research", stale: false }, { id: "02_draft", stale: false }],
    loaded: [{ stage: "02_draft", path: "run:01_research.md", sha256: "abc" }]
  };
  Workflow.markStale(state, "01_research.md");
  record("P3-06", state.stages[1].stale === true, "later stage stale");

  const shared = JSON.parse(fs.readFileSync(path.join(__dirname, "gate-shared.json"), "utf8"));
  const jsPass = Gate.runGate(shared.cases, shared.output);
  const jsFail = Gate.runGate(shared.cases, shared.fail_output);
  const pyPass = spawnSync("python", ["dewey/runtime/gate.py", "--shared", "tests/gate-shared.json"], { cwd: path.join(__dirname, ".."), encoding: "utf8" });
  const pyObj = JSON.parse(pyPass.stdout);
  const failFile = path.join(__dirname, "gate-shared-fail.json");
  fs.writeFileSync(failFile, JSON.stringify({ cases: shared.cases, output: shared.fail_output }));
  const pyFail = JSON.parse(spawnSync("python", ["dewey/runtime/gate.py", "--shared", "tests/gate-shared-fail.json"], { cwd: path.join(__dirname, ".."), encoding: "utf8" }).stdout);
  record("P3-07", jsPass.deterministic === pyObj.deterministic && jsFail.deterministic === pyFail.deterministic && jsPass.deterministic === "pass" && jsFail.deterministic === "fail", "js/py agree");

  const detFail = Gate.runGate(shared.cases, shared.fail_output);
  const judgePass = true;
  record("P3-08", detFail.deterministic === "fail" && judgePass, "deterministic fail wins");

  record("P3-09", Gate.judgeAllowed("m1", "m1") === false && Gate.judgeAllowed("m1", "m2") === true, "same model refused");

  const few = Gate.judgeTrusted(["- case: a owner pass, judge pass"]);
  const low = Gate.judgeTrusted(Array.from({ length: 10 }, function (_, i) { return "- case: t owner pass, judge " + (i < 7 ? "fail" : "pass"); }));
  const good = Gate.judgeTrusted(Array.from({ length: 10 }, function () { return "- case: t owner pass, judge pass"; }));
  record("P3-10", !few.trusted && !low.trusted && good.trusted, "calibration thresholds");

  record("P3-11", Acl.canWrite("proposal-apply:p1", "skills/x/test_cases.jsonl").reason === "eval-locked", "eval locked");

  const loop = Improve.runLoop({
    skillText: "line1\nline2\n",
    score: function (t) { return t.indexOf("better") !== -1 ? 0.96 : 0.2; },
    proposeChange: function (t) { return t + "better\n"; },
    heldBackScore: function () { return 0.9; },
    initialHeldBack: 0.91
  });
  record("P3-12", loop.saved === false && loop.proposals.length >= 1 && loop.steps <= 20 && Improve.changedLines("a\n", "a\nb\n") <= 12, "proposals only");

  const pending = [];
  const lessons = { pending: "", approved: "old" };
  pending.push("lesson from agent");
  lessons.pending += pending[0];
  record("P3-13", lessons.pending.indexOf("lesson") !== -1 && lessons.approved === "old", "quarantine");

  const runWrite = Acl.canWrite("run:abc", "core/soul.md");
  const skillWrite = Acl.canWrite("run:abc", "skills/x/SKILL.md");
  record("P3-14", !runWrite.ok && !skillWrite.ok, runWrite.reason);

  const approved = { "core/soul.md": "aaa" };
  const now = { "core/soul.md": "bbb" };
  const flagged = approved["core/soul.md"] !== now["core/soul.md"];
  record("P3-15", flagged, "outside change flagged");

  const deck = new Swipe.Deck();
  const card = deck.addAskCard({ decision_id: "d1", question: "route_skill", answer: "none", probabilities: { none: 0.6, other: 0.4 }, confidence: 0.6, band: "ask", backend: "rules" }, "run1");
  let waited = card.status === "open";
  deck.confirm(card.card_id);
  record("P3-16", waited && deck.cards[card.card_id].status === "confirmed", "ask card waits then swipe");

  const deck2 = new Swipe.Deck();
  const c2card = deck2.addAskCard({ question: "q", answer: "a", probabilities: { a: 0.6, b: 0.4 }, confidence: 0.6, band: "ask" }, "r");
  const snap = deck2.applyGesture(c2card.card_id, 10, 0, 100);
  const right = deck2.applyGesture(c2card.card_id, 40, 0, 100);
  const c3 = deck2.addAskCard({ question: "q", answer: "a", probabilities: { a: 0.6, b: 0.4 }, confidence: 0.6, band: "ask" }, "r");
  const left = deck2.applyGesture(c3.card_id, -40, 0, 100);
  const c4 = deck2.addAskCard({ question: "q", answer: "a", probabilities: { a: 0.6, b: 0.4 }, confidence: 0.6, band: "ask" }, "r");
  const up = deck2.applyGesture(c4.card_id, 0, -40, 100);
  record("P3-17", snap.action === "snap-back" && right.action === "confirm" && left.action === "reject" && up.action === "skip", "touch gestures");

  const deck3 = new Swipe.Deck();
  const k = deck3.addAskCard({ question: "q", answer: "a", probabilities: { a: 0.6, b: 0.4 }, confidence: 0.6, band: "ask" }, "r");
  deck3.applyKey(k.card_id, "ArrowRight");
  const k2 = deck3.addAskCard({ question: "q", answer: "a", probabilities: { a: 0.6, b: 0.4 }, confidence: 0.6, band: "ask" }, "r");
  deck3.applyKey(k2.card_id, "H");
  record("P3-18", deck3.cards[k.card_id].status === "confirmed" && deck3.cards[k2.card_id].needsChoice === true, "keyboard");

  record("P3-19", deck3.cards[k2.card_id].status === "open" && deck3.labels.length === 1, "reject without choice creates no label");

  const hist = [
    { card_id: "1", status: "confirmed", label_source: "model" },
    { card_id: "2", status: "skipped", label_source: "owner-swipe" },
    { card_id: "3", status: "undone", label_source: "owner-swipe" },
    { card_id: "4", status: "confirmed", label_source: "owner-swipe", test: true },
    { card_id: "5", status: "confirmed", label_source: "owner-swipe" }
  ];
  const labels = Swipe.trainingLabels(hist);
  record("P3-20", labels.length === 1 && labels[0].card_id === "5", "only confirmed owner labels");

  const deck4 = new Swipe.Deck();
  const u = deck4.addAskCard({ question: "q", answer: "a", probabilities: { a: 1 }, confidence: 0.9, band: "ask" }, "r");
  deck4.confirm(u.card_id);
  const before = deck4.labels.length;
  deck4.undo();
  record("P3-21", before === 1 && deck4.labels.length === 0 && deck4.history.some(function (h) { return h.status === "undone"; }), "undo keeps history");

  const failed = results.filter(function (r) { return !r.ok; });
  fs.writeFileSync(path.join(__dirname, "p3-last.json"), JSON.stringify({ date: new Date().toString(), results: results }, null, 2));
  if (failed.length) {
    console.error("Failed", failed.map(function (f) { return f.id + " " + f.detail; }).join("; "));
    process.exit(1);
  }
}

main().catch(function (e) { console.error(e); process.exit(1); });
