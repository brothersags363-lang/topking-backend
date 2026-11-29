// PK list + user popup ke liye host ki info (tick, bio, followers, 24h stars). 2 min cache => kam reads.
//
// 24 GHANTE KE STARS: server (/live/gift) har gift par receiver ke wallet me ghante ka bucket badhaye:
//   const h = new Date().toISOString().slice(0, 13).replace(/[-T]/g, ''); // "2026112817" (UTC)
//   tx.set(receiverWalletRef, { recvHourly: { [h]: FieldValue.increment(price) } }, { merge: true });
// App pichhle 24 bucket jod deta hai. Field na ho to wallet.stars24h, warna null (list me live ke stars).
import { useEffect, useState } from 'react';
import { doc, getDoc } from '@react-native-firebase/firestore';
import { db } from './vlFirebase';
import { isVerified, normTickColor } from './constants';

const TTL = 120000;
const cache = new Map<string, { at: number; data: any }>();
const inflight = new Map<string, Promise<any>>();

const pad = (n: number) => String(n).padStart(2, '0');
const hourKey = (ms: number) => {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}`;
};

export function stars24hFromWallet(w: any): number | null {
  if (!w) return null;
  const hourly = w.recvHourly;
  if (hourly && typeof hourly === 'object') {
    const from = hourKey(Date.now() - 23 * 3600000); // current + pichhle 23 ghante = 24 bucket
    let sum = 0;
    for (const k in hourly) if (k >= from) sum += Number(hourly[k] || 0);
    return sum;
  }
  if (typeof w.stars24h === 'number') return w.stars24h;
  return null;
}

// 3300 -> 3.3K, 2290 -> 2.29K, 2910000 -> 2.91M (screenshot jaisa)
export function fmtShort(n: any): string {
  const v = Number(n) || 0;
  const t = (x: number) => String(Number(x.toFixed(2)));
  if (v >= 1e6) return t(v / 1e6) + 'M';
  if (v >= 1e3) return t(v / 1e3) + 'K';
  return String(Math.floor(v));
}

export function peekHostInfo(uid?: string | null) {
  return uid ? cache.get(uid)?.data || null : null;
}

export async function getHostInfo(uid: string, force = false): Promise<any> {
  if (!uid || !db) return null;
  const c = cache.get(uid);
  if (!force && c && Date.now() - c.at < TTL) return c.data;
  if (inflight.has(uid)) return inflight.get(uid);
  const p = (async () => {
    try {
      const [us, ws] = await Promise.all([
        getDoc(doc(db, 'users', uid)).catch(() => null),
        getDoc(doc(db, 'wallets', uid)).catch(() => null),
      ]);
      const u: any = us && us.exists() ? us.data() : {};
      const w: any = ws && ws.exists() ? ws.data() : null;
      const data = {
        uid,
        name: u.username || u.name || '',
        img: u.profileImg || u.photoURL || '',
        bio: String(u.bioText || '').trim(),
        verified: isVerified(u.verified),
        verifiedColor: normTickColor(u.verifiedColor),
        faceVerified: u.faceStatus === 'submitted' || u.faceStatus === 'approved',
        followers: Number(u.followersCount || 0),
        following: Number(u.followingCount || 0),
        likes: Number(u.likesCount || u.totalLikes || 0),
        stars24h: stars24hFromWallet(w),
      };
      cache.set(uid, { at: Date.now(), data });
      return data;
    } finally {
      inflight.delete(uid);
    }
  })();
  inflight.set(uid, p);
  return p;
}

// List ke saare hosts ki info (sheet khuli ho tabhi)
export function useHostInfos(uids: string[], enabled: boolean) {
  const [map, setMap] = useState<Record<string, any>>({});
  const key = uids.join(',');
  useEffect(() => {
    if (!enabled || !uids.length) return;
    let alive = true;
    const start: Record<string, any> = {};
    uids.forEach((id) => {
      const d = peekHostInfo(id);
      if (d) start[id] = d;
    });
    if (Object.keys(start).length) setMap((m) => ({ ...m, ...start }));
    uids.slice(0, 40).forEach((id) => {
      getHostInfo(id)
        .then((d) => alive && d && setMap((m) => (m[id] === d ? m : { ...m, [id]: d })))
        .catch(() => {});
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);
  return map;
}
