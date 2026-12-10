// COST/SPEED FIX: pehle har profile par user ke SAARE videos (bina limit) download hote the.
// Ek heavy account par 1 query = 1000s reads => Firestore free quota khatam => poora app atakta tha.
// Ab: list limit ke saath, aur likes/views ka total server par sum hota hai (docs download nahi hote).
import {
  collection, query, where, orderBy, limit, getDocs, startAfter,
  getAggregateFromServer, getCountFromServer, sum, doc, getDoc,
} from '@react-native-firebase/firestore';
import { Image as ExpoImage } from 'expo-image';
import { db } from '../app/firebaseConfig';
import { serverFirst, apiProfileVideos, apiProfileTotals, takeFirstVideos } from './serverFirst';

const TTL = 2 * 60 * 1000;
const listCache = new Map();
const totalsCache = new Map();

const fresh = (m, k) => {
  const h = m.get(k);
  return h && Date.now() - h.ts < TTL ? h.v : null;
};

export const clearUserVideosCache = (uid) => {
  if (uid) {
    for (const k of Array.from(listCache.keys())) if (k.startsWith(uid + ':')) listCache.delete(k);
    totalsCache.delete(uid);
  } else {
    listCache.clear();
    totalsCache.clear();
  }
};

// Newest `max` videos. Index na ho to bina orderBy ke fallback (phir bhi limit ke saath).
export async function fetchUserVideos(uid, max = 60, { force = false } = {}) {
  if (!uid) return [];
  const key = uid + ':' + max;
  if (!force) {
    const hit = fresh(listCache, key);
    if (hit) return hit;
  }
  const col = collection(db, 'all_videos');
  let snap;
  try {
    snap = await getDocs(query(col, where('userId', '==', uid), orderBy('createdAt', 'desc'), limit(max)));
  } catch (e) {
    snap = await getDocs(query(col, where('userId', '==', uid), limit(max)));
  }
  const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  listCache.set(key, { ts: Date.now(), v: list });
  return list;
}

// IS MAHINE (India time, 1 tarikh se) ki videos — creator tick pages ke liye.
// Pehle newest 300 videos laate the (bhaari, page der se khulta / kaala dikhta) aur pichhle mahine
// ki videos bhi "complete" gin leta tha. Ab sirf is mahine ki (max 300), 2 min cache.
const monthCache = new Map();
export async function fetchMonthVideos(uid, { force = false } = {}) {
  if (!uid) return [];
  const IST = 5.5 * 60 * 60 * 1000;
  const d = new Date(Date.now() + IST);
  const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - IST);
  const key = uid + ':' + start.getTime();
  if (!force) {
    const hit = fresh(monthCache, key);
    if (hit) return hit;
  }
  const col = collection(db, 'all_videos');
  let list;
  try {
    const snap = await getDocs(
      query(col, where('userId', '==', uid), where('createdAt', '>=', start), orderBy('createdAt', 'desc'), limit(300))
    );
    list = snap.docs.map((x) => ({ id: x.id, ...x.data() }));
  } catch (e) {
    // index / net dikkat -> purana tareeka (newest 300), rules file khud is mahine wali chhaant leti hai
    list = await fetchUserVideos(uid, 300);
  }
  monthCache.set(key, { ts: Date.now(), v: list });
  return list;
}

// {likes, views, count} - server par gin/jod (docs download nahi hote, 1 read / 1000 videos).
// COUNT FIX: pehle count + likes-sum + views-sum EK hi query me the; wo fail hoti to count bhi
// null ho jata aur profile par sirf loaded 30 videos dikhte. Ab count alag (sabse bharosemand
// getCountFromServer), sum alag. Ek fail ho to doosra phir bhi aata hai. Full scan KABHI nahi.
let sumBroken = false;
export async function fetchUserVideoTotals(uid, { force = false } = {}) {
  if (!uid) return null;
  if (!force) {
    const hit = fresh(totalsCache, uid);
    if (hit) return hit;
  }
  // SPEED: pehle server (1 sec), phone ki query sirf backup
  try {
    const { v: sv } = await serverFirst(
      () => apiProfileTotals(uid, force).then((r) => {
        if (!r || r.count == null) throw new Error('no count');
        return { count: Number(r.count), likes: r.likes == null ? null : Number(r.likes), views: r.views == null ? null : Number(r.views) };
      }),
      () => phoneTotals(uid),
      3000
    );
    if (sv) {
      totalsCache.set(uid, { ts: Date.now(), v: sv });
      return sv;
    }
  } catch (e) {}
  return null;
}

