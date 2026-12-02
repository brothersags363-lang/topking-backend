// HIDE ID (Official ghost mode)
// Settings > "Hide ID" (sirf Official ko dikhta hai) -> users/{uid}.hideId = true
// ON ho to official KISI BHI live / room me (locked ya public) jaye to:
//   na audience list, na "joined" msg, na viewer count, na naam / photo -> kisi ko pata nahi chalta.
//   Bas dekh / sun sakta hai (chat, gift, like, follow, seat band).
// Locked room me official hamesha ghost rehta hai (hideId off ho tab bhi).
import { Alert } from "react-native";
import { doc, getDoc, updateDoc } from "@react-native-firebase/firestore";
import { auth, db } from "../app/firebaseConfig";

let cache = null; // { uid, isOfficial, hideId, t }
let inflight = null;
const TTL = 5 * 60 * 1000;

const me = () => (auth && auth.currentUser ? auth.currentUser.uid : null);
const pack = (c) => ({ isOfficial: !!c.isOfficial, hideId: !!c.hideId, ghost: !!c.isOfficial && !!c.hideId });

// sync: cache me ho to turant, warna null
export function peekGhost() {
  const uid = me();
  if (!uid || !cache || cache.uid !== uid || Date.now() - cache.t > TTL) return null;
  return pack(cache);
}

// apna users doc pehle se padha ho to cache bhar do (extra read nahi)
export function rememberMyGhost(d) {
  const uid = me();
  if (!uid || !d) return;
  cache = { uid, isOfficial: d.isOfficial === true, hideId: d.hideId === true, t: Date.now() };
}

export function getMyGhost() {
  const hit = peekGhost();
  if (hit) return Promise.resolve(hit);
  const uid = me();
  if (!uid) return Promise.resolve({ isOfficial: false, hideId: false, ghost: false });
  if (inflight) return inflight;
  inflight = getDoc(doc(db, "users", uid))
    .then((s) => {
      rememberMyGhost(s.exists() ? s.data() : {});
      return pack(cache);
    })
    .catch(() => ({ isOfficial: false, hideId: false, ghost: false }))
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export async function setHideId(value) {
  const uid = me();
  if (!uid) throw new Error("Please login first");
  await updateDoc(doc(db, "users", uid), { hideId: !!value });
  if (cache && cache.uid === uid) cache = { ...cache, hideId: !!value, t: Date.now() };
}

let lastNotice = 0;
export function ghostNotice() {
  if (Date.now() - lastNotice < 1500) return;
  lastNotice = Date.now();
  Alert.alert("Hidden ID is ON", "You are invisible here. Turn off Hide ID in Settings to chat, gift, like or follow.");
}
