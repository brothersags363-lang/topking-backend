// Liked videos ki list phone me yaad (memory + AsyncStorage) -> video khulte hi
// pehle se liked video ka RED heart TURANT dikhe (server ka wait nahi).
// Ye sirf "hint" hai; asli status server se confirm hota hai (allvideo.js).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, getDocs, limit, orderBy, query, where, Timestamp } from '@react-native-firebase/firestore';
import { db } from '../app/firebaseConfig';

const MAX = 3000;
const KEY = (uid) => `likedVideoIds:${uid}`;
const mem = new Map(); // uid -> Set(videoId)
const loading = new Map(); // uid -> Promise<Set>
let saveTimer = null;

function save(uid) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const set = mem.get(uid);
    if (!set) return;
    const arr = Array.from(set).slice(-MAX);
    AsyncStorage.setItem(KEY(uid), JSON.stringify(arr)).catch(() => {});
  }, 800);
}

// Turant milne wala (memory) — sync
export function getLikedHint(uid, videoId) {
  const set = uid && mem.get(uid);
  return !!(set && set.has(videoId));
}

// Phone + server (userLikes) se liked ids — ek session me ek hi baar server
export function loadLikedIds(uid) {
  if (!uid) return Promise.resolve(new Set());
  if (loading.has(uid)) return loading.get(uid);
  const p = (async () => {
    const set = mem.get(uid) || new Set();
    mem.set(uid, set);
    try {
      const raw = await AsyncStorage.getItem(KEY(uid));
      if (raw) JSON.parse(raw).forEach((id) => typeof id === 'string' && set.add(id));
    } catch (e) {}
    return set;
  })();
  loading.set(uid, p);
  return p;
}

// Server ki list (userLikes/{uid}/likedVideos) — BAJAT BACHAO:
// PEHLE: har baar allvideo khulte hi 500 docs padhta tha (1 user, 20 baar = 10,000 reads!)
// -> Firebase ke kul reads ka ~40% (READMETER: /allvideo get userLikes/*/likedVideos).
// AB:  - 6 ghante me ek baar hi server
//      - us me bhi sirf NAYE like (pichhli jaanch ke baad wale) -> aksar 0-5 reads
//      - latest 100 sirf pehli baar / 7 din me ek baar
// Apne like/unlike setLikedId se turant yaad hote hain; har video ka asli status allvideo
// me alag se confirm hota hai, isliye kuch nahi chhootta.
const SYNC_KEY = (uid) => `likedVideoIdsSync:${uid}`;
const SYNC_EVERY = 6 * 60 * 60 * 1000;
const FULL_EVERY = 7 * 24 * 60 * 60 * 1000;
const syncing = new Map(); // uid -> Promise

export function syncLikedIdsFromServer(uid) {
  if (!uid) return Promise.resolve([]);
  if (syncing.has(uid)) return syncing.get(uid);
  const p = (async () => {
    const set = await loadLikedIds(uid);
    let st = { at: 0, full: 0 };
    try {
      const raw = await AsyncStorage.getItem(SYNC_KEY(uid));
      if (raw) st = { ...st, ...JSON.parse(raw) };
    } catch (e) {}
    const now = Date.now();
    if (now - Number(st.at || 0) < SYNC_EVERY) return Array.from(set); // abhi-abhi jaancha: 0 reads

    const full = now - Number(st.full || 0) > FULL_EVERY || !set.size;
    let q;
    if (full) {
      q = query(collection(db, 'userLikes', uid, 'likedVideos'), orderBy('createdAt', 'desc'), limit(100)); // rules: max 100
    } else {
      // sirf pichhli jaanch ke baad wale (1 min ka margin)
      const since = Timestamp.fromMillis(Math.max(0, Number(st.at) - 60 * 1000));
      q = query(
        collection(db, 'userLikes', uid, 'likedVideos'),
        where('createdAt', '>', since),
        orderBy('createdAt', 'desc'),
        limit(100)
      );
    }
    const snap = await getDocs(q);
    const ids = snap.docs.map((d) => d.id);
    ids.forEach((id) => set.add(id));
    save(uid);
    AsyncStorage.setItem(SYNC_KEY(uid), JSON.stringify({ at: now, full: full ? now : st.full })).catch(() => {});
    return full ? ids : Array.from(set);
  })()
    .catch(() => Array.from(mem.get(uid) || []))
    .finally(() => setTimeout(() => syncing.delete(uid), 1000));
  syncing.set(uid, p);
  return p;
}

// Like / unlike hone par (ya server se confirm hone par) list update
export function setLikedId(uid, videoId, liked) {
  if (!uid || !videoId) return;
  const set = mem.get(uid) || new Set();
  mem.set(uid, set);
  const had = set.has(videoId);
  if (liked && !had) set.add(videoId);
  else if (!liked && had) set.delete(videoId);
  else return;
  save(uid);
}