async function phoneTotals(uid) {
  const q = query(collection(db, 'all_videos'), where('userId', '==', uid));
  const [c, sums] = await Promise.all([
    getCountFromServer(q).then((r) => Number(r.data().count || 0)).catch((e) => {
      __DEV__ && console.log('VIDEO COUNT ERROR =', e?.code, e?.message);
      return null;
    }),
    // Index na ho (failed-precondition) to is session me dobara mat bhejo -> baar-baar warning nahi
    sumBroken
      ? Promise.resolve(null)
      : getAggregateFromServer(q, { likes: sum('likes'), views: sum('views') })
          .then((r) => r.data())
          .catch((e) => {
            if (String(e?.code || '').endsWith('failed-precondition')) sumBroken = true;
            __DEV__ && console.log('VIDEO SUM ERROR =', e?.code, '(firestore.indexes.json deploy karo)');
            return null;
          }),
  ]);
  if (c == null && !sums) throw new Error('totals failed');
  return {
    count: c, // null = count nahi mila
    likes: sums ? Number(sums.likes || 0) : null, // null = sum nahi mila (list se jodo)
    views: sums ? Number(sums.views || 0) : null,
  };
}

// Thumbnails pehle se cache me (scroll karte hi turant dikhen, khaali dabba na dikhe)
const prefetchThumbs = (list) => {
  try {
    const urls = list.map((v) => v && v.thumbnail).filter(Boolean);
    if (urls.length) ExpoImage.prefetch(urls, 'memory-disk');
  } catch (e) {}
};

// =====================================================================
// PAGE-BY-PAGE (Instagram jaisa): profile me 1000+ videos ho tab bhi sab dikhe.
// Pehle sirf 60 aati thin, uske baad kuch nahi. Ab:
//   const pager = createVideoPager(uid);
//   list = await pager.first();   // pinned + pehli 30
//   list = await pager.next();    // agli 30 (neeche scroll par); null = kuch naya nahi
//   pager.done                    // saari aa gayin
// =====================================================================
async function fetchUserVideosPage(uid, { after = null, size = 30, fallback = false } = {}) {
  const col = collection(db, 'all_videos');
  let snap;
  if (!fallback) {
    try {
      snap = await getDocs(
        query(
          col,
          where('userId', '==', uid),
          orderBy('createdAt', 'desc'),
          ...(after ? [startAfter(after)] : []),
          limit(size)
        )
      );
    } catch (e) {
      // sirf INDEX ki dikkat (failed-precondition) par bina orderBy wala tareeka. Net / timeout
      // ki galti par nahi -> wo upar se dobara try hota hai (pehle galat order me atak jaata tha)
      if (!String(e?.code || e?.message || '').includes('failed-precondition')) throw e;
      fallback = true; // index nahi bana -> bina orderBy (doc id ke order me), sort client par
    }
  }
  if (fallback) {
    snap = await getDocs(
      query(col, where('userId', '==', uid), ...(after ? [startAfter(after)] : []), limit(size))
    );
  }
  const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  return {
    list,
    last: snap.docs.length ? snap.docs[snap.docs.length - 1] : after,
    done: snap.docs.length < size,
    fallback,
  };
}

