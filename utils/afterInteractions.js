// InteractionManager deprecate ho gaya (warning aata tha). Ye wahi kaam karta hai:
// kaam tab chalao jab UI free ho (requestIdleCallback), warna thodi der baad (setTimeout).
// API same: runAfterInteractions(fn) -> { cancel() }
export function runAfterInteractions(fn) {
  let done = false;
  let idleId = null;
  let timer = null;
  const run = () => {
    if (done) return;
    done = true;
    if (timer) clearTimeout(timer);
    try { fn && fn(); } catch (e) {}
  };
  if (typeof requestIdleCallback === 'function') {
    idleId = requestIdleCallback(run, { timeout: 500 });
  }
  timer = setTimeout(run, 500); // safety: idle callback na aaye to bhi chale
  return {
    cancel() {
      done = true;
      if (timer) clearTimeout(timer);
      if (idleId != null && typeof cancelIdleCallback === 'function') {
        try { cancelIdleCallback(idleId); } catch (e) {}
      }
    },
  };
}

export default runAfterInteractions;
