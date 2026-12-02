// Liked videos ki list phone me yaad (memory + AsyncStorage) -> video khulte hi
// pehle se liked video ka RED heart TURANT dikhe (server ka wait nahi).
// Ye sirf "hint" hai; asli status server se confirm hota hai (allvideo.js).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, getDocs, limit, orderBy, query } from '@react-native-firebase/firestore';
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

// Server ki list (userLikes/{uid}/likedVideos, latest 500) — background me
export function syncLikedIdsFromServer(uid) {
  if (!uid) return Promise.resolve([]);
  return getDocs(
    query(collection(db, 'userLikes', uid, 'likedVideos'), orderBy('createdAt', 'desc'), limit(500))
  )
    .then((snap) => {
      const set = mem.get(uid) || new Set();
      mem.set(uid, set);
      const ids = snap.docs.map((d) => d.id);
      ids.forEach((id) => set.add(id));
      save(uid);
      return ids;
    })
    .catch(() => []);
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
