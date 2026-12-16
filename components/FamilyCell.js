import React, { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import Image from "./FastImage"; // SPEED: cached image (list scroll par baar-baar download nahi)
import { useRouter } from "../utils/safeRouter";
import { doc, getDoc, getDocs, collection, query, where, onSnapshot } from "@react-native-firebase/firestore";
import { auth, db } from "../app/firebaseConfig";
import { syncMyFamily } from "../utils/familyUtils";
import AsyncStorage from "@react-native-async-storage/async-storage";

// TEZ: kis user ki kaunsi family (naam + logo) yaad -> profile khulte hi Family turant
// (pehle 3 Firestore read ke baad 10-30 sec me aata tha). Asli jaanch peeche, badla to update.
const FAM_KEY = "family_cell_v1";
const famMem = new Map(); // uid -> { id, name, logo } | null
let famLoaded = false;
const famReady = AsyncStorage.getItem(FAM_KEY)
  .then((raw) => {
    const o = raw ? JSON.parse(raw) : {};
    Object.keys(o || {}).forEach((k) => { if (!famMem.has(k)) famMem.set(k, o[k]); });
  })
  .catch(() => {})
  .finally(() => { famLoaded = true; });
let famSaveT = null;
function famRemember(uid, fam) {
  const v = fam ? { id: fam.id, name: fam.name || "", logo: fam.logo || "", status: "approved" } : null;
  const old = famMem.get(uid);
  if (JSON.stringify(old ?? null) === JSON.stringify(v)) return;
  famMem.set(uid, v);
  if (famMem.size > 300) famMem.delete(famMem.keys().next().value);
  if (famSaveT) return;
  famSaveT = setTimeout(() => {
    famSaveT = null;
    const o = {};
    famMem.forEach((val, k) => { o[k] = val; });
    AsyncStorage.setItem(FAM_KEY, JSON.stringify(o)).catch(() => {});
  }, 1000);
}

// Profile ke premium card (Rank | Angels | ___) ka teesra khana.
// - User family me NAHI hai  -> `fallback` dikhata hai (Share button)
// - User family me HAI       -> logo + "Family" + family ka naam, tap par familyDetail khulta hai
//
// Family kaise dhundhta hai (users doc ke familyId par bharosa nahi, kyunki jab leader kisi ko
// add karta hai to uska users doc sirf wo khud update kar sakta hai):
//   1) users doc me familyId ho to wahi
//   2) warna familyRequests (accepted / joined) se
//   3) warna jo approved family ka leader ho
// Phir family ka naam / logo families doc se live aata hai.
async function findFamilyId(uid, userDoc) {
  if (userDoc?.familyId) return userDoc.familyId;

  try {
    const rq = await getDocs(query(collection(db, "familyRequests"), where("userId", "==", uid)));
    const hit = rq.docs.find((d) => ["accepted", "joined"].includes(d.data().status));
    if (hit) {
      const id = hit.data().familyId;
      const [f, m] = await Promise.all([
        getDoc(doc(db, "families", id)),
        getDoc(doc(db, "families", id, "members", uid)),
      ]);
      if (f.exists() && f.data().status === "approved" && m.exists()) return id;
    }
  } catch (e) {}

  try {
    const mine = await getDocs(query(collection(db, "families"), where("leaderId", "==", uid)));
    const ok = mine.docs.find((d) => d.data().status === "approved");
    if (ok) return ok.id;
  } catch (e) {}

  return null;
}

export default function FamilyCell({ userId, data, fallback = null, bar = null }) {
  const router = useRouter();
  const [own, setOwn] = useState(undefined);   // users doc (jab data prop na ho)
  const uid = userId || data?.uid || data?.id;
  const [fam, setFam] = useState(() => (uid && famMem.get(uid)) || null);
  const [fid, setFid] = useState(() => (uid && famMem.get(uid)?.id) || null);

  // phone ki yaad der se khuli (app abhi khula) -> aate hi dikhao
  useEffect(() => {
    if (!uid || famLoaded) return;
    let alive = true;
    famReady.then(() => {
      const c = famMem.get(uid);
      if (alive && c) { setFam((f) => f || c); setFid((x) => x || c.id); }
    });
    return () => { alive = false; };
  }, [uid]);
  const isMe = !!uid && uid === auth.currentUser?.uid;

  useEffect(() => {
    if (data || !uid) return;
    return onSnapshot(doc(db, "users", uid), (s) => setOwn(s.data() || {}), () => setOwn({}));
  }, [data, uid]);

  const userDoc = data || own;
  const ready = userDoc !== undefined;

  // apni profile khuli ho to apna users doc family ke sath sync kar do
  useEffect(() => {
    if (isMe) syncMyFamily(uid).catch(() => {});
  }, [isMe, uid]);

  useEffect(() => {
    if (!uid || !ready) return;
    let alive = true;
    findFamilyId(uid, userDoc).then((id) => {
      if (!alive) return;
      setFid(id);
      if (!id) { setFam(null); famRemember(uid, null); }
    });
    return () => { alive = false; };
  }, [uid, ready, userDoc?.familyId]);

  useEffect(() => {
    if (!fid) return;
    return onSnapshot(doc(db, "families", fid),
      (s) => {
        const f = s.exists() && s.data().status === "approved" ? { id: s.id, ...s.data() } : null;
        setFam(f);
        if (uid) famRemember(uid, f);
      },
      () => {});
  }, [fid, uid]);

  if (!fam) return fallback;

  // PROFILE STAR BAR (Tiki jaisa): apna chhota card, har mobile me same size, lamba naam "..."
  if (bar) {
    const { card, small, big, z, alone } = bar;
    return (
      <TouchableOpacity
        activeOpacity={0.8}
        style={[card, { flexShrink: 0, maxWidth: alone ? "100%" : "40%" }]}
        onPress={() => router.push({ pathname: "/familyDetail", params: { id: fam.id } })}
      >
        {!!fam.logo && (
          <Image source={{ uri: fam.logo }} style={{ width: z(30), height: z(30), borderRadius: z(6), marginRight: z(7), backgroundColor: "#fff" }} />
        )}
        <View style={{ flexShrink: 1, minWidth: 0 }}>
          <Text allowFontScaling={false} numberOfLines={1} style={small}>Family</Text>
          <Text allowFontScaling={false} numberOfLines={1} style={big}>{fam.name}</Text>
        </View>
      </TouchableOpacity>
    );
  }

  return (
    <TouchableOpacity
      activeOpacity={0.8}
      style={s.cell}
      onPress={() => router.push({ pathname: "/familyDetail", params: { id: fam.id } })}
    >
      {!!fam.logo && <Image source={{ uri: fam.logo }} style={s.logo} />}
      <View style={{ flexShrink: 1 }}>
        <Text style={s.label}>Family</Text>
        <Text style={s.name} numberOfLines={1}>{fam.name}</Text>
      </View>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  cell: {
    flexDirection: "row", alignItems: "center",
    paddingHorizontal: 10, paddingVertical: 4, marginHorizontal: 4, maxWidth: 130,
  },
  logo: { width: 34, height: 34, borderRadius: 8, marginRight: 8, backgroundColor: "#fff" },
  label: { color: "#888", fontSize: 11 },
  name: { color: "#fff", fontSize: 14, fontWeight: "800" },
});
