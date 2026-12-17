// =====================================================================
// TOOTI DP KO THEEK KARNA (self-heal)
//
// DP badalne par purani file mit jaati thi, par uska link videos / live room / comments / chat
// me copy hokar pada rehta tha -> photo kabhi nahi aati, gola KAALA (10 min baad bhi).
// DP link me user ki ID hoti hai:  https://cdn.topkingapp.com/dp/{uid}/xxxx.jpg
// Photo fail ho -> isi ID se us user ki TAAZA DP server (/pub/ticks, 30 ek call me, 10 min cache) se.
// =====================================================================
import { fetchPub } from './api';

const DP_UID_RE = /\/dp\/([A-Za-z0-9_-]{10,64})\//;
const mem = new Map(); // uid -> { at, url }
const TTL = 10 * 60 * 1000;
const waiting = new Map(); // uid -> [resolve]
let timer = null;

/** link se uid (DP wala link na ho to '') */
export function dpUidFromUrl(u) {
  const m = typeof u === 'string' ? u.match(DP_UID_RE) : null;
  return m ? m[1] : '';
}

function flush() {
  timer = null;
  const ids = Array.from(waiting.keys()).slice(0, 30);
  const res = ids.map((u) => { const r = waiting.get(u); waiting.delete(u); return r; });
  if (waiting.size) timer = setTimeout(flush, 60);
  fetchPub('/pub/ticks?ids=' + ids.map(encodeURIComponent).join(','), 8000, 60000)
    .then((r) => (r && r.u) || {})
    .catch(() => ({}))
    .then((u) => {
      ids.forEach((id, k) => {
        const url = (u[id] && typeof u[id].p === 'string' && u[id].p) || '';
        mem.set(id, { at: Date.now(), url });
        res[k].forEach((fn) => fn(url));
      });
    });
}

/** us user ki taaza DP ('' = nahi mili) */
export function getLiveDp(uid) {
  if (!uid) return Promise.resolve('');
  const c = mem.get(uid);
  if (c && Date.now() - c.at < TTL) return Promise.resolve(c.url);
  return new Promise((resolve) => {
    const list = waiting.get(uid) || [];
    list.push(resolve);
    waiting.set(uid, list);
    if (!timer) timer = setTimeout(flush, 60);
  });
}

/** tooti photo ka link -> naya link (ya '' agar kuch nahi mila / wahi purana hai) */
export async function healDpUrl(badUrl, uidHint) {
  const uid = uidHint || dpUidFromUrl(badUrl);
  if (!uid) return '';
  const url = await getLiveDp(uid);
  return url && url !== badUrl ? url : '';
}
