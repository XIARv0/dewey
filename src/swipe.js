(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweySwipe = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  const Hash = (typeof module === "object" && module.exports) ? require("./hash") : root.DeweyHash;
  const Secrets = (typeof module === "object" && module.exports) ? require("./secrets") : root.DeweySecrets;

  function Deck() {
    this.cards = {};
    this.history = [];
    this.labels = [];
    this.last = null;
  }
  Deck.prototype.addAskCard = function (decision, runId) {
    const card = {
      card_id: "c_" + Hash.randomHex(4),
      decision_id: decision.decision_id,
      run_id: runId,
      kind: "review",
      question_id: decision.question,
      type: "choice",
      options: Object.keys(decision.probabilities || {}),
      proposed: decision.answer,
      probabilities: decision.probabilities,
      confidence: decision.confidence,
      band: decision.band,
      backend: decision.backend,
      status: "open",
      private: false,
      test: false
    };
    this.cards[card.card_id] = card;
    this.history.push(Object.assign({}, card));
    return card;
  };
  const SKILL_REASONS = ["too long", "too short", "wrong tone", "missing step", "wrong facts", "not what I asked", "other"];
  // A card that asks "is this output from skill X right?". Not used to train the decision model.
  Deck.prototype.addSkillCard = function (o) {
    const card = {
      card_id: "c_" + Hash.randomHex(4),
      kind: "skill-output",
      skill: o.skill,
      question_id: "skill:" + o.skill,
      type: "choice",
      options: SKILL_REASONS.slice(),
      proposed: "good",
      input: String(o.input || ""),
      output: String(o.output || ""),
      note: "",
      checks: o.checks || null,
      source: o.source || "pasted",
      run_id: o.runId || null,
      status: "open",
      private: !!o.private,
      test: false
    };
    this.cards[card.card_id] = card;
    this.history.push(Object.assign({}, card));
    return card;
  };
  Deck.prototype.confirm = function (cardId) {
    const card = this.cards[cardId];
    card.status = "confirmed";
    card.owner_label = card.proposed;
    card.label_source = "owner-swipe";
    this._maybeLabel(card);
    this.last = { card_id: cardId, prev: "open" };
    this.history.push(Object.assign({}, card));
    return card;
  };
  Deck.prototype.reject = function (cardId) {
    const card = this.cards[cardId];
    card.status = "open";
    card.needsChoice = true;
    this.history.push(Object.assign({}, card, { status: "rejected-awaiting-choice" }));
    return card;
  };
  Deck.prototype.choose = function (cardId, option) {
    const card = this.cards[cardId];
    if (!card.needsChoice) return card;
    card.status = "corrected";
    card.owner_label = option;
    card.label_source = "owner-swipe";
    card.needsChoice = false;
    this._maybeLabel(card);
    this.last = { card_id: cardId, prev: "open" };
    this.history.push(Object.assign({}, card));
    return card;
  };
  Deck.prototype.skip = function (cardId) {
    const card = this.cards[cardId];
    card.status = "skipped";
    this.history.push(Object.assign({}, card));
    return card;
  };
  Deck.prototype.undo = function () {
    if (!this.last) return null;
    const card = this.cards[this.last.card_id];
    card.status = "undone";
    card.owner_label = null;
    card.label_source = null;
    this.labels = this.labels.filter(function (l) { return l.card_id !== card.card_id; });
    this.history.push(Object.assign({}, card, { status: "undone" }));
    this.last = null;
    return card;
  };
  Deck.prototype._maybeLabel = function (card) {
    if (card.test) return;
    if (card.status !== "confirmed" && card.status !== "corrected") return;
    if (!card.owner_label) return;
    if (Secrets.scan(JSON.stringify(card)).length) return;
    this.labels.push({ card_id: card.card_id, question_id: card.question_id, label: card.owner_label, source: "owner-swipe" });
  };
  Deck.prototype.applyGesture = function (cardId, dx, dy, width) {
    const ax = Math.abs(dx), ay = Math.abs(dy);
    if (ax < width * 0.3 && ay < width * 0.3) return { action: "snap-back" };
    if (ay > ax && dy < 0) return { action: "skip", card: this.skip(cardId) };
    if (dx > 0) return { action: "confirm", card: this.confirm(cardId) };
    return { action: "reject", card: this.reject(cardId) };
  };
  Deck.prototype.applyKey = function (cardId, key) {
    if (key === "ArrowRight" || key === "l" || key === "L") return this.confirm(cardId);
    if (key === "ArrowLeft" || key === "h" || key === "H") return this.reject(cardId);
    if (key === "ArrowDown" || key === "s" || key === "S") return this.skip(cardId);
    if (key === "z" || key === "Z") return this.undo();
    if (/^[1-9]$/.test(key)) {
      const card = this.cards[cardId];
      const opt = card.options[Number(key) - 1];
      if (opt) return this.choose(cardId, opt);
    }
    return this.cards[cardId];
  };

  function trainingLabels(history) {
    const latest = {};
    history.forEach(function (c) { latest[c.card_id] = c; });
    return Object.keys(latest).map(function (id) { return latest[id]; }).filter(function (c) {
      return (c.status === "confirmed" || c.status === "corrected") && c.label_source === "owner-swipe" && !c.test && c.kind !== "skill-output";
    });
  }

  return { Deck: Deck, trainingLabels: trainingLabels, SKILL_REASONS: SKILL_REASONS };
});
