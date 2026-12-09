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
