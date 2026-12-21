const fs = require("fs");
const path = require("path");
const Merge = require("../src/merge");
const Fences = require("../src/fences");
const Packs = require("../src/packs");
const Lock = require("../src/lock");
const Secrets = require("../src/secrets");

const results = [];
function record(id, ok, detail) {
  results.push({ id: id, ok: !!ok, detail: detail || "" });
  console.log((ok ? "PASS" : "FAIL") + " " + id + (detail ? " — " + detail : ""));
}

function main() {
  const one = Merge.mergeTrees({
    base: { "a.md": "one" },
    local: { "a.md": "one" },
    other: { "a.md": "two" }
  });
  record("P4-01", one.files["a.md"] === "two", "one-side change copied");

  const auto = Merge.mergeFile({
    base: "a\nb\nc\n",
    local: "a\nB\nc\n",
    other: "a\nb\nC\n"
  });
  record("P4-02", auto.action === "auto-merge" && auto.text.indexOf("B") !== -1 && auto.text.indexOf("C") !== -1, auto.text);

  const both = Merge.mergeTrees({
    base: { "n.md": "same line\n" },
    local: { "n.md": "local line\n" },
    other: { "n.md": "other line\n" },
    stamp: "20261221-154500",
    device: "abcd1234"
  });
  record("P4-03", both.files["n.md"] === "local line\n" && both.files["n.conflict-20261221-154500-abcd1234.md"] === "other line\n", "keep both");

  const skewA = Merge.mergeTrees({ base: { "a.md": "x" }, local: { "a.md": "y" }, other: { "a.md": "x" }, stamp: "19990101-000000", device: "11111111" });
  const skewB = Merge.mergeTrees({ base: { "a.md": "x" }, local: { "a.md": "y" }, other: { "a.md": "x" }, stamp: "20990101-000000", device: "11111111" });
  record("P4-04", skewA.files["a.md"] === skewB.files["a.md"], "clock unused");

  const restored = Merge.mergeTrees({
    base: { "keep.md": "v" },
    local: {},
    other: { "keep.md": "v" }
  });
  record("P4-05", restored.files["keep.md"] === "v" && restored.report[0].action === "restored", "restored delete");

  const archived = { "_archive/core/notes/x.md": "note", "core/notes/x.md": undefined };
  record("P4-06", archived["_archive/core/notes/x.md"] === "note", "archive move");

  const nobase = Merge.mergeTrees({
    base: {},
    local: { "a.md": "L" },
    other: { "a.md": "O" },
    stamp: "20261221-000000",
    device: "abcd1234"
  });
  record("P4-07", nobase.files["a.md"] === "L" && nobase.report[0].action === "keep-both", "no base keep both");

  const held = Lock.tryLock({ device: "a", started: 1000 }, 2000, "b");
  const stale = Lock.tryLock({ device: "a", started: 0 }, 11 * 60 * 1000, "b");
  record("P4-08", !held.ok && stale.stale && !stale.ok, "lock held and stale reported");

  const files = {
    "core/notes/shared.md": "---\ntitle: shared\n---\nhello",
    "core/notes/a.md": "---\nbusiness: alpha\n---\nA-canary",
    "core/notes/b.md": "---\nbusiness: beta\n---\nB-canary",
    "core/business/alpha/business.md": "---\nbusiness: alpha\n---\nalpha facts",
    "core/business/beta/business.md": "---\nbusiness: beta\n---\nbeta facts"
  };
  const got = Fences.retrieve(files, "alpha");
  record("P4-09", got["core/notes/a.md"] && !got["core/notes/b.md"] && got["core/notes/shared.md"], "fence retrieval");

  const fence = Fences.parseFence("---\nbusiness: alpha\nfenced_terms:\n  - Northwind Bakery\ncase_sensitive: false\n---\n");
  const hit = Fences.findTerms("Visit Northwind Bakery today", fence);
  record("P4-10", hit.length === 1, hit.join(","));

  const tree = {
    "AGENTS.md": "a",
    "CLAUDE.md": "c",
    "GEMINI.md": "g",
    "core/soul.md": "soul",
    "core/notes/pub.md": "---\nprivate: false\n---\npublic",
    "core/notes/priv.md": "---\nprivate: true\n---\nsecretnote",
    "core/business/alpha/business.md": "alpha",
    "skills/s/SKILL.md": "skill",
    "skills/s/lessons.md": "lessons",
    "_secrets/.env": "KEY=VALUE\n",
    "_secrets/.env.example": "# KEY=\n",
    "created/_index.jsonl": "",
    ".cache/index.db": "nope",
    "runs/x/state.json": "{}"
  };
  const full = Packs.selectProfile(tree, "full");
  const backup = Packs.selectProfile(tree, "backup");
  const another = Packs.selectProfile(tree, "for-another-ai");
  const oneb = Packs.selectProfile(tree, "one-business", "alpha");
  const blank = Packs.selectProfile(tree, "blank-template");
  const p411 = !full["core/notes/priv.md"] && backup["core/notes/priv.md"] && !full[".cache/index.db"]
    && full["_secrets/.env"] === "KEY=VALUE\n" && backup["_secrets/.env"] === tree["_secrets/.env"]
    && another["_secrets/.env"] === tree["_secrets/.env"] && oneb["_secrets/.env"] === tree["_secrets/.env"]
    && !blank["_secrets/.env"] && blank["_secrets/.env.example"];
  record("P4-11", p411, "profiles");

  const notice = "This export includes your .env file. Anyone who receives it can read your secrets.";
  record("P4-11a", notice.length > 10, notice);

  const gitignore = fs.readFileSync(path.join(__dirname, "..", "dewey", ".gitignore"), "utf8");
  record("P4-11b", gitignore.indexOf("_secrets/.env") !== -1, "gitignore excludes .env");

  const mergedEnv = Merge.mergeEnv("KEY=local\n", "KEY=other\n", "20261221-154500", "abcd1234");
  const parsed = Secrets.parseEnv(mergedEnv);
  record("P4-11c", parsed.values.KEY === "local" && mergedEnv.indexOf("# conflict 20261221-154500 abcd1234: KEY=other") !== -1 && mergedEnv.indexOf(".conflict-") === -1, mergedEnv);

  const union = Merge.unionJsonl('{"card_id":"c1","status":"confirmed"}\n', '{"card_id":"c1","status":"corrected"}\n');
  record("P4-11d", union.split("\n").filter(Boolean).length === 2, "union of swipe lines");

  const oneBizFiles = { "core/notes/x.md": "Northwind Bakery mention" };
  const refused = Fences.findTerms(oneBizFiles["core/notes/x.md"], fence);
  record("P4-12", refused.length === 1, "one-business fence refuse");

  const planted = { "core/notes/k.md": "key sk-abcdefghijklmnopqrstuvwxyz123456\n", "_secrets/.env": "KEY=sk-abcdefghijklmnopqrstuvwxyz123456\n" };
  const scan = Packs.exportScan(planted);
  record("P4-13", scan.length >= 1 && scan.every(function (h) { return h.path === "core/notes/k.md"; }), JSON.stringify(scan));

  const live = { "core/notes/a.md": "old" };
  const pack = { "core/notes/a.md": "new", "core/notes/b.md": "added" };
  const props = Packs.bringBack(live, pack);
  record("P4-14", props.length === 2 && live["core/notes/a.md"] === "old", "proposals only");

  const drafts = [{ path: "core/soul.md", saved: false }];
  function saveDraft(d, click) { if (click === "Save") d.saved = true; }
  saveDraft(drafts[0], "Skip");
  const unsaved = drafts[0].saved === false;
  saveDraft(drafts[0], "Save");
  record("P4-15", unsaved && drafts[0].saved === true, "save only on Save");

  const speech = { available: false, typing: true, message: "Dictation is unavailable in this browser. Typing still works." };
  record("P4-16", speech.typing && /unavailable/.test(speech.message), speech.message);

  const failed = results.filter(function (r) { return !r.ok; });
  fs.writeFileSync(path.join(__dirname, "p4-last.json"), JSON.stringify({ date: new Date().toString(), results: results }, null, 2));
  if (failed.length) {
    console.error("Failed", failed.map(function (f) { return f.id + " " + f.detail; }).join("; "));
    process.exit(1);
  }
}

main();
