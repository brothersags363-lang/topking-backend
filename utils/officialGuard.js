// OFFICIAL GUARD
//  - Official (users/{uid}.isOfficial === true) ko koi KICK ya BLOCK nahi kar sakta.
//  - isOfficialUid(uid): cached (10 min) check. Ek uid ka ek hi read.
//  - guardNotOfficial(uid, "kick" | "block"): official hai to alert + false, warna true.
import { Alert } from "react-native";
import { doc, getDoc } from "@react-native-firebase/firestore";
import { db } from "../app/firebaseConfig";

const TTL = 10 * 60 * 1000;
const cache = new Map(); // uid -> { v, t }
const inflight = new Map();

export function peekOfficial(uid) {
  const c = uid ? cache.get(uid) : null;
  return c && Date.now() - c.t < TTL ? c.v : null;
}

// Data pehle se haath me ho (users doc) to cache bhar do — baad me read nahi lagega
export function rememberOfficial(uid, isOfficial) {
  if (uid) cache.set(uid, { v: isOfficial === true, t: Date.now() });
}

export function isOfficialUid(uid) {
  if (!uid) return Promise.resolve(false);
  const hit = peekOfficial(uid);
  if (hit !== null) return Promise.resolve(hit);
  if (inflight.has(uid)) return inflight.get(uid);
  const p = getDoc(doc(db, "users", uid))
    .then((s) => {
      const v = s.exists() && s.data().isOfficial === true;
      cache.set(uid, { v, t: Date.now() });
      return v;
    })
    .catch(() => false)
    .finally(() => inflight.delete(uid));
  inflight.set(uid, p);
  return p;
}

const MSG = {
  kick: "Official accounts can't be kicked or removed.",
  block: "Official accounts can't be blocked.",
};

export async function guardNotOfficial(uid, action = "kick") {
  if (await isOfficialUid(uid)) {
    Alert.alert("Official", MSG[action] || MSG.kick);
    return false;
  }
  return true;
}
