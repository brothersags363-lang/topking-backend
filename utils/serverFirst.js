// =====================================================================
// SERVER PEHLE, PHONE BACKUP (Instagram / TikTok jaisa tez khulna)
//
// Kuch phones par Firestore ki seedhi query (profile videos, followers count, room doc)
// 10 sec se 5 minute tak atak jaati thi. Server (Render, Admin SDK) wahi kaam 1 sec me karta hai.
//
// serverFirst(serverFn, phoneFn, headStartMs)
//   - server turant
//   - server `headStartMs` me jawab na de (Render so raha ho / net kamzor) ya fail ho -> phone wala
//     tareeka bhi chalu; jo pehle sahi jawab de wahi.
//   - dono fail -> error
// Result: { v, src: 'server' | 'phone' }
// =====================================================================
import { callApi } from './api';
import { Image as ExpoImage } from 'expo-image';
import { fixCdn } from './videoSource';

export function serverFirst(serverFn, phoneFn, headStartMs = 2500) {
  return new Promise((resolve, reject) => {
    let done = false;
    let phoneStarted = false;
    let fails = 0;
    let lastErr = null;
    let timer = null;
    const total = () => (phoneFn ? 2 : 1);

    const win = (v, src) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      resolve({ v, src });
    };
    const lose = (e) => {
      lastErr = e;
      fails += 1;
      if (!done && fails >= total() && (phoneStarted || !phoneFn)) {
        done = true;
        if (timer) clearTimeout(timer);
        reject(lastErr);
      }
    };
    const startPhone = () => {
      if (phoneStarted || done || !phoneFn) return;
      phoneStarted = true;
      Promise.resolve()
        .then(phoneFn)
        .then((v) => win(v, 'phone'), lose);
    };

    Promise.resolve()
      .then(serverFn)
      .then((v) => win(v, 'server'), (e) => { lose(e); startPhone(); });
    if (phoneFn) timer = setTimeout(startPhone, headStartMs);
  });
}

// Server { __ts: ms } bhejta hai -> yahan Firestore Timestamp jaisa (seconds, toMillis(), toDate())
// taaki purana code (createdAt.seconds / toMillis / toDate) bina badle chale.
function tsLike(ms) {
  const n = Number(ms) || 0;
  const t = { seconds: Math.floor(n / 1000), nanoseconds: (n % 1000) * 1e6 };
  Object.defineProperty(t, 'toMillis', { value: () => n, enumerable: false });
  Object.defineProperty(t, 'toDate', { value: () => new Date(n), enumerable: false });
  Object.defineProperty(t, 'valueOf', { value: () => n, enumerable: false });
  return t;
}
export function revive(v, depth = 0) {
  if (v == null || typeof v !== 'object' || depth > 8) return v;
  if (Array.isArray(v)) return v.map((x) => revive(x, depth + 1));
  const keys = Object.keys(v);
  if (keys.length === 1 && keys[0] === '__ts') return tsLike(v.__ts);
  const out = {};
  for (const k of keys) out[k] = revive(v[k], depth + 1);
  return out;
}

// ---------------- server calls ----------------
export const apiProfileVideos = (uid, cursor, size) =>
  callApi('/profile/videos', { uid, cursor: cursor || null, size }, { timeoutMs: 15000 }).then(revive);

export const apiProfileTotals = (uid, force) =>
  callApi('/profile/totals', { uid, force: !!force }, { timeoutMs: 15000 });

// Ek profile ke liye ek saath kai jagah se maanga jaye (extras + counts + likes) -> EK hi request.
// Jawab 60 sec yaad (dobara kholne / feed se pre-load ke baad profile TURANT).
const bundleInflight = new Map();
const bundleDone = new Map();
export function apiProfileBundle(uid) {
  const hit = bundleInflight.get(uid);
  if (hit && Date.now() - hit.at < 4000) return hit.p;
  const p = callApi('/profile/bundle', { uid }, { timeoutMs: 15000 }).then(revive);
  bundleInflight.set(uid, { at: Date.now(), p });
  p.then((v) => {
    if (v && v.exists !== false) {
      bundleDone.set(uid, { at: Date.now(), v });
      if (bundleDone.size > 80) bundleDone.delete(bundleDone.keys().next().value);
    }
  }, () => { if (bundleInflight.get(uid)?.p === p) bundleInflight.delete(uid); });
  if (bundleInflight.size > 50) bundleInflight.delete(bundleInflight.keys().next().value);
  return p;
}
// pehle se aaya hua bundle (turant, bina net) - null = nahi hai
export function peekBundle(uid, maxAge = 60000) {
  const h = uid ? bundleDone.get(uid) : null;
  return h && Date.now() - h.at < maxAge ? h.v : null;
}
// follow / unfollow / block ke baad purana jawab mat dikhao
export function forgetBundle(uid) {
  bundleDone.delete(uid);
  bundleInflight.delete(uid);
}

// ---------------- profile ki pehli videos (feed / tap se pehle hi) ----------------
const firstVids = new Map(); // uid -> { at, p }
export function prefetchFirstVideos(uid, size = 24) {
  if (!uid) return null;
  const h = firstVids.get(uid);
  if (h && Date.now() - h.at < 90000) return h.p;
  const p = apiProfileVideos(uid, null, size);
  firstVids.set(uid, { at: Date.now(), p });
  // PROFILE GRID TURANT: list aate hi pehli 12 thumbnails phone me (grid khulte hi kaale dabbe nahi)
  p.then((r) => {
    try {
      const urls = [...((r && r.pins) || []), ...((r && r.videos) || [])].slice(0, 12).map((v) => fixCdn(v && v.thumbnail)).filter(Boolean);
      if (urls.length) ExpoImage.prefetch(urls, 'memory-disk');
    } catch (e) {}
  }).catch(() => {});
  p.catch(() => { if (firstVids.get(uid)?.p === p) firstVids.delete(uid); });
  if (firstVids.size > 40) firstVids.delete(firstVids.keys().next().value);
  return p;
}
// pager ek hi baar use kare (taaza upload ke baad purani list na aaye)
export function takeFirstVideos(uid) {
  const h = uid ? firstVids.get(uid) : null;
  if (!h) return null;
  firstVids.delete(uid);
  return Date.now() - h.at < 90000 ? h.p : null;
}

