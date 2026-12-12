// utils/recentRooms.js
// =====================================================================
// LIVE ROOMS LIST - ab Firestore listener nahi, BACKEND CACHE se.
//
// PEHLE: har phone `rooms` collection ko onSnapshot se sunta tha => har room-write
//        (heartbeat, viewerCount, gift star) har phone ke liye 1 read. Isi se din ke
//        karodon reads ho rahe the.
// AB:    GET /live/list (backend/liveList.js) server ke memory-cache se aati hai.
//        Phone har POLL_MS me ek hi list leta hai. Firestore reads = 0 (phone se).
//
// Public API pehle jaisa hi hai (listenRecentRooms / getRecentRooms), isliye
// all-live.js, liveHosts.js, useLiveSwipe.js, useRooms.ts, index.tsx, homeData.js
// me koi badlav nahi chahiye. Snapshot ka shape Firestore jaisa hi hai:
//   snap.docs / snap.forEach / snap.docChanges() ; doc.id / doc.data() / doc.exists()
// =====================================================================
import { getIdToken as fbIdToken } from '@react-native-firebase/auth';
import { AppState } from 'react-native';
import { collection, getDocs, query, where, Timestamp } from '@react-native-firebase/firestore';
import { API_BASE, fetchPub } from './api';
import { prefetchAgoraToken } from './agoraToken';

const POLL_MS = 15000;          // live list har 15 sec
const FAIL_RETRY_MS = 5000;     // fail hone par jaldi dobara
const FETCH_TIMEOUT_MS = 12000; // Render cold start ke liye thoda lamba
const ONE_DAY = 24 * 60 * 60 * 1000;

let lastEtag = '';      // server list ka fingerprint (bandwidth bachat)
let lastRooms = null;   // us etag wali list
const SLOW_POLL_MS = 60000; // sirf For You / Messages khule (All Live nahi) -> 1 min

let shared = null; // { subs:Set, rooms:Map(id -> {sig,data}), loaded, timer, fails, inFlight, appSub }

const makeDoc = (id, data) => ({ id, data: () => data, exists: () => true });

// LIVE PREVIEW ka sahara: list me ye room ho to uska data (host naam / DP / cover) -> live kholte hi
// kaali "Entering Live Room..." ki jagah dhundhli photo. Koi network nahi (phone me padi list).
export function peekListedRoom(id) {
  if (!id) return null;
  try { const e = shared && shared.rooms && shared.rooms.get(id); if (e && e.data) return e.data; } catch (_) {}
  try { if (Array.isArray(lastRooms)) return lastRooms.find((r) => r && r.id === id) || null; } catch (_) {}
  return null;
}

const makeSnap = (list, changes) => ({
  docs: list,
  size: list.length,
  empty: list.length === 0,
  forEach: (fn) => list.forEach(fn),
  docChanges: () => changes,
});

const addedChanges = (list) =>
  list.map((d, i) => ({ type: 'added', doc: d, oldIndex: -1, newIndex: i }));

const currentDocs = (s) => {
  const arr = [];
  s.rooms.forEach((v, id) => arr.push(makeDoc(id, v.data)));
  return arr;
};

