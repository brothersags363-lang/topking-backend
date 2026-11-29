// COST/SPEED FIX: pehle har profile par user ke SAARE videos (bina limit) download hote the.
// Ek heavy account par 1 query = 1000s reads => Firestore free quota khatam => poora app atakta tha.
// Ab: list limit ke saath, aur likes/views ka total server par sum hota hai (docs download nahi hote).
import {
  collection, query, where, orderBy, limit, getDocs, startAfter,
  getAggregateFromServer, getCountFromServer, sum, doc, getDoc,
} from '@react-native-firebase/firestore';
import { Image as ExpoImage } from 'expo-image';
import { db } from '../app/firebaseConfig';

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
  if (c == null && !sums) return null;
  const v = {
    count: c, // null = count nahi mila
    likes: sums ? Number(sums.likes || 0) : null, // null = sum nahi mila (list se jodo)
    views: sums ? Number(sums.views || 0) : null,
  };
  totalsCache.set(uid, { ts: Date.now(), v });
  return v;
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
  let done = false;
  let busy = false;
  let fallback = false;
  let items = [];
  let ids = new Set();

  let pinIds = new Set(); // sirf yahi (max 3) "Pinned" dikhenge, baaki pinned normal video jaise
  const merge = (arr) => {
    arr.forEach((v) => {
      if (v && v.id && !ids.has(v.id)) {
        ids.add(v.id);
        items.push(v.pinned && !pinIds.has(v.id) ? { ...v, pinned: false } : v);
      }
    });
  };

  return {
    get done() {
      return done;
    },
    async first() {
      last = null;
      done = false;
      fallback = false;
      items = [];
      ids = new Set();
      const [page, pins] = await Promise.all([
        fetchUserVideosPage(uid, { size: firstSize }),
        fetchPinnedVideos(uid),
      ]);
      prefetchThumbs(pins);
      prefetchThumbs(page.list);
      pinIds = new Set(pins.map((v) => v.id));
      merge(pins);
      merge(page.list);
      last = page.last;
      done = page.done;
      fallback = page.fallback;
      return items.slice();
    },
    async next() {
      if (done || busy || !last) return null;
      busy = true;
      try {
        const page = await fetchUserVideosPage(uid, { after: last, size: pageSize, fallback });
        prefetchThumbs(page.list);
        const before = items.length;
        merge(page.list);
        last = page.last;
        done = page.done;
        return items.length > before ? items.slice() : null;
      } finally {
        busy = false;
      }
    },
  };
}