// ---------------- live room ----------------
export function apiLiveRoom(roomId) {
  return callApi('/live/room', { roomId }, { timeoutMs: 8000 }).then(revive);
}

// Room doc pehle se (card dikha / ungli lagi / tap) -> LiveRoom pehle frame me hi khul jaaye
const roomCache = new Map(); // id -> { at, v?, p? }
const ROOM_FRESH = 20000;
const putRoom = (id, v) => {
  roomCache.set(id, { at: Date.now(), v });
  if (roomCache.size > 60) roomCache.delete(roomCache.keys().next().value);
};
export function prefetchLiveRoom(roomId) {
  if (!roomId) return Promise.resolve(null);
  const id = String(roomId);
  const h = roomCache.get(id);
  if (h && h.p && Date.now() - h.at < 8000) return h.p;
  if (h && h.v && Date.now() - h.at < 3000) return Promise.resolve(h.v);
  const p = apiLiveRoom(id).then((v) => { putRoom(id, v); warmSeatImages(v); return v; });
  p.catch(() => { if (roomCache.get(id)?.p === p) roomCache.delete(id); });
  roomCache.set(id, { at: Date.now(), p, v: h && h.v });
  return p;
}
// Seats ki DP pehle se download (room khulte hi kisi seat par grey khaali dabba na dikhe)
function warmSeatImages(v) {
  try {
    const r = v && v.room;
    if (!r) return;
    const urls = [];
    const sd = r.seatsData || {};
    Object.keys(sd).forEach((k) => { const u = sd[k] && sd[k].userImg; if (u && /^https?:/.test(u)) urls.push(fixCdn(u)); });
    if (r.hostImg && /^https?:/.test(r.hostImg)) urls.push(fixCdn(r.hostImg));
    if (urls.length) ExpoImage.prefetch(Array.from(new Set(urls)).slice(0, 16), 'memory-disk');
  } catch (e) {}
}

// turant (sync) - null = nahi pata
export function peekLiveRoom(roomId, maxAge = ROOM_FRESH) {
  const h = roomId ? roomCache.get(String(roomId)) : null;
  return h && h.v && h.v.exists && Date.now() - h.at < maxAge ? h.v.room : null;
}
// All Live: screen par dikh rahe cards ke rooms EK request me
let roomsBusy = false;
export function prefetchLiveRooms(ids) {
  const want = Array.from(new Set((ids || []).map(String))).filter((id) => {
    const h = roomCache.get(id);
    return !(h && Date.now() - h.at < 15000);
  }).slice(0, 12);
  if (!want.length || roomsBusy) return;
  roomsBusy = true;
  callApi('/live/rooms', { ids: want }, { timeoutMs: 10000 })
    .then(revive)
    .then((r) => {
      const rooms = (r && r.rooms) || {};
      want.forEach((id) => {
        if (Object.prototype.hasOwnProperty.call(rooms, id)) {
          putRoom(id, rooms[id] ? { exists: true, room: rooms[id] } : { exists: false, room: null });
        }
      });
    })
    .catch(() => {})
    .finally(() => { roomsBusy = false; });
}

// ---------------- LIVE JOIN INFO (ek call: room + apni profile + wallet + pehle aaya tha? + upar ke viewers)
// Live screen khulte hi shuru (join ka wait nahi); join wahi jawab use karta hai -> dobara request nahi.
const joinInfo = new Map(); // roomId -> { at, p }
export function apiLiveJoinInfo(roomId) {
  if (!roomId) return Promise.reject(new Error('no room'));
  const id = String(roomId);
  const h = joinInfo.get(id);
  if (h && Date.now() - h.at < 8000) return h.p;
  const p = callApi('/live/join-info', { roomId: id }, { timeoutMs: 9000 })
    .then(revive)
    .then((r) => {
      if (!r || r.success === false) throw new Error((r && r.error) || 'join info failed');
      if (r.exists && r.room) putRoom(id, { exists: true, room: r.room });
      return r;
    });
  p.catch(() => { if (joinInfo.get(id)?.p === p) joinInfo.delete(id); });
  joinInfo.set(id, { at: Date.now(), p });
  if (joinInfo.size > 20) joinInfo.delete(joinInfo.keys().next().value);
  return p;
}

// Sirf upar ke viewers (+ room) - Video Live / Chat Room (profile / wallet reads nahi)
const topViewers = new Map();
export function apiLiveTopViewers(roomId) {
  if (!roomId) return Promise.reject(new Error('no room'));
  const id = String(roomId);
  const h = topViewers.get(id);
  if (h && Date.now() - h.at < 8000) return h.p;
  const p = callApi('/live/join-info', { roomId: id, lite: true }, { timeoutMs: 9000 }).then(revive);
  p.catch(() => { if (topViewers.get(id)?.p === p) topViewers.delete(id); });
  topViewers.set(id, { at: Date.now(), p });
  if (topViewers.size > 20) topViewers.delete(topViewers.keys().next().value);
  return p;
}
