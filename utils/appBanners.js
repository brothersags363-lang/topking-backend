// =====================================================
// APP BANNERS (sirf admin lagata / hatata hai - bina app update)
// Explore + All-live ke slide banner. Date + time (IST) ke hisaab se apne aap chalu / band.
// Purane 6 banner bhi isi list me hain (builtin 1..6) - admin unhe bhi hata sakta hai.
// Phone me save rehte hain -> page turant; server se 10 min me max ek baar taaza.
//   const slides = useBannerSlides('explore');   // [{ key, src }]
// =====================================================
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import { useEffect, useMemo, useState } from 'react';
import { API_BASE, fetchT, fetchPub } from './api';
import { DEFAULT_BANNERS } from '../constants/defaultBanners';

const KEY = 'appBanners:v2';
const REFRESH_MS = 10 * 60 * 1000;

// IST "YYYY-MM-DD HH:mm" (ya sirf date) -> ms
export function bannerMs(s, end) {
  if (!s) return end ? Infinity : -Infinity;
  const [d, t] = String(s).split(' ');
  const ms = Date.parse(`${d}T${t || (end ? '23:59' : '00:00')}:${end ? '59' : '00'}+05:30`);
  return Number.isFinite(ms) ? ms : end ? Infinity : -Infinity;
}

// server se kabhi kuch nahi aaya (pehli baar, net nahi) -> purane 6 banner
const DEFAULT_LIST = DEFAULT_BANNERS.map((_, i) => ({ id: 'builtin_' + (i + 1), builtin: i + 1 }));
const store = { list: DEFAULT_LIST, at: 0, loaded: false, loading: null, subs: new Set() };

function publish(list) {
  store.list = Array.isArray(list) ? list : [];
  store.subs.forEach((f) => { try { f(store.list); } catch (_) {} });
}

async function refresh(force) {
  if (store.loading) return store.loading;
  if (!force && store.at && Date.now() - store.at < REFRESH_MS) return null;
  store.loading = (async () => {
    try {
      // Cloudflare (paas wala) pehle; na mile to purana POST raasta
      let d = null;
      try { d = await fetchPub('/pub/banners', 8000); } catch (_) {
        const r = await fetchT(API_BASE + '/banners', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }, 12000);
        d = await r.json();
      }
      if (d && d.success && Array.isArray(d.list)) {
        store.at = Date.now();
        publish(d.list);
        AsyncStorage.setItem(KEY, JSON.stringify(d.list)).catch(() => {});
      }
    } catch (_) {}
    store.loading = null;
  })();
  return store.loading;
}

function ensureLoaded() {
  if (store.loaded) { refresh(false); return; }
  store.loaded = true;
  AsyncStorage.getItem(KEY)
    .then((raw) => { if (raw && !store.at) publish(JSON.parse(raw)); })
    .catch(() => {})
    .finally(() => refresh(true));
  AppState.addEventListener('change', (st) => { if (st === 'active') refresh(false); });
}

// [{ key, src }] - Image ko seedha src do
export function useBannerSlides(where) {
  const [list, setList] = useState(store.list);
  const [tick, setTick] = useState(0); // har minute: time aane / jaane par banner khud badle
  useEffect(() => {
    ensureLoaded();
    store.subs.add(setList);
    if (list !== store.list) setList(store.list);
    const t = setInterval(() => setTick((x) => x + 1), 60 * 1000);
    return () => { store.subs.delete(setList); clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const minute = Math.floor(Date.now() / 60000);
  return useMemo(() => {
    const now = Date.now();
    const out = [];
    list.forEach((b) => {
      if (!b) return;
      if (where && Array.isArray(b.where) && !b.where.includes(where)) return;
      if (now < bannerMs(b.from, false) || now > bannerMs(b.to, true)) return;
      const src = b.url ? { uri: b.url } : DEFAULT_BANNERS[(Number(b.builtin) || 0) - 1];
      if (src) out.push({ key: b.id || String(out.length), src });
    });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, where, minute, tick]);
}

// admin save ke baad turant dikhe
export function setAppBannersLocal(list) {
  store.at = Date.now();
  const on = (list || []).filter((b) => b && b.on !== false);
  publish(on);
  AsyncStorage.setItem(KEY, JSON.stringify(on)).catch(() => {});
}
