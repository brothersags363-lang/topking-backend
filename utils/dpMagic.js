// =====================================================
// DP MAGIC GIFT - signal
// Kisi bhi live screen me gift aaye (apna ya doosre ka), GiftLayer / combo yahan bata deta hai:
//   maybeDpMagic({ giftId, senderId, senderName, senderImg, receiverId, receiverName, receiverImg })
// Sirf giftId === 'dpmagic' par chalta hai. Ek hi combo (lagatar tap) par ek hi baar (11 sec me).
// Player (components/live/DpMagicPlayer.js) app ke root par ek hi jagah laga hai.
// =====================================================
export const DP_MAGIC_ID = 'dpmagic';
export const DP_MAGIC_MS = 11000;

const subs = new Set();
const recent = new Map(); // key -> time

export function onDpMagic(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

export function maybeDpMagic(data) {
  if (!data || String(data.giftId) !== DP_MAGIC_ID) return;
  const key = `${data.senderId || data.senderName || 's'}_${data.receiverId || data.receiverName || 'r'}`;
  const now = Date.now();
  const last = recent.get(key) || 0;
  if (now - last < DP_MAGIC_MS) return; // combo ke x2, x3 par dobara nahi
  recent.set(key, now);
  if (recent.size > 50) recent.clear();
  subs.forEach((f) => { try { f(data); } catch (_) {} });
}
