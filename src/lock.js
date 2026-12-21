(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.DeweyLock = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function tryLock(current, now, device) {
    if (current && current.started != null && now - current.started < 10 * 60 * 1000) {
      return { ok: false, reason: "lock held" };
    }
    if (current && current.started != null && now - current.started >= 10 * 60 * 1000) {
      return { ok: false, reason: "stale lock reported, not removed", stale: true };
    }
    return { ok: true, lock: { device: device, started: now } };
  }
  return { tryLock: tryLock };
});
