// =====================================================
// PROFILE STATS: Followers / Following / Likes - BILKUL profile page jaisa
//   followers = follows (followingId == uid) ki ginti
//   following = follows (followerId == uid) ki ginti
//   likes     = user ke saare videos ke likes ka jod (server aggregate, profile wala hi function)
// Pehle live popup users doc ke purane "followersCount / likesCount" padhta tha -> galat number.
// 2 min memory cache (ek hi user baar-baar tap ho to dobara nahi). 3 sasti aggregate reads.
// =====================================================
import { collection, getCountFromServer, query, where } from '@react-native-firebase/firestore';
import { db } from '../app/firebaseConfig';
import { fetchUserVideoTotals } from './userVideos';

const TTL = 2 * 60 * 1000;
const cache = new Map();
const inflight = new Map();

export function peekProfileStats(uid) {
  const hit = uid && cache.get(uid);
  return hit && Date.now() - hit.at < TTL ? hit.v : null;
}

export function getProfileStats(uid) {
  if (!uid) return Promise.resolve(null);
  const hit = peekProfileStats(uid);
  if (hit) return Promise.resolve(hit);
  if (inflight.has(uid)) return inflight.get(uid);
  const p = (async () => {
    const [fr, fg, totals] = await Promise.all([
      getCountFromServer(query(collection(db, 'follows'), where('followingId', '==', uid)))
        .then((r) => Number(r.data().count || 0)).catch(() => null),
      getCountFromServer(query(collection(db, 'follows'), where('followerId', '==', uid)))
        .then((r) => Number(r.data().count || 0)).catch(() => null),
      fetchUserVideoTotals(uid).catch(() => null),
    ]);
    const v = { followers: fr, following: fg, likes: totals && totals.likes != null ? totals.likes : null };
    if (fr != null && fg != null) cache.set(uid, { at: Date.now(), v });
    if (cache.size > 300) cache.clear();
    return v;
  })().finally(() => inflight.delete(uid));
  inflight.set(uid, p);
  return p;
}

// follow / unfollow ke baad popup turant sahi (+1 / -1), server ginti baad me
export function bumpProfileFollowers(uid, d) {
  const hit = uid && cache.get(uid);
  if (hit && hit.v.followers != null) hit.v = { ...hit.v, followers: Math.max(0, hit.v.followers + d) };
}
