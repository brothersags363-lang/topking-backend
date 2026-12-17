// =====================================================
// MESSAGES > Followers / Comments / Likes ka "dekh liya" time (har type ka alag)
// Row par click -> us type ka count TURANT 0, aur app band-chalu karne par bhi 0 hi rahe.
// Server par isRead likhna slow / fail ho jaye tab bhi count wapas nahi aata:
// count sirf us time ke BAAD aayi nayi notifications ka hi hota hai.
// =====================================================
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = (uid) => 'notif_seen_v1_' + uid;
const mem = {}; // uid -> { follow: ms, comment: ms, like: ms }
const listeners = new Set();

export function peekSeen(uid) {
  return (uid && mem[uid]) || null;
}

export async function loadSeen(uid) {
  if (!uid) return {};
  if (mem[uid]) return mem[uid];
  let v = {};
  try {
    v = JSON.parse((await AsyncStorage.getItem(KEY(uid))) || '{}') || {};
  } catch (e) {
    v = {};
  }
  mem[uid] = { ...v, ...(mem[uid] || {}) };
  return mem[uid];
}

export function markSeen(uid, type) {
  if (!uid || !type) return;
  mem[uid] = { ...(mem[uid] || {}), [type]: Date.now() };
  AsyncStorage.setItem(KEY(uid), JSON.stringify(mem[uid])).catch(() => {});
  listeners.forEach((l) => {
    try { l(uid); } catch (e) {}
  });
}

export function onSeenChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// Server (users/{uid}.notifSeen) se aaya samay jodo - bada wala rakho
// (app dobara install / doosra phone: purani unread ginti wapas na aaye)
export function mergeSeen(uid, obj) {
  if (!uid || !obj || typeof obj !== 'object') return;
  const cur = { ...(mem[uid] || {}) };
  let changed = false;
  Object.keys(obj).forEach((t) => {
    const v = Number(obj[t]) || 0;
    if (v > (Number(cur[t]) || 0)) { cur[t] = v; changed = true; }
  });
  if (!changed) return;
  mem[uid] = cur;
  AsyncStorage.setItem(KEY(uid), JSON.stringify(cur)).catch(() => {});
  listeners.forEach((l) => { try { l(uid); } catch (e) {} });
}
