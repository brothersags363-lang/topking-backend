// utils/singleLive.js
// =====================================================================
// EK ID = EK HI LIVE
//
// PROBLEM: user live A me tha -> kisi ki profile / chat / follow list se live B khola (push)
//          -> live A ki screen stack me neeche ZINDA reh jati thi: audience me naam, Agora
//          awaaz, saare Firestore listeners chalu. Aise 5-6 live me ek hi ID "baithi" dikhti thi
//          aur phone bhi slow ho jata tha (har purani screen background me kaam karti thi).
//          Heartbeat purani screen se audience doc dobara bana deta tha.
//          App kill hone par bhi naam live me atka rehta tha.
//
// AB:      Har live screen withSingleLive(...) se lipti hai.
//          - Nayi live screen khulte hi purani (non-host) live screen ka andar wala hissa
//            UNMOUNT ho jata hai -> uska apna cleanup chalta hai: audience doc delete,
//            seat khaali, Agora band, listeners band. (Purani screen ab sirf kaala khaali View.)
//          - Back karke purani screen par aaye to wo apne aap taaza join karti hai.
//          - Same screen par roomId badle (replace / swipe) to bhi remount -> purane room se hat'ta hai.
//          - Aakhri room AsyncStorage me yaad rehta hai: app kill hua tha to agli baar app khulte hi
//            (ya naya live kholte hi) purane room se naam hata diya jata hai.
//          - Host ki apni live kabhi evict nahi hoti (warna uska live band ho jata).
// =====================================================================
import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import useLiveStackCollapse from './useLiveStackCollapse';

const STORE_KEY = 'tk_single_live_v1';
const STABLE_AVATAR = 'https://cdn-icons-png.flaticon.com/512/149/149071.png';

let fb = null;
const getFb = () => {
  if (fb) return fb;
  try {
    const m = require('../app/firebaseConfig');
    const fs = require('@react-native-firebase/firestore');
    fb = { db: m.db, auth: m.auth, fs };
  } catch (_) {
    fb = { db: null, auth: null, fs: null };
  }
  return fb;
};

// token -> { roomId, evict, isHost }
const screens = new Map();
let seq = 0;

// Chhota box (mini live) jo screen band hone ke baad bhi chal raha hai: { roomId, close, detach }
let miniLive = null;
export function setMiniLive(roomId, handlers) {
  miniLive = { roomId: String(roomId), ...handlers };
}
export function clearMiniLive(roomId) {
  if (!miniLive) return;
  if (roomId && miniLive.roomId !== String(roomId)) return;
  miniLive = null;
}

// ---------------------------------------------------------------------
// Firestore: mujhe kisi room se hatao (audience doc + meri seat / request)
// Host ka room kabhi nahi chhuta.
// ---------------------------------------------------------------------
export async function removeMeFromRoom(roomId, uid) {
  const { db, fs } = getFb();
  if (!db || !fs || !roomId || !uid) return;
  const { doc, getDoc, deleteDoc, updateDoc, deleteField } = fs;
  try {
    await deleteDoc(doc(db, 'rooms', roomId, 'audience', uid));
  } catch (_) {}
  try {
    const snap = await getDoc(doc(db, 'rooms', roomId));
    if (!snap.exists()) return;
    const d = snap.data() || {};
    if (d.hostId === uid || roomId === uid) return;
    const upd = {};
    const seats = d.seatsData || {};
    Object.keys(seats).forEach((k) => {
      if (k !== 'seat_1' && seats[k] && seats[k].userId === uid) {
        upd['seatsData.' + k] = { userId: null, userName: 'Open', userImg: STABLE_AVATAR, isMuted: false };
      }
    });
    if (d.speakerRequests && d.speakerRequests[uid]) upd['speakerRequests.' + uid] = deleteField();
    if (d.seatInvites && d.seatInvites[uid]) upd['seatInvites.' + uid] = deleteField();
    const jobs = [];
    if (Object.keys(upd).length) jobs.push(updateDoc(doc(db, 'rooms', roomId), upd).catch(() => {}));
    // video live guest seat (alag write: ek field reject ho to baaki cleanup na ruke)
    if (d.guests && d.guests[uid]) {
      jobs.push(updateDoc(doc(db, 'rooms', roomId), { ['guests.' + uid]: deleteField() }).catch(() => {}));
    }
    await Promise.all(jobs);
  } catch (_) {}
}

