// USER MINI (naam + DP) — live me "User" + kaali DP ki jagah asli naam / photo.
// Jab kisi ki entry / viewer row me placeholder aaye (uske phone par net slow tha aur profile
// load hone se pehle hi entry likh gayi), to yahan se users/{uid} padh ke asli naam/DP.
// Memory cache (10 min) + ek uid ka ek hi request (dedupe). Firestore offline cache bhi kaam aata hai.
import { useEffect, useState } from 'react';
import { getFirestore, doc, getDoc } from '@react-native-firebase/firestore';

const TTL = 10 * 60 * 1000;
const cache = new Map();   // uid -> { name, username, img, at }
const inflight = new Map(); // uid -> Promise

const s = (v) => (typeof v === 'string' && v.trim() ? v.trim() : '');

// placeholder? (naam "User" / khaali, ya DP khaali / default)
export function isPlaceholder(name, img, defaultImg) {
  const n = s(name);
  const i = s(img);
  return !n || n === 'User' || !i || (!!defaultImg && i === defaultImg);
}

export function peekUserMini(uid) {
  const v = uid ? cache.get(uid) : null;
  return v && Date.now() - v.at < TTL ? v : null;
}

export function getUserMini(uid) {
  if (!uid) return Promise.resolve(null);
  const hit = peekUserMini(uid);
  if (hit) return Promise.resolve(hit);
  if (inflight.has(uid)) return inflight.get(uid);
  const p = getDoc(doc(getFirestore(), 'users', uid))
    .then((sn) => {
      if (!sn.exists()) return null;
      const d = sn.data() || {};
      const username = s(d.username) || s(d.name);
      const name = s(d.name) || username;
      const img = s(d.profileImg) || s(d.photoURL);
      if (!username && !img) return null;
      const v = { name, username, img, at: Date.now() };
      cache.set(uid, v);
      if (cache.size > 500) cache.delete(cache.keys().next().value);
      return v;
    })
    .catch(() => null)
    .finally(() => inflight.delete(uid));
  inflight.set(uid, p);
  return p;
}

// Join / chat line ko theek karo: { senderId, senderName, username, userImg }
// Turant wapas: agar cache me hai to theek kiya hua, warna jaisa tha (aur fetch shuru).
export function fixJoinLine(data, defaultImg) {
  if (!data || !data.senderId) return data;
  if (!isPlaceholder(data.senderName || data.username, data.userImg, defaultImg)) return data;
  const m = peekUserMini(data.senderId);
  if (!m) return data;
  return mergeLine(data, m, defaultImg);
}

export function mergeLine(data, m, defaultImg) {
  if (!m) return data;
  const badName = !s(data.senderName) || data.senderName === 'User';
  const badUser = !s(data.username) || data.username === 'User';
  const badImg = !s(data.userImg) || (!!defaultImg && data.userImg === defaultImg);
  return {
    ...data,
    ...(badName && (m.name || m.username) ? { senderName: m.name || m.username } : null),
    ...(badUser && m.username ? { username: m.username } : null),
    ...(badImg && m.img ? { userImg: m.img } : null),
  };
}

// Audience doc ({ uid, name, username, img }) theek karo (sirf placeholder ho to, cache se)
export function healAud(a, defaultImg) {
  if (!a || !a.uid) return a;
  if (!isPlaceholder(a.username || a.name, a.img, defaultImg)) return a;
  const m = peekUserMini(a.uid);
  if (!m) return a;
  const badName = !s(a.name) || a.name === 'User';
  const badUser = !s(a.username) || a.username === 'User';
  const badImg = !s(a.img) || (!!defaultImg && a.img === defaultImg);
  return {
    ...a,
    ...(badName && (m.name || m.username) ? { name: m.name || m.username } : null),
    ...(badUser && m.username ? { username: m.username } : null),
    ...(badImg && m.img ? { img: m.img } : null),
  };
}

// HOOK: in uids ke placeholder ho to background me asli naam/DP lao.
// Return = number; jab bhi naya data aaye badhta hai -> useMemo deps me daalo.
// items: [{ uid, name, img }]
export function useMiniHeal(items, defaultImg) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    let t = null;
    const bump = () => {
      if (t || !alive) return;
      t = setTimeout(() => { t = null; if (alive) setTick((x) => x + 1); }, 120);
    };
    const seen = new Set();
    for (const it of items || []) {
      const uid = it && it.uid;
      if (!uid || seen.has(uid) || seen.size > 60) continue;
      if (!isPlaceholder(it.name, it.img, defaultImg)) continue;
      seen.add(uid);
      if (peekUserMini(uid)) continue;
      getUserMini(uid).then((m) => { if (m) bump(); });
    }
    return () => { alive = false; if (t) clearTimeout(t); };
  }, [items, defaultImg]);
  return tick;
}