async function fetchList() {
  // CLOUDFLARE: list sabke liye same -> paas wale Cloudflare se (4s cache). Na mile to purana (login wala) raasta.
  try {
    const j = await fetchPub('/pub/live-list', 6000, 4000); // har 4 sec naya address
    if (j && Array.isArray(j.rooms)) {
      const tag = typeof j.etag === 'string' ? j.etag : '';
      if (tag && tag === lastEtag && lastRooms) return lastRooms;
      lastEtag = tag;
      lastRooms = j.rooms;
      return j.rooms;
    }
  } catch (_) {}
  const { auth } = require('../app/firebaseConfig');
  const user = auth && auth.currentUser;
  if (!user) throw new Error('not-logged-in');
  const token = await fbIdToken(user);

  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const to = ctrl ? setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS) : null;
  try {
    // BANDWIDTH: pichhli list ka etag bhejo -> list wahi ho to server sirf {same:true} (~60 byte)
    const sendTag = lastEtag && lastRooms ? lastEtag : '';
    const res = await fetch(API_BASE + '/live/list', {
      headers: { Authorization: 'Bearer ' + token, ...(sendTag ? { 'x-list-etag': sendTag } : {}) },
      signal: ctrl ? ctrl.signal : undefined,
    });
    if (!res.ok) { const er = new Error('http-' + res.status); er.status = res.status; throw er; }
    const json = await res.json();
    if (json && json.same === true && sendTag && json.etag === sendTag && lastRooms) return lastRooms;
    if (!json || json.success === false || !Array.isArray(json.rooms)) throw new Error('bad-response');
    lastEtag = typeof json.etag === 'string' ? json.etag : '';
    lastRooms = json.rooms;
    return json.rooms;
  } finally {
    if (to) clearTimeout(to);
  }
}


// JOIN SPEED: top rooms ka Agora token pehle se le lo (cache me rehta hai ~40 min).
// User card dabata hai to token tayyar milta hai => join me server ka wait nahi (cold start bhi nahi dikhta).
// Sirf 4 sabse zyada viewers wale rooms, 400ms ke gap par, apne room ko chhodkar.
function prefetchTopTokens(rooms) {
  try {
    const { auth } = require('../app/firebaseConfig');
    const me = auth && auth.currentUser && auth.currentUser.uid;
    rooms
      .filter((r) => r && r.id && r.hostId !== me)
      .sort((a, b) => (Number(b.viewerCount) || 0) - (Number(a.viewerCount) || 0))
      .slice(0, 4)
      .forEach((r, i) => setTimeout(() => prefetchAgoraToken(r.id), i * 400));
  } catch (_) {}
}

// Naya data -> purane se compare -> subscribers ko diff bhejo
function applyRooms(s, rooms) {
  const next = new Map();
  const changes = [];
  const seenIds = new Set();

  rooms.forEach((r) => {
    if (!r || !r.id) return;
    seenIds.add(r.id);
    const sig = JSON.stringify(r);
    const prev = s.rooms.get(r.id);
    if (prev && prev.sig === sig) {
      next.set(r.id, prev);
      return;
    }
    const entry = { sig, data: r };
    next.set(r.id, entry);
    changes.push({
      type: prev ? 'modified' : 'added',
      doc: makeDoc(r.id, r),
      oldIndex: -1,
      newIndex: -1,
    });
  });
  s.rooms.forEach((prev, id) => {
    if (!seenIds.has(id)) {
      changes.push({ type: 'removed', doc: makeDoc(id, prev.data), oldIndex: -1, newIndex: -1 });
    }
  });
  s.rooms = next;

  if (!s.loaded) {
    // Pehli baar: sabko poori list (num me sab, ts khali) - purane do-query jaisa
    s.loaded = true;
    const list = currentDocs(s);
    s.subs.forEach((x) => {
      try { x.onSnap(makeSnap(list, addedChanges(list)), 'num'); } catch (_) {}
      try { x.onSnap(makeSnap([], []), 'ts'); } catch (_) {}
    });
    return;
  }
  if (!changes.length) return; // kuch nahi badla => kisi ko khabar nahi => re-render nahi
  const list = currentDocs(s);
  s.subs.forEach((x) => {
    try { x.onSnap(makeSnap(list, changes), 'num'); } catch (_) {}
  });
}

