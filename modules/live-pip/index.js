// modules/live-pip/index.js
// Android Picture-in-Picture (app se bahar bhi live ka chhota window).
// Purane APK me native hissa nahi hota -> sab functions chupchap kuch nahi karte (crash nahi).
let Native = null;
try {
  const { requireOptionalNativeModule } = require('expo');
  Native = requireOptionalNativeModule('LivePip');
} catch (_) {
  Native = null;
}

export const isPipAvailable = () => {
  try { return !!(Native && Native.isSupported()); } catch (_) { return false; }
};

// on = true: Home dabate hi live chhote window me chala jaye. w/h = window ka shape.
export function setPipEnabled(on, w = 9, h = 16) {
  try { Native && Native.setEnabled(!!on, Math.max(1, w | 0), Math.max(1, h | 0)); } catch (_) {}
}

export function enterPip() {
  try { Native && Native.enter(); } catch (_) {}
}

// cb({ inPip, dismissed }) -> dismissed = user ne window ka ✕ dabaya / neeche phenka
export function addPipListener(cb) {
  if (!Native || typeof Native.addListener !== 'function') return { remove() {} };
  try {
    return Native.addListener('onPipChange', cb);
  } catch (_) {
    return { remove() {} };
  }
}