// Pinned (max 3) alag se: page me na aayein tab bhi hamesha sabse upar dikhein.
// PIN FIX: pehle sirf ek "pinned == true" query thi; wo fail hoti (rules / index) to pinned
// video dikhti hi nahi thi (purani video pehli 30 me nahi aati). Ab do raste:
//   1) users/{uid}.pinnedVideoIds -> har ID ka seedha getDoc (hamesha chalta hai)
//   2) purani pins (jinki ID user doc me nahi) ke liye wahi query
async function fetchPinnedVideos(uid) {
  const out = new Map();
  const byIds = (async () => {
    try {
      const u = await getDoc(doc(db, 'users', uid));
      const ids = (u.exists() && Array.isArray(u.data().pinnedVideoIds) ? u.data().pinnedVideoIds : []).slice(0, 10);
      const snaps = await Promise.all(ids.map((id) => getDoc(doc(db, 'all_videos', String(id))).catch(() => null)));
      snaps.forEach((d) => {
        if (d && d.exists()) {
          const v = { id: d.id, ...d.data() };
          if (v.pinned && v.userId === uid) out.set(v.id, v);
        }
      });
    } catch (e) {}
  })();
  const byQuery = (async () => {
    try {
      const snap = await getDocs(
        query(collection(db, 'all_videos'), where('userId', '==', uid), where('pinned', '==', true), limit(10))
      );
      snap.docs.forEach((d) => { if (!out.has(d.id)) out.set(d.id, { id: d.id, ...d.data() }); });
    } catch (e) {}
  })();
  await Promise.all([byIds, byQuery]);
  // Sirf 3 sabse nayi pin (purane users ke paas 4-5 pinned ho sakte hain)
  return Array.from(out.values())
    .filter((v) => v.status !== 'blocked' && v.hidden !== true)
    .sort((a, b) => (Number(b.pinnedAt) || 0) - (Number(a.pinnedAt) || 0))
    .slice(0, PIN_SHOW);
}
const PIN_SHOW = 3;

// SPEED: pehli baar sirf `firstSize` (9 = screen bhar) -> profile turant khulti hai.
// Uske baad scroll par `pageSize` ke page (thumbnails pehle se prefetch).
export function createVideoPager(uid, pageSize = 12, firstSize = pageSize) {
  let last = null;
  let orderedDone = false;
  let fallback = false;
  let items = [];
  let ids = new Set();
  let firstP = null;   // pehla page chal raha ho to next() uska intezaar kare
  let busyP = null;    // ek saath do next() -> dono ko wahi result (null nahi)
  let total = null;    // asli kul videos (server count) -> setTotal()
  // FIX "sirf 9 video": jin purani videos me createdAt nahi, wo orderBy query me aati hi nahi thi.
  // Ordered list khatam + kul ginti se kam mili -> bina orderBy wali query se baaki dhoondho (aakhir me).
  let rest = null;     // { last, done }

  // SERVER MODE: pehla page server se aaya to aage ke page bhi server se (tez, atakta nahi)
  let srv = null; // { cursor, done }

  let pinIds = new Set(); // sirf yahi (max 3) "Pinned" dikhenge, baaki pinned normal video jaise
  const merge = (arr) => {
    arr.forEach((v) => {
      if (v && v.id && !ids.has(v.id)) {
        ids.add(v.id);
        items.push(v.pinned && !pinIds.has(v.id) ? { ...v, pinned: false } : v);
      }
    });
  };
  const needRest = () => orderedDone && total != null && items.length < total;
  const isDone = () => (srv ? srv.done : orderedDone && (!needRest() || (rest && rest.done)));

  const pageOnce = async () => {
    if (srv) {
      if (srv.done) return;
      let r = null;
      let err = null;
      for (let i = 0; i < 2 && !r; i++) {
        try { r = await apiProfileVideos(uid, srv.cursor, pageSize); } catch (e) {
          err = e;
          if (i < 1) await new Promise((res) => setTimeout(res, 700));
        }
      }
      if (!r) throw err || new Error('page failed');
      const list = Array.isArray(r.videos) ? r.videos : [];
      prefetchThumbs(list);
      merge(list);
      srv.cursor = r.cursor || null;
      srv.done = !!r.done || !r.cursor;
      return;
    }
    if (!orderedDone) {
      const page = await fetchUserVideosPage(uid, { after: last, size: pageSize, fallback });
      prefetchThumbs(page.list);
      merge(page.list);
      last = page.last;
      orderedDone = page.done || !page.last;
      fallback = page.fallback;
      return;
    }
    if (!needRest()) return;
    if (!rest) rest = { last: null, done: false };
    if (rest.done) return;
    const col = collection(db, 'all_videos');
    const snap = await getDocs(
      query(col, where('userId', '==', uid), ...(rest.last ? [startAfter(rest.last)] : []), limit(30))
    );
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    prefetchThumbs(list);
    merge(list);
    rest.last = snap.docs.length ? snap.docs[snap.docs.length - 1] : rest.last;
    rest.done = snap.docs.length < 30 || items.length >= total;
  };

  return {
    get done() {
      return isDone();
    },
    // server ka kul count (profile ko pata chalte hi bata do)
    setTotal(n) {
      const v = Number(n);
      if (Number.isFinite(v) && v >= 0) total = v;
    },
    first() {
      last = null;
      orderedDone = false;
      fallback = false;
      rest = null;
      srv = null;
      items = [];
      ids = new Set();
      firstP = (async () => {
        // feed / tap par pehle se maanga hua pehla page ho to wahi (turant)
        const warm = takeFirstVideos(uid);
        const viaServer = () =>
          (warm || apiProfileVideos(uid, null, firstSize)).then((r) => {
            if (!r || !Array.isArray(r.videos)) throw new Error('bad videos reply');
            return r;
          });
        // SLOW NET: pehla page fail ho to 3 baar tak dobara (0.6s, 1.2s) — warna profile par
        // sirf purani cache wali kuch videos reh jaati thin aur "load more" bhi nahi chalta tha
        const firstPage = async () => {
          let err = null;
          for (let i = 0; i < 3; i++) {
            try { return await fetchUserVideosPage(uid, { size: firstSize }); } catch (e) {
              err = e;
              if (i < 2) await new Promise((r) => setTimeout(r, 600 * (i + 1)));
            }
          }
          throw err;
        };
        const viaPhone = () => Promise.all([firstPage(), fetchPinnedVideos(uid)]);
        const { v: got, src } = await serverFirst(viaServer, viaPhone, 2500);
        if (src === 'server') {
          const pins = Array.isArray(got.pins) ? got.pins : [];
          prefetchThumbs(pins);
          prefetchThumbs(got.videos);
          pinIds = new Set(pins.map((v) => v.id));
          merge(pins);
          merge(got.videos);
          srv = { cursor: got.cursor || null, done: !!got.done || !got.cursor };
          return items.slice();
        }
        const [page, pins] = got;
        prefetchThumbs(pins);
        prefetchThumbs(page.list);
        pinIds = new Set(pins.map((v) => v.id));
        merge(pins);
        merge(page.list);
        last = page.last;
        orderedDone = page.done || !page.last;
        fallback = page.fallback;
        return items.slice();
      })();
      const p = firstP;
      p.finally(() => { if (firstP === p) firstP = null; }).catch(() => {});
      return p;
    },
    // agla page. null = kuch naya nahi (sab aa chuki). Khaali page par atakta nahi (4 tak aage dekhta hai).
    async next() {
      if (firstP) {
        try { await firstP; } catch (e) {}
      }
      if (busyP) return busyP;
      if (isDone()) return null;
      busyP = (async () => {
        const before = items.length;
        for (let i = 0; i < 4 && !isDone(); i++) {
          await pageOnce();
          if (items.length > before) break;
        }
        return items.length > before ? items.slice() : null;
      })();
      try {
        return await busyP;
      } finally {
        busyP = null;
      }
    },
  };
}