// Backend na chale to ek-baar ka Firestore read (listener nahi) - sirf bhagwan bharose ka rasta
// READS LEAK FIX: pehle server so raha ho (Render cold start / deploy) to HAR phone har 5-17 sec
// me pichhle 24h ke SAARE rooms padhta tha (2 query). Ab poori app me 3 min me max ek baar,
// beech me wahi result dobara use hota hai.
const FALLBACK_GAP_MS = 3 * 60 * 1000;
let fbCache = { at: 0, rooms: null, job: null };
async function firestoreFallback(db) {
  if (fbCache.job) return fbCache.job;
  if (Date.now() - fbCache.at < FALLBACK_GAP_MS) return fbCache.rooms;
  fbCache.at = Date.now();
  fbCache.job = firestoreFallbackRead(db)
    .then((rooms) => { fbCache.rooms = rooms; return rooms; })
    .catch(() => fbCache.rooms)
    .finally(() => { fbCache.job = null; });
  return fbCache.job;
}
async function firestoreFallbackRead(db) {
  const since = Date.now() - ONE_DAY;
  const [a, b] = await Promise.all([
    getDocs(query(collection(db, 'rooms'), where('createdAt', '>', since))).catch(() => null),
    getDocs(query(collection(db, 'rooms'), where('createdAt', '>', Timestamp.fromMillis(since)))).catch(() => null),
  ]);
  if (!a && !b) return null;
  const out = [];
  [a, b].forEach((sn) => sn && sn.forEach((d) => out.push({ id: d.id, ...d.data() })));
  return out;
}

const isGuest = () => {
  try {
    const { auth } = require('../app/firebaseConfig');
    return !(auth && auth.currentUser);
  } catch (_) {
    return true;
  }
};

async function poll(s, db) {
  if (s.inFlight || !shared || shared !== s) return;
  // GUEST (bina login): live list server aur Firestore dono login maangte hain -> har 5 sec
  // ki bekaar (fail hone wali) request mat bhejo. 30 sec me check karo ki login hua ya nahi.
  if (isGuest()) {
    schedule(s, db, 30000);
    return;
  }
  s.inFlight = true;
  let ok = false;
  let lastStatus = 0;
  try {
    let rooms;
    try {
      rooms = await fetchList();
      s.fails = 0;
    } catch (e) {
      s.fails += 1;
      lastStatus = (e && e.status) || 0;
      // 3 baar lagatar fail => ek baar Firestore se le lo, taaki list khali na rahe
      if (s.fails >= 3 && db) rooms = await firestoreFallback(db);
      if (!rooms) throw e;
    }
    ok = true;
    s.lastAt = Date.now();
    if (shared === s) {
      applyRooms(s, rooms);
      prefetchTopTokens(rooms);
    }
  } catch (e) {
    if (!s.loaded) {
      s.subs.forEach((x) => { try { x.onErr && x.onErr(e, 'num'); } catch (_) {} });
      s.subs.forEach((x) => { try { x.onErr && x.onErr(e, 'ts'); } catch (_) {} });
    }
  } finally {
    s.inFlight = false;
    // 429 par 30 sec ruko; lagatar fail ho to 5s -> 10s -> 20s -> max 30s (server jaag raha ho to spam nahi)
    if (shared === s) schedule(s, db, ok ? pollGap(s) : (lastStatus === 429 ? 30000 : Math.min(30000, FAIL_RETRY_MS * Math.pow(2, Math.max(0, s.fails - 1)))));
  }
}

// BANDWIDTH: All Live / live swipe khula ho tabhi 15 sec. Baaki (For You ki DP par LIVE tag,
// Messages) ke liye 1 min kaafi — pehle har user har 15 sec poori list leta tha.
function pollGap(s) {
  let fast = false;
  s.subs.forEach((x) => { if (x.fast) fast = true; });
  return fast ? POLL_MS : SLOW_POLL_MS;
}

function schedule(s, db, delay) {
  if (s.timer) clearTimeout(s.timer);
  s.timer = setTimeout(() => {
    s.timer = null;
    // app background me ho to poll mat karo (battery + data bachao)
    if (AppState.currentState !== 'active') { schedule(s, db, pollGap(s)); return; }
    poll(s, db);
  }, delay);
}

