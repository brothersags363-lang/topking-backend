// Username ke baad dikhne wala tick — poore app me ek hi jagah se.
//
// Rules:
//  1. Admin ne verified tick (white / yellow) diya hai  -> sirf wahi tick dikhega
//  2. Tick nahi mila par face/ID verification complete  -> dhal (shield) me insaan wala tick (ID card jaisa)
//  3. Dono nahi -> kuch nahi
//
// Use:  <UserTick verified={x.verified} verifiedColor={x.verifiedColor} faceVerified={x.faceVerified} size={17} />
import React, { useEffect, useState } from "react";
import { View, Image } from "react-native";

export const GREY_V_TICK = require("../assets/images/grey-v-tick.webp");
import { MaterialCommunityIcons, Ionicons } from "@expo/vector-icons";
import { doc, getDoc } from "@react-native-firebase/firestore";
import { db, auth } from "../app/firebaseConfig";
import { fetchPub } from "../utils/api";

// user doc (faceStatus) ya already-mapped item (faceVerified) dono se chalta hai
export const isFaceVerified = (d) =>
  !!d &&
  (d.faceVerified === true ||
    d.faceStatus === "submitted" ||
    d.faceStatus === "approved");

// ---- uid se user ka asli status (admin tick + face tick) ----
// Live room / feed / list me jo `verified` flag aata hai wo purana ya adhura ho sakta hai.
// Isliye uid mile to user ka record ek baar padhte hain (10 min cache, har uid ka 1 read):
//   admin tick (white/yellow) hai  -> sirf wahi, face tick kabhi nahi
//   admin tick nahi + face done    -> face tick
const TTL = 10 * 60 * 1000;
const cache = new Map(); // uid -> { face, verified, color, t }
const inflight = new Map(); // uid -> Promise<info>
const UID_RE = /^[A-Za-z0-9]{20,40}$/; // seat_1 / host jaise fake ids pe read nahi

// Login wala: users/{uid} (pehle jaisa). GUEST (logout): server /pub/ticks (ek call me kai uid, 40ms jod kar)
// - guest ko users padhne ki ijazat nahi, pehle tick dikhta hi nahi tha / galat tha.
const waiting = new Map(); // uid -> [resolve]  (guest: ek call me kai uid)
let batchTimer = null;
const flushBatch = () => {
  batchTimer = null;
  const ids = Array.from(waiting.keys()).slice(0, 30);
  const resolvers = ids.map((u) => { const r = waiting.get(u); waiting.delete(u); return r; });
  if (waiting.size) batchTimer = setTimeout(flushBatch, 40);
  fetchPub("/pub/ticks?ids=" + ids.map(encodeURIComponent).join(","), 8000, 60000)
    .then((r) => (r && r.u) || {})
    .catch(() => ({}))
    .then((u) => {
      ids.forEach((uid, k) => {
        const x = u[uid];
        const info = x ? { face: !!x.f, verified: !!x.v, color: x.c || "white", t: Date.now() } : null;
        if (info) cache.set(uid, info);
        inflight.delete(uid);
        resolvers[k].forEach((res) => res(info));
      });
    });
};
const fetchViaServer = (uid) => {
  const p = new Promise((resolve) => {
    const list = waiting.get(uid) || [];
    list.push(resolve);
    waiting.set(uid, list);
  });
  inflight.set(uid, p);
  if (!batchTimer) batchTimer = setTimeout(flushBatch, 40);
  return p;
};

const fetchInfo = (uid, viaServer) => {
  const c = cache.get(uid);
  if (c && Date.now() - c.t < TTL) return Promise.resolve(c);
  if (inflight.has(uid)) return inflight.get(uid);
  // viaServer: lambi scroll list (live viewers) -> 30 user EK call me, server ki shared yaad se
  if (!auth.currentUser || viaServer) return fetchViaServer(uid);
  const p = getDoc(doc(db, "users", uid))
    .then((snap) => {
      const d = snap.exists() ? snap.data() : null;
      const info = {
        face: isFaceVerified(d),
        verified: d?.verified === true,
        color: d?.verifiedColor === "yellow" ? "yellow" : d?.verifiedColor === "blue" ? "blue" : "white",
        t: Date.now(),
      };
      cache.set(uid, info);
      return info;
    })
    .catch(() => null)
    .finally(() => inflight.delete(uid));
  inflight.set(uid, p);
  return p;
};

const isUid = (uid) => typeof uid === "string" && UID_RE.test(uid);

function useUserInfo(uid, viaServer) {
  const valid = isUid(uid);
  const [info, setInfo] = useState(() => (valid ? cache.get(uid) || null : null));
  useEffect(() => {
    if (!valid) { setInfo(null); return; }
    let alive = true;
    fetchInfo(uid, viaServer).then((r) => alive && r && setInfo(r));
    return () => { alive = false; };
  }, [uid, valid]);
  return info;
}

function UserTick({
  uid,
  verified,
  verifiedColor,
  faceVerified,
  size = 17,
  whiteColor = "#ffffff",
  style,
  viaServer = false, // lambi list: server se 30-30 ek saath (scroll halka, Firebase reads kam)
}) {
  // ASLI RECORD SE (uid ho to hamesha): video / comment me likha tick purana ho sakta hai
  // (jaise baad me Grey V mila par video me "white" likha reh gaya -> galat White tick dikhta tha).
  // Record aane tak props wala tick (jhalak / khaali na dikhe), aate hi asli.
  const lookup = isUid(uid);
  const info = useUserInfo(lookup ? uid : null, viaServer);
  const known = lookup && !!info;

  const adminOn = known ? info.verified === true : !!verified;
  const color = known ? info.color : verifiedColor;

  // 1) Admin tick (white / yellow) — iske saath face tick KABHI nahi
  if (adminOn) {
    // "yellow" tick ki jagah ab Grey V badge (photo wala) dikhta hai
    if (color === "yellow") {
      return (
        <Image
          source={GREY_V_TICK}
          style={[{ width: size, height: size, marginLeft: 4 }, style]}
          resizeMode="contain"
        />
      );
    }
    return (
      <MaterialCommunityIcons
        name="check-decagram"
        size={size}
        color={color === "blue" ? "#2FB8FF" : whiteColor /* blue = Creator tick (category verify) */}
        style={[{ marginLeft: 4 }, style]}
      />
    );
  }

  // 2) Face / ID verified tick — record aane tak ruko, taaki galat tick na chamke
  const faceOn = lookup ? info?.face === true : !!faceVerified;
  if (faceOn) {
    // ID CARD jaisa: dhal (shield) ke andar insaan - patli line wala, halka safed-grey.
    // Poore app me yahi ek jagah se (profile, live, comment, chat, list, ID card sab).
    return (
      <MaterialCommunityIcons
        name="shield-account-outline"
        size={Math.round(size * 1.05)}
        color="#d6d6da"
        style={[{ marginLeft: 4 }, style]}
      />
    );
  }

  return null;
}

export default React.memo(UserTick);
