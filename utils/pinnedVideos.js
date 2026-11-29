import { collection, doc, getDoc, getDocs, query, updateDoc, where, arrayUnion, arrayRemove } from '@react-native-firebase/firestore';
import { clearUserVideosCache } from './userVideos';
import { db } from '../app/firebaseConfig';

export const MAX_PINNED = 3; // sirf 3 video pin (pehle 5)

export const isPinnedVideo = (v) => !!(v && v.pinned);

const secs = (t) => {
  if (!t) return 0;
  if (typeof t.seconds === 'number') return t.seconds;
  if (typeof t.toMillis === 'function') return t.toMillis() / 1000;
  if (typeof t === 'number') return t > 1e12 ? t / 1000 : t;
  return 0;
};

// Pinned sabse upar (jo baad me pin hua wo pehle), baaki newest first. List in-place sort hoti hai.
export const sortProfileVideos = (arr) =>
  arr.sort((a, b) => {
    const pa = isPinnedVideo(a) ? 1 : 0;
    const pb = isPinnedVideo(b) ? 1 : 0;
    if (pa !== pb) return pb - pa;
    if (pa && pb) return (Number(b.pinnedAt) || 0) - (Number(a.pinnedAt) || 0);
    return secs(b.createdAt) - secs(a.createdAt);
  });

// Max 3 pin. Pin karte waqt gin-ti: pinned==true query + users/{uid}.pinnedVideoIds dono se
// (query fail ho tab bhi limit lagti hai). Jo video khud pehle se pinned hai wo ginti me nahi.
export async function setVideoPinned(videoId, uid, pin) {
  if (pin) {
    const ids = new Set();
    try {
      const snap = await getDocs(
        query(collection(db, 'all_videos'), where('userId', '==', uid), where('pinned', '==', true))
      );
      snap.forEach((d) => ids.add(d.id));
    } catch (e) {
      try {
        const u = await getDoc(doc(db, 'users', uid));
        const arr = u.exists() && Array.isArray(u.data().pinnedVideoIds) ? u.data().pinnedVideoIds : [];
        arr.forEach((id) => ids.add(String(id)));
      } catch (_) {}
    }
    ids.delete(videoId);
    if (ids.size >= MAX_PINNED) return { ok: false, reason: 'limit' };
  }
  const pinnedAt = pin ? Date.now() : 0;
  await updateDoc(doc(db, 'all_videos', videoId), { pinned: !!pin, pinnedAt });
  // PIN FIX: pinned video ki ID user ke doc me bhi -> dusre log profile kholen to ID se seedha
  // padh li jaati hai (alag "pinned==true" query fail / index na ho tab bhi pinned video dikhe)
  updateDoc(doc(db, 'users', uid), {
    pinnedVideoIds: pin ? arrayUnion(videoId) : arrayRemove(videoId),
  }).catch(() => {});
  clearUserVideosCache(uid);
  pinVersion += 1;
  return { ok: true, pinned: !!pin, pinnedAt };
}

// Profile screen isse jaanti hai ki player me pin/unpin hua -> wapas aate hi list taaza
let pinVersion = 0;
export const getPinVersion = () => pinVersion;
