import { doc, getDoc, getFirestore } from '@react-native-firebase/firestore';
import { useEffect, useMemo, useState } from 'react';

export type LiveProfile = { name?: string; username?: string; profileImg?: string };

// COST FIX: pehle har uid ke users/{uid} par LIVE listener tha. users doc par stars/level/lastSeen
// jaise write aate rehte hain => har write har phone ko 1 read. Messages list me 50-100 uid
// hote hain => hazaron reads. Ab: ek uid ek baar getDoc, 10 min tak cache (DP/naam itni baar nahi badalte).
const TTL = 10 * 60 * 1000;
const cache = new Map<string, { p: LiveProfile; at: number }>();
// FIX (DP gayab): pehle inflight sirf Set tha -> jo uid load ho raha ho uska dusri baar
// null milta tha, aur list badalne par (naya notification / naya friend) purana load
// beech me chhod diya jata tha. Natija: cache me DP aa jati par screen tak kabhi nahi pahunchti
// -> kisi kisi ki DP gayab / purani rehti thi. Ab promise share hota hai aur cache wala
// profile bhi hamesha wapas milta hai.
const inflight = new Map<string, Promise<LiveProfile | null>>();

// Sirf asli internet photo (http/https). Kisi ke phone ka local path (file://, content://)
// ya khali text doosre phone par kabhi nahi khulta -> khali gola dikhta tha.
export const goodImg = (v: any): string | undefined =>
  typeof v === 'string' && /^https?:\/\//i.test(v.trim()) ? v.trim() : undefined;

function loadOne(id: string): Promise<LiveProfile | null> {
  const hit = cache.get(id);
  if (hit && Date.now() - hit.at < TTL) return Promise.resolve(hit.p);
  const running = inflight.get(id);
  if (running) return running;
  const pr = (async () => {
    try {
      const snap = await getDoc(doc(getFirestore(), 'users', id));
      if (!snap.exists()) return hit ? hit.p : null;
      const d: any = snap.data();
      const p: LiveProfile = {
        name: d.name || undefined,
        username: d.username || undefined,
        profileImg: goodImg(d.profileImg) || goodImg(d.photoURL),
      };
      cache.set(id, { p, at: Date.now() });
      return p;
    } catch {
      return hit ? hit.p : null; // net fail: purana hi sahi
    } finally {
      inflight.delete(id);
    }
  })();
  inflight.set(id, pr);
  return pr;
}

const same = (a?: LiveProfile, b?: LiveProfile) =>
  !!a && !!b && a.name === b.name && a.username === b.username && a.profileImg === b.profileImg;

export function useLiveProfiles(ids: string[]) {
  const [profiles, setProfiles] = useState<Record<string, LiveProfile>>(() => {
    const init: Record<string, LiveProfile> = {};
    cache.forEach((v, k) => { init[k] = v.p; });
    return init;
  });

  const key = useMemo(
    () => Array.from(new Set(ids.filter(Boolean))).sort().join('|'),
    [ids]
  );

  useEffect(() => {
    const wanted = key ? key.split('|') : [];
    let alive = true;
    // 6-6 ke batch me taaki ek saath bahut getDoc na chalein
    (async () => {
      for (let i = 0; i < wanted.length && alive; i += 6) {
        const part = wanted.slice(i, i + 6);
        const res = await Promise.all(part.map(loadOne));
        if (!alive) return;
        const upd: Record<string, LiveProfile> = {};
        res.forEach((p, j) => { if (p) upd[part[j]] = p; });
        if (Object.keys(upd).length) {
          setProfiles((prev) => {
            let changed = false;
            const next = { ...prev };
            Object.keys(upd).forEach((id) => {
              if (!same(prev[id], upd[id])) { next[id] = upd[id]; changed = true; }
            });
            return changed ? next : prev;
          });
        }
      }
    })();
    return () => { alive = false; };
  }, [key]);

  return profiles;
}