// onSnap(snapshot, 'num' | 'ts'); onErr(error, key). Return: unsubscribe function.
// opts.fast = false -> is screen ko 1 min wali list kaafi (For You / Messages). Default: 15 sec.
export function listenRecentRooms(db, onSnap, onErr, opts) {
  const sub = { onSnap, onErr, fast: !(opts && opts.fast === false) };
  if (!shared) {
    const s = { subs: new Set(), rooms: new Map(), loaded: false, timer: null, fails: 0, inFlight: false, appSub: null };
    shared = s;
    s.appSub = AppState.addEventListener('change', (st) => {
      if (st === 'active' && shared === s && !s.inFlight) schedule(s, db, 0); // wapas aate hi taaza list
    });
    poll(s, db);
  }
  const s = shared;
  s.subs.add(sub);
  // All Live khula aur list 15 sec se purani -> turant taaza (slow mode me 1 min purani ho sakti thi)
  if (sub.fast && s.loaded && !s.inFlight && Date.now() - (s.lastAt || 0) > POLL_MS) schedule(s, db, 0);
  // Guest ke time list nahi aayi thi aur ab login ho gaya -> naya screen khulte hi turant lao
  if (!s.loaded && !s.inFlight && !isGuest()) schedule(s, db, 0);
  // pehle se loaded data naye subscriber ko turant (async: caller ka unsub variable set ho chuka ho)
  if (s.loaded) {
    setTimeout(() => {
      if (!s.subs.has(sub)) return;
      const list = currentDocs(s);
      try { onSnap(makeSnap(list, addedChanges(list)), 'num'); } catch (_) {}
      try { onSnap(makeSnap([], []), 'ts'); } catch (_) {}
    }, 0);
  }
  return () => {
    s.subs.delete(sub);
    if (s.subs.size === 0) {
      if (s.timer) clearTimeout(s.timer);
      try { s.appSub && s.appSub.remove(); } catch (_) {}
      if (shared === s) shared = null;
    }
  };
}

// One-shot: `.forEach(doc => ...)` deta hai. Backend se; fail ho to null.
let oneShot = { at: 0, docs: null, failAt: 0 };
export async function getRecentRooms(db) {
  if (shared && shared.loaded) {
    const docs = currentDocs(shared);
    return { forEach: (fn) => docs.forEach(fn) };
  }
  if (oneShot.docs && Date.now() - oneShot.at < 10000) {
    const docs = oneShot.docs;
    return { forEach: (fn) => docs.forEach(fn) };
  }
  // fail hone par 10 sec tak dobara backend ko mat maaro (429 storm se bachao)
  if (Date.now() - oneShot.failAt < 10000) return null;
  try {
    const rooms = await fetchList();
    const docs = rooms.map((r) => makeDoc(r.id, r));
    oneShot = { at: Date.now(), docs, failAt: 0 };
    return { forEach: (fn) => docs.forEach(fn) };
  } catch (_) {
    oneShot.failAt = Date.now();
    try {
      const rooms = await firestoreFallback(db);
      if (!rooms) return null;
      const docs = rooms.map((r) => makeDoc(r.id, r));
      return { forEach: (fn) => docs.forEach(fn) };
    } catch (e) {
      return null;
    }
  }
}

// BUDGET: sirf server ki cached list (koi Firestore read nahi). PK random match / PK sheet
// isse lete hain. Shared list 20 sec se taaza ho to wahi, warna ek fetch. Fail par null
// (caller apna purana Firestore rasta chalata hai).
export async function getServerRoomsOnly(maxAgeMs = 20000) {
  try {
    if (shared && shared.loaded && Date.now() - (shared.lastAt || 0) < maxAgeMs) {
      const arr = [];
      shared.rooms.forEach((v) => arr.push(v.data));
      return arr;
    }
    if (isGuest()) return null;
    const rooms = await fetchList();
    return Array.isArray(rooms) ? rooms : null;
  } catch (_) {
    return null;
  }
}
