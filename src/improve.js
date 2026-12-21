(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyImprove = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function changedLines(a, b) {
    const aa = String(a).split("\n");
    const bb = String(b).split("\n");
    let n = 0;
    const max = Math.max(aa.length, bb.length);
    for (let i = 0; i < max; i++) if (aa[i] !== bb[i]) n++;
    return n;
  }

  function runLoop(opts) {
    let working = opts.skillText;
    const proposals = [];
    let steps = 0;
    let rate = opts.score(working);
    while (steps < 20 && rate < 0.95) {
      steps++;
      const candidate = opts.proposeChange(working, steps);
      if (changedLines(working, candidate) > 12) continue;
      const next = opts.score(candidate);
      if (next > rate) {
        working = candidate;
        rate = next;
        proposals.push({ kind: "improve", content: working, step: steps });
      }
    }
    const held = opts.heldBackScore(working);
    return {
      workingCopy: working,
      proposals: proposals,
      steps: steps,
      pass_rate: rate,
      held_back: held,
      overfitting: held < (opts.initialHeldBack || held),
      saved: false
    };
  }

  return { runLoop: runLoop, changedLines: changedLines };
});