// ---------------------------------------------------------------------
// INSTAGRAM JAISA: profile khulte hi pichhli baar wali (cached) grid dikhti hai. Taaza pehla page
// aane par grid CHHOTI nahi hoti: jo cached videos abhi taaza list tak nahi pahunchi (unse purani),
// wo neeche bani rehti hain. Pager aage badhta hai to wo taaza se badal jaati hain;
// jo delete ho chuki wo apne aap hat jaati hain (frontier unke paar jaate hi). Sab aa gaya (done) => sirf taaza.
// ---------------------------------------------------------------------
const tsOf = (v) => {
  const c = v && v.createdAt;
  if (!c) return 0;
  if (typeof c === 'number') return c;
  if (typeof c.toMillis === 'function') return c.toMillis();
  if (c.seconds != null) return Number(c.seconds) * 1000;
  if (c._seconds != null) return Number(c._seconds) * 1000;
  const n = Date.parse(c);
  return Number.isFinite(n) ? n : 0;
};

export function blendWithCached(fresh, cached, done) {
  const list = Array.isArray(fresh) ? fresh : [];
  if (done || !Array.isArray(cached) || !cached.length) return list;
  const ids = new Set(list.map((v) => v && v.id));
  let frontier = Infinity;
  list.forEach((v) => {
    if (v && !v.pinned) {
      const t = tsOf(v);
      if (t && t < frontier) frontier = t;
    }
  });
  if (frontier === Infinity) return list;
  const extra = cached.filter((v) => {
    if (!v || !v.id || ids.has(v.id) || v.pinned) return false;
    const t = tsOf(v);
    return !!t && t < frontier;
  });
  return extra.length ? list.concat(extra) : list;
}
