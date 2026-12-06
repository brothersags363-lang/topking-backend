// components/live/liveGameServer.js
// Greedy + Teen Patti dono ye helper use karte hain:
//  1) server clock sync  -> room ke sabhi players ka round/timer same chalta hai (phone ki ghadi galat ho tab bhi)
//  2) callSettle         -> settleLiveGame ko safe retry ke saath bulata hai (server idempotent hai, double payout nahi)
import { getFunctions, httpsCallable } from '@react-native-firebase/functions';
import { getApp } from '@react-native-firebase/app';

// Cloud Function ka region. functions/index.js ke REGION se SAME rakho.
export const FUNCTIONS_REGION = 'us-central1';

let fns = null;
const callables = {};
const callable = (name) => {
  // NATIVE: login ka token native SDK khud bhejta hai
  if (!fns) fns = getFunctions(getApp(), FUNCTIONS_REGION);
  if (!callables[name]) callables[name] = httpsCallable(fns, name);
  return callables[name];
};

// ---- server clock ----
let offsetMs = 0;
export const syncNow = () => Date.now() + offsetMs;

const noteServerTime = (serverNow, sentAt, recvAt) => {
  if (!Number.isFinite(serverNow)) return;
  const est = serverNow - (sentAt + recvAt) / 2; // network delay ka aadha hissa hata ke
  // chhote hilne se timer na kude; sirf tab badlo jab 300ms se zyada farak ho
  if (Math.abs(est - offsetMs) > 300) offsetMs = est;
};

export async function syncServerClock() {
  try {
    const sent = Date.now();
    const res = await callable('getServerTime')({});
    noteServerTime(res?.data?.now, sent, Date.now());
  } catch (_) { /* optional: fail ho to bhi game chalega */ }
}

// ---- GAME SWITCH (server se band/chalu) ----
// Firestore config/games { greedy, teenPatti } -> getServerTime ke jawab me aata hai.
// Server se 'true' aaye tabhi game dikhta hai; fail / purana server = band. 2 min cache.
let switchCache = { at: 0, val: { greedy: false, teenPatti: false }, job: null }; // DEFAULT: BAND
export async function getGameSwitch() {
  if (switchCache.job) return switchCache.job;
  if (Date.now() - switchCache.at < 2 * 60 * 1000) return switchCache.val;
  switchCache.job = (async () => {
    try {
      const sent = Date.now();
      const res = await callable('getServerTime')({});
      noteServerTime(res?.data?.now, sent, Date.now());
      const g = res?.data?.games;
      if (g && typeof g === 'object') switchCache.val = { greedy: g.greedy === true, teenPatti: g.teenPatti === true };
    } catch (_) {}
    switchCache.at = Date.now();
    switchCache.job = null;
    return switchCache.val;
  })();
  return switchCache.job;
}

// ---- settlement ----
const RETRYABLE = /unavailable|deadline-exceeded|internal|unknown|aborted|network/i;

export async function callSettle(payload, tries = 3) {
  const fn = callable('settleLiveGame');
  let lastErr;
  for (let i = 0; i < tries; i++) {
    const sent = Date.now();
    try {
      const res = await fn(payload);
      const data = res?.data || {};
      noteServerTime(data.serverNow, sent, Date.now());
      return data;
    } catch (e) {
      lastErr = e;
      console.log('[settleLiveGame] error:', e?.code, e?.message);
      if (!RETRYABLE.test(`${e?.code || ''} ${e?.message || ''}`)) break;
      await new Promise((r) => setTimeout(r, 500 * (i + 1)));
    }
  }
  throw lastErr;
}

export function friendlyError(e) {
  const code = String(e?.code || '');
  const msg = String(e?.message || '');
  if (/turned off/i.test(String(e?.message || ''))) return 'This game is turned off right now.';
  if (/not-found/.test(code)) return 'Game server not deployed (settleLiveGame not found). Run firebase deploy --only functions. [' + code + ']';
  if (/unauthenticated/.test(code)) return 'Login expired. Please reopen the app. [' + code + ']';
  if (/expired/i.test(msg)) return 'The round has ended. Place your bet in the next round.';
  if (/Not enough/i.test(msg)) return 'Not enough Stars.';
  if (/Wallet not found/i.test(msg)) return 'Wallet document not found (wallets/<uid>). [' + code + ']';
  if (/unavailable|deadline|network/i.test(`${code} ${msg}`)) return 'Internet is slow or the server can\'t be reached. Your Stars were not changed. [' + code + ']';
  return (msg || 'The round was not settled. Your Stars were not changed.') + (code ? ' [' + code + ']' : '');
}