async function readStore() {
  try {
    const raw = await AsyncStorage.getItem(STORE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}
function writeStore(v) {
  try {
    if (v) AsyncStorage.setItem(STORE_KEY, JSON.stringify(v)).catch(() => {});
    else AsyncStorage.removeItem(STORE_KEY).catch(() => {});
  } catch (_) {}
}

// Pichli baar app kill / crash hua tha aur kisi room me naam reh gaya tha -> hatao.
// keepRoomId: jis room me abhi ja rahe hain use mat chhuo.
async function cleanupStale(keepRoomId) {
  const s = await readStore();
  if (!s || !s.roomId || s.isHost) return;
  if (keepRoomId && s.roomId === keepRoomId) return;
  // abhi koi screen usi room me khuli hai -> stale nahi
  for (const v of screens.values()) if (v.roomId === s.roomId) return;
  if (miniLive && miniLive.roomId === s.roomId) return; // chhote box me chal raha hai
  const uid = getFb().auth?.currentUser?.uid;
  if (!uid || uid !== s.uid) { writeStore(null); return; }
  await removeMeFromRoom(s.roomId, uid);
  const now = await readStore();
  if (now && now.roomId === s.roomId) writeStore(null);
}

// App start par ek baar (login ready hone ke baad)
let launchCleanDone = false;
export function cleanupStaleLiveOnLaunch() {
  if (launchCleanDone) return;
  launchCleanDone = true;
  const { auth } = getFb();
  if (!auth) return;
  try {
    const { onAuthStateChanged } = require('@react-native-firebase/auth');
    const unsub = onAuthStateChanged(auth, (u) => {
      if (!u) return;
      try { unsub(); } catch (_) {}
      // thoda ruk ke: app ke startup kaam ke beech network na ghere
      setTimeout(() => { cleanupStale(null).catch(() => {}); }, 4000);
    });
  } catch (_) {}
}

// mini live ka record (app kill ho to agli baar naam hatane ke liye)
export function rememberLive(roomId) {
  const uid = getFb().auth?.currentUser?.uid;
  if (uid && roomId) writeStore({ roomId: String(roomId), uid, isHost: false, at: Date.now() });
}
export function forgetLive(roomId) {
  readStore().then((s) => {
    if (s && s.roomId === String(roomId) && !screens.size) writeStore(null);
  });
}

function claim(token, roomId, evict, isHost) {
  const uid = getFb().auth?.currentUser?.uid || null;
  // Chhota box chal raha hai: usi live me wapas aaye -> sirf box band (naam rehne do),
  // doosre live me gaye -> purane live se poori tarah bahar.
  if (miniLive) {
    const m = miniLive;
    miniLive = null;
    try {
      if (m.roomId === roomId) m.detach && m.detach();
      else m.close && m.close();
    } catch (_) {}
  }
  // baaki sab (non-host) live screens ko hatao
  screens.forEach((v, t) => {
    if (t === token || v.isHost) return;
    try { v.evict(); } catch (_) {}
    // safety net: screen ka cleanup na chale tab bhi naam hat jaye
    if (uid && v.roomId && v.roomId !== roomId) removeMeFromRoom(v.roomId, uid);
    screens.delete(t);
  });
  screens.set(token, { roomId, evict, isHost: !!isHost });
  cleanupStale(roomId).catch(() => {}).finally(() => {
    if (screens.has(token) && uid) writeStore({ roomId, uid, isHost: !!isHost, at: Date.now() });
  });
}

function release(token) {
  const v = screens.get(token);
  screens.delete(token);
  if (!v) return;
  // koi aur screen abhi active hai to uska record rehne do
  if (screens.size) {
    const last = [...screens.values()].pop();
    const uid = getFb().auth?.currentUser?.uid;
    if (uid && last) writeStore({ roomId: last.roomId, uid, isHost: last.isHost, at: Date.now() });
    return;
  }
  // screen chhote box me gayi hai -> record rehne do (box band hone par mitega)
  if (miniLive && miniLive.roomId === v.roomId) return;
  readStore().then((s) => {
    // beech me nayi screen aa gayi ho (swipe / replace) to uska record mat mitao
    if (!screens.size && s && s.roomId === v.roomId && !(miniLive && miniLive.roomId === v.roomId)) writeStore(null);
  });
}

function setHost(token, isHost) {
  const v = screens.get(token);
  if (!v || v.isHost === !!isHost) return;
  v.isHost = !!isHost;
  readStore().then((s) => {
    if (s && s.roomId === v.roomId) writeStore({ ...s, isHost: !!isHost });
  });
}

const Ctx = React.createContext(null);

// Live screen ke andar: jab pata chale ki main host hoon -> mujhe kabhi evict mat karna
export function useSingleLiveHost(isHost) {
  const token = useContext(Ctx);
  useEffect(() => {
    if (token) setHost(token, !!isHost);
  }, [token, isHost]);
}

// ---------------------------------------------------------------------
// ATTACHED BOX: live screen khuli hai par user upar doosre page par gaya (profile / wallet / chat...)
// -> live peeche chalta rehta hai aur us page par chhota box dikhta hai.
//   { token, roomId, hostName, hostImage, canClose, open(), close() }
// ---------------------------------------------------------------------
let attached = null;
const attachedSubs = new Set();
function setAttached(v) {
  attached = v;
  attachedSubs.forEach((f) => { try { f(v); } catch (_) {} });
}
function clearAttached(token) {
  if (attached && (!token || attached.token === token)) setAttached(null);
}
export function useAttachedLive() {
  const [v, setV] = useState(attached);
  useEffect(() => {
    attachedSubs.add(setV);
    setV(attached);
    return () => { attachedSubs.delete(setV); };
  }, []);
  return v;
}

// room ki host photo / naam (box ke liye) - ek baar padh ke yaad
const roomInfoCache = new Map();
async function getRoomInfo(roomId) {
  if (roomInfoCache.has(roomId)) return roomInfoCache.get(roomId);
  const { db, fs } = getFb();
  let info = { hostName: 'Live', hostImage: null, hostId: null };
  try {
    const snap = await fs.getDoc(fs.doc(db, 'rooms', roomId));
    if (snap.exists()) {
      const d = snap.data() || {};
      const s1 = (d.seatsData && d.seatsData.seat_1) || {};
      info = {
        hostName: d.hostName || s1.userName || 'Live',
        hostImage: d.hostImg || s1.userImg || d.profileImg || null,
        hostId: d.hostId || s1.userId || null,
      };
      roomInfoCache.set(roomId, info);
    }
  } catch (_) {}
  return info;
}

export function withSingleLive(Comp, routePath) {
  function SingleLive(props) {
    // Back = seedha wahin jahan se PEHLA live khola tha (beech ke purane live / profile hat jaate hain)
    useLiveStackCollapse('live');
    const params = useLocalSearchParams();
    const rawId = Array.isArray(params?.id) ? params.id[0] : params?.id;
    const roomId = rawId ? String(rawId) : '';
    const tokenRef = useRef(null);
    if (!tokenRef.current) tokenRef.current = 'sl_' + ++seq;
    const token = tokenRef.current;

    const [evicted, setEvicted] = useState(false);
    const [closed, setClosed] = useState(false); // box ka ✕ dabaya -> ye live khatam, wapas aaye to seedha peeche
    const [gen, setGen] = useState(0);
    const router = useRouter();
    const focusedRef = useRef(true);
    const mountedRef = useRef(true);
    useEffect(() => () => { mountedRef.current = false; clearAttached(token); }, [token]);

    // shuruaati host andaza (role param / apna uid = roomId); screen baad me pakka karti hai
    const uid = getFb().auth?.currentUser?.uid;
    const guessHost = String(params?.role || '') === 'host' || (!!uid && roomId === uid);

    useEffect(() => {
      if (!roomId || evicted || closed) return undefined;
      claim(token, roomId, () => { clearAttached(token); setEvicted(true); }, guessHost);
      return () => release(token);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [roomId, evicted, closed, token]);

    // Back karke wapas is screen par aaye -> taaza join.
    // Blur (upar profile / wallet / chat khula) -> thodi der baad us page par chhota box.
    useFocusEffect(
      useCallback(() => {
        focusedRef.current = true;
        clearAttached(token);
        if (closed) {
          // box se live band kar diya tha -> is khaali screen par mat ruko
          try { if (router.canGoBack()) router.back(); else router.replace('/'); } catch (_) {}
          return undefined;
        }
        if (evicted) {
          setGen((g) => g + 1);
          setEvicted(false);
        }
        return () => {
          focusedRef.current = false;
          if (evicted || closed || !roomId) return;
          // back karke bahar nikal rahe ho to unmount ho jayega -> box nahi (timer check karta hai)
          setTimeout(async () => {
            if (!mountedRef.current || focusedRef.current || !screens.has(token)) return;
            const info = await getRoomInfo(roomId);
            if (!mountedRef.current || focusedRef.current || !screens.has(token)) return;
            const me = screens.get(token);
            const uidNow = getFb().auth?.currentUser?.uid;
            const isHostNow = !!(me && me.isHost) || (!!uidNow && info.hostId === uidNow);
            setAttached({
              token,
              roomId,
              hostName: info.hostName,
              hostImage: info.hostImage,
              canClose: !isHostNow,
              open: () => {
                clearAttached(token);
                const href = { pathname: routePath, params: { ...(params || {}) } };
                try {
                  if (routePath && typeof router.dismissTo === 'function') router.dismissTo(href);
                  else router.back();
                } catch (_) {
                  try { router.back(); } catch (__) {}
                }
              },
              close: () => {
                clearAttached(token);
                if (isHostNow) return; // host ka live box se band nahi hota
                setClosed(true);       // andar wali screen unmount -> apna poora cleanup (naam / seat / awaaz)
              },
            });
          }, 450);
        };
      }, [evicted, closed, roomId, token])
    );

    if (evicted || closed) return <View style={{ flex: 1, backgroundColor: '#000' }} />;
    return (
      <Ctx.Provider value={token}>
        <Comp key={roomId + ':' + gen} {...props} />
      </Ctx.Provider>
    );
  }
  SingleLive.displayName = 'SingleLive(' + (Comp.displayName || Comp.name || 'Live') + ')';
  return SingleLive;
}

export default withSingleLive;
