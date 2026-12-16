// components/liveHosts.js
// ------------------------------------------------------------------
// Shared "who is live right now" store.
//
// * Ek hi Firestore listener (rooms collection) poori app ke liye,
//   chahe feed me 50 videos ho ya profile screen khuli ho.
// * all-live.js jaisi hi alive-rule: status ended/inactive/closed => band,
//   hostHeartbeat 10 min se purana => band, sirf public rooms.
// * useLiveHost(uid) => { id, type, title, viewers, cover, hostImg, asGuest } | null
//   uid khud host ho YA kisi aur ke live me SEAT / GUEST par baitha ho -> dono me live entry.
//   asGuest = true => kisi aur (hostId) ke live me baitha hai, cover = host ki DP.
//   Sirf usi host ka component re-render hota hai jiski live state badli.
// ------------------------------------------------------------------
import { useCallback, useSyncExternalStore } from 'react';
import { collection, onSnapshot, query, where, Timestamp } from '@react-native-firebase/firestore';
import { listenRecentRooms } from '../utils/recentRooms';
import { db } from '../app/firebaseConfig';
import { useBlockedIds } from '../utils/useBlockedIds';
import { setLivePreview } from '../utils/livePreview';

const HEARTBEAT_TIMEOUT = 10 * 60 * 1000;
const RECHECK_INTERVAL = 30 * 1000;
const ONE_DAY = 24 * 60 * 60 * 1000;

const toMs = (v) => {
  if (!v) return 0;
  try {
    if (typeof v === 'number') return v;
    if (typeof v === 'object' && v.seconds) return v.seconds * 1000;
    if (typeof v === 'object' && typeof v.toMillis === 'function') return v.toMillis();
    const p = new Date(v).getTime();
    return isNaN(p) ? 0 : p;
  } catch (e) {
    return 0;
  }
};

const heartbeatMs = (d) => toMs(d.hostHeartbeat) || toMs(d.lastHeartbeat);

const isAlive = (d) => {
  const s = d.status ? String(d.status).toLowerCase().trim() : '';
  if (s === 'ended' || s === 'inactive' || s === 'closed') return false;
  if (!['public', 'family'].includes(String(d.roomType || 'public').toLowerCase())) return false; // family live bhi

  const now = Date.now();
  const created = toMs(d.createdAt);
  if (created && now - created > ONE_DAY) return false;

  const hb = heartbeatMs(d);
  if (!hb) return true;
  return now - hb <= HEARTBEAT_TIMEOUT;
};

const validUrl = (v) =>
  typeof v === 'string' && v.trim().length > 10 ? v.trim() : null;

// ---------------- store ----------------
let rawRooms = {};          // roomId -> raw firestore data
let liveByHost = {};        // hostId -> stable entry object
const listeners = new Set();
let unsubscribeFs = null;   // ab functions ki list (do listener)
let recheckTimer = null;
let mergeTimer = null;
let rawNum = {};            // createdAt number wale rooms (LiveStart)
let rawTs = {};             // createdAt Timestamp wale rooms (livevideostart)

const sameEntry = (a, b) =>
  a && b &&
  a.id === b.id && a.type === b.type && a.layout === b.layout && a.title === b.title &&
  a.asGuest === b.asGuest && a.hostImg === b.hostImg &&
  a.viewers === b.viewers && a.cover === b.cover && a.hostId === b.hostId &&
  a.selfImg === b.selfImg && a.selfName === b.selfName && a.hostName === b.hostName;

const recompute = () => {
  const next = {};
  const guestOf = {}; // uid -> entry (kisi aur ke live me seat / guest)

  Object.keys(rawRooms).forEach((roomId) => {
    const d = rawRooms[roomId];
    if (!d || !isAlive(d)) return;

    const hostId = d.hostId || d.seatsData?.seat_1?.userId;
    if (!hostId) return;

    const created = toMs(d.createdAt);
    const prev = next[hostId];
    if (prev && prev._created >= created) return; // same host => newest room

    const hostImg =
      validUrl(d.hostImg) || validUrl(d.hostProfilePic) || validUrl(d.seatsData?.seat_1?.userImg) || null;
    const entry = {
      id: roomId,
      hostId,
      type: String(d.type || 'audio').toLowerCase(),
      // multiguest => MultiGuestRoom. Room doc me field ka naam `roomLayout` hai (LiveStart.js)
      layout: String(d.layout || d.roomLayout || '').toLowerCase() || null,
      title: d.title || d.roomName || 'Live',
      viewers: Math.max(0, Number(d.viewerCount) || 0),
      cover:
        validUrl(d.roomCover) || validUrl(d.cover) || validUrl(d.banner) ||
        validUrl(d.roomImg) || hostImg || validUrl(d.profileImg) || null,
      hostImg,
      hostName: d.hostName || d.host || d.seatsData?.seat_1?.userName || 'User',
      asGuest: false,
      selfImg: hostImg,
      selfName: d.hostName || d.host || d.seatsData?.seat_1?.userName || 'User',
      _created: created,
    };
    next[hostId] = entry;

    // SEAT (party / multi-guest) aur GUEST (video live) par baithe log -> unki video / profile par bhi LIVE
    // uid -> us baithe insaan ki apni DP / naam (Follow tab me usi ki photo dikhe)
    const seated = new Map();
    Object.values(d.seatsData || {}).forEach((st) => {
      if (st && st.userId && st.userId !== hostId) seated.set(st.userId, { img: validUrl(st.userImg), name: st.userName || st.realName });
    });
    Object.keys(d.guests || {}).forEach((uid) => {
      const g = d.guests[uid];
      if (uid && uid !== hostId && g) seated.set(uid, { img: validUrl(g && g.img), name: g && g.name });
    });
    seated.forEach((me, uid) => {
      const g = guestOf[uid];
      if (g && g._created >= created) return; // ek se zyada me ho -> naya wala
      guestOf[uid] = {
        ...entry,
        asGuest: true,
        cover: hostImg || entry.cover,
        selfImg: me.img || null,
        selfName: me.name || 'User',
      };
    });
  });

  // Khud host ho to host wali entry hi (guest wali nahi)
  Object.keys(guestOf).forEach((uid) => {
    if (!next[uid]) next[uid] = guestOf[uid];
  });

  // Purane object reuse karo jo badle nahi => useSyncExternalStore re-render skip
  let changed = Object.keys(next).length !== Object.keys(liveByHost).length;
  Object.keys(next).forEach((h) => {
    if (sameEntry(liveByHost[h], next[h])) next[h] = liveByHost[h];
    else changed = true;
  });

  if (changed) {
    liveByHost = next;
    listeners.forEach((l) => l());
  }
};

