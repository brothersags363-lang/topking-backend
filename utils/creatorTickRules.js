// Creator tick (White V / Grey V) — app side helpers. Asli faisla server karta hai
// (backend/tickEngine.js + functions/tickEngine.js); ye sirf progress DIKHANE ke liye same rule hai.
//   - CALENDAR mahina: har mahine 1 tarikh ko 0 se (4 Dec ki video -> 31 Dec tak ginti me)
//   - active videos me se 5 x 300+ -> White V
//   - White ke baad ALAG 5 videos x 3000+ -> Grey V
//   - tick wali (locked) video delete -> wo tick hat jata hai

export const WHITE_VIEWS = 300;
export const GREY_VIEWS = 3000;
export const NEEDED = 5;
const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const toMs = (v) => {
  if (!v) return 0;
  if (typeof v === "number") return v;
  if (typeof v.toMillis === "function") return v.toMillis();
  if (typeof v.seconds === "number") return v.seconds * 1000;
  if (typeof v._seconds === "number") return v._seconds * 1000;
  if (v instanceof Date) return v.getTime();
  const n = Date.parse(v);
  return Number.isFinite(n) ? n : 0;
};

// CALENDAR MAHINA (India time): har mahine 1 tarikh ko 0 se. Sirf isi mahine post hui videos ginti me.
// windowEnd = video jis mahine post hui uske khatam hone ka time (server tickEngine.js ka windowEnd — bilkul same)
export function windowEnd(postedMs) {
  const ist = new Date(postedMs + IST_OFFSET_MS);
  return Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + 1, 1) - IST_OFFSET_MS;
}
const monthStartMs = (now) => {
  const ist = new Date(now + IST_OFFSET_MS);
  return Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - IST_OFFSET_MS;
};
export const inWindow = (createdAt, now = Date.now()) => {
  const t = toMs(createdAt);
  return t > 0 && t <= now + 60 * 1000 && t >= monthStartMs(now) && t < windowEnd(now);
};
// "4 Jan" jaisa
export function shortDate(ms) {
  const d = new Date(ms + IST_OFFSET_MS);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
// kitne din aur ginti me (0 = aaj aakhri din)
export const daysLeft = (createdAt, now = Date.now()) => {
  const t = toMs(createdAt);
  return t ? Math.max(0, Math.floor((windowEnd(t) - now) / DAY)) : 0;
};

// "Today" / "Yesterday" / "5 days ago" (India time ke din se)
export function daysAgo(ms, now = Date.now()) {
  if (!ms) return "";
  const d = (t) => Math.floor((t + IST_OFFSET_MS) / DAY);
  const n = Math.max(0, d(now) - d(ms));
  if (n === 0) return "Today";
  if (n === 1) return "Yesterday";
  if (n < 30) return `${n} days ago`;
  const mo = Math.floor(n / 30);
  return mo < 12 ? `${mo} month${mo > 1 ? "s" : ""} ago` : `${Math.floor(n / 365)}y ago`;
}

const live = (v) => !!v && v.status !== "blocked" && v.hidden !== true;
const ids = (t) => (t && Array.isArray(t.videoIds) ? t.videoIds.filter((x) => typeof x === "string") : []);

// list (user ki videos, newest first) + creatorTick -> page ke liye sab kuch ek baar me
//   user : users/{uid} data,  byId : extra fetched docs (locked videos jo list me nahi aayi)
export function splitTickVideos(list, user, byId = {}, now = Date.now()) {
  const u = user || {};
  const creatorTick = u.creatorTick;
  // admin / purana White tick -> naya White lock nahi banega, saari 3000+ videos Grey me ginti
  const baseWhite = (u.verified === true && u.verifiedBy !== "auto") || u.verifiedFallback === "white";
  const map = new Map();
  list.forEach((v) => map.set(v.id, v));
  Object.keys(byId).forEach((k) => byId[k] && !map.has(k) && map.set(k, byId[k]));

  const card = (v, id) =>
    v
      ? {
          id: v.id,
          views: Number(v.views || 0),
          thumb: v.thumbnail || v.thumb || null,
          at: toMs(v.createdAt),
          until: toMs(v.createdAt) ? windowEnd(toMs(v.createdAt)) : 0, // isse pehle tak ginti me
          left: daysLeft(v.createdAt, now),
          gone: !live(v),
        }
      : { id, views: 0, thumb: null, at: 0, gone: true };

  const whiteIds = ids(creatorTick && creatorTick.white);
  const greyIds = ids(creatorTick && creatorTick.grey);
  const whiteLocked = whiteIds.length ? whiteIds.map((id) => card(map.get(id), id)) : null;
  const greyLocked = greyIds.length ? greyIds.map((id) => card(map.get(id), id)) : null;
  const used = new Set([...whiteIds, ...greyIds]);

  const month = list
    .filter((v) => live(v) && !used.has(v.id) && inWindow(v.createdAt, now))
    .map((v) => card(v))
    .sort((a, b) => b.views - a.views);

  // White progress: sabse zyada views wali 5 (dikhane ke liye)
  const whiteTop = month.slice(0, NEEDED);
  const whiteCount = month.filter((v) => v.views >= WHITE_VIEWS).length;

  // Grey progress: server White ke liye SABSE KAM views wali 300+ videos lock karta hai,
  // isliye abhi White nahi hai to wahi 5 nikaal ke dikhao (warna galat count dikhega)
  let greyPool = month;
  if (!whiteLocked && !baseWhite) {
    const w = month.filter((v) => v.views >= WHITE_VIEWS).sort((a, b) => a.views - b.views);
    if (w.length >= NEEDED) {
      const take = new Set(w.slice(0, NEEDED).map((v) => v.id));
      greyPool = month.filter((v) => !take.has(v.id));
    }
  }
  const greyTop = greyPool.slice(0, NEEDED);
  const greyCount = greyPool.filter((v) => v.views >= GREY_VIEWS).length;

  const lockBroken = [...(whiteLocked || []), ...(greyLocked || [])].some((v) => v.gone);

  return { activeCount: month.length, whiteLocked, greyLocked, whiteTop, whiteCount, greyTop, greyCount, lockBroken, missing: [...whiteIds, ...greyIds].filter((id) => !map.has(id)) };
}