const start = () => {
  if (unsubscribeFs || !db) return;
  try {
    // SPEED: pehle poori `rooms` collection (purane ended rooms samet) har change par
    // JS thread par decode hoti thi -> app jam. Ab sirf pichhle 24 ghante ke rooms
    // (isAlive pehle se 1 din se purane rooms ko band maanta tha, to natija same).
    // createdAt kahin number (Date.now) aur kahin Timestamp (serverTimestamp) hai,
    // isliye dono type ke liye alag query.
    const since = Date.now() - ONE_DAY;
    const read = (snap) => {
      const m = {};
      snap.forEach((docItem) => {
        if (docItem.exists()) m[docItem.id] = docItem.data();
      });
      return m;
    };
    // SMOOTH: har room ke like/gift/heartbeat par poori recompute chalti thi -> feed/profile jhatke.
    // Pehla data turant, uske baad changes 600ms me ek baar.
    let firstMerge = true;
    const merge = () => {
      if (firstMerge) {
        firstMerge = false;
        rawRooms = { ...rawTs, ...rawNum };
        recompute();
        return;
      }
      if (mergeTimer) return;
      mergeTimer = setTimeout(() => {
        mergeTimer = null;
        rawRooms = { ...rawTs, ...rawNum };
        recompute();
      }, 600);
    };

    // COST FIX: app-wide shared listener (utils/recentRooms.js)
    const unsubShared = listenRecentRooms(
      db,
      (snap, key) => {
        if (key === 'num') rawNum = read(snap); else rawTs = read(snap);
        merge();
      },
      (e, key) => {
        if (key === 'num') rawNum = {}; else rawTs = {};
        merge();
      },
      { fast: false } // DP par LIVE tag ke liye 1 min wali list kaafi (bandwidth bachat)
    );
    unsubscribeFs = () => { unsubShared(); };
  } catch (e) {
    unsubscribeFs = null;
  }
  // Host crash ho jaye to snapshot nahi aata; isliye stale heartbeat local check.
  recheckTimer = setInterval(recompute, RECHECK_INTERVAL);
};

const stop = () => {
  if (unsubscribeFs) { unsubscribeFs(); unsubscribeFs = null; }
  if (recheckTimer) { clearInterval(recheckTimer); recheckTimer = null; }
  if (mergeTimer) { clearTimeout(mergeTimer); mergeTimer = null; }
  rawRooms = {};
  rawNum = {};
  rawTs = {};
  liveByHost = {};
};

const subscribe = (cb) => {
  listeners.add(cb);
  if (listeners.size === 1) start();
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0) stop();
  };
};

export function useLiveHost(hostId) {
  const { blocked } = useBlockedIds(); // BLOCK: blocked host ka live/ring nahi dikhe
  const getSnapshot = useCallback(
    () => (hostId && !blocked.has(hostId) ? liveByHost[hostId] || null : null),
    [hostId, blocked]
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

// POORA live map (uid -> entry), jaise Follow tab: "jinhe follow karte ho unme se kaun live / kisi live me baitha"
// Wahi ek shared listener (naya Firestore read nahi), badlav aate hi apne aap update.
const getAll = () => liveByHost;
export function useLiveHostsMap() {
  return useSyncExternalStore(subscribe, getAll, getAll);
}

// all-live.js ke openLiveRoom jaisa hi navigation
export function openLiveRoom(router, live) {
  if (!live || !live.id) return;
  // TURANT ENTRY: host DP / cover pehle se live screen ko de do (kaali screen nahi)
  setLivePreview(live.id, { hostId: live.hostId, hostImg: live.hostImg, cover: live.cover, title: live.title, hostName: live.hostName });
  if (live.type === 'video') {
    router.push({ pathname: '/videolive', params: { id: live.id, role: 'viewer' } });
  } else if (live.layout === 'multiguest') {
    router.push({ pathname: '/MultiGuestRoom', params: { id: live.id } });
  } else {
    router.push({ pathname: '/LiveRoom', params: { id: live.id, from: 'alllive', ...(live.layout ? { layout: live.layout } : {}) } });
  }
}
