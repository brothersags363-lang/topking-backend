import { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { doc, getDoc } from "@react-native-firebase/firestore";
import { onAuthStateChanged } from "@react-native-firebase/auth";
import { auth, db } from "./firebaseConfig";

// null = checking, true = official, false = not official
//
// TEZ + SASTA: pehle har screen (For You, har live) khulte hi Firestore se user doc padha jaata tha
// (kabhi 5-6 sec, aur har baar ek read ka kharcha). Ab ek baar padha -> app bhar yaad + phone me save.
// Agli baar app khulte hi turant (purana jawab), aur peeche se ek baar taaza check (10 min me ek baar).
const KEY = "is_official_v1";
const FRESH_MS = 10 * 60 * 1000;
let mem = null; // { uid, v, at }
let inflight = null; // { uid, p }

function readMem(uid) {
  return mem && mem.uid === uid ? mem.v : null;
}

async function loadSaved(uid) {
  if (mem && mem.uid === uid) return mem;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const r = raw ? JSON.parse(raw) : null;
    if (r && r.uid === uid && typeof r.v === "boolean") {
      if (!mem || mem.uid !== uid) mem = { uid, v: r.v, at: 0 }; // at 0 = taaza check abhi baaki
    }
  } catch (_) {}
  return mem && mem.uid === uid ? mem : null;
}

function check(uid) {
  if (inflight && inflight.uid === uid) return inflight.p;
  const p = getDoc(doc(db, "users", uid))
    .then((snap) => {
      const v = snap.exists() && snap.data().isOfficial === true;
      mem = { uid, v, at: Date.now() };
      AsyncStorage.setItem(KEY, JSON.stringify({ uid, v })).catch(() => {});
      return v;
    })
    .catch(() => (readMem(uid) === true)) // net fail: purana jawab (na ho to false)
    .finally(() => { if (inflight && inflight.p === p) inflight = null; });
  inflight = { uid, p };
  return p;
}

export default function useIsOfficial() {
  const [isOfficial, setIsOfficial] = useState(() => {
    const u = auth?.currentUser?.uid;
    return u ? readMem(u) : null;
  });

  useEffect(() => {
    let active = true;

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!active) return;

      if (!user) {
        setIsOfficial(false);
        return;
      }

      const saved = await loadSaved(user.uid);
      if (!active) return;
      if (saved) setIsOfficial(saved.v);
      if (saved && Date.now() - saved.at < FRESH_MS) return; // abhi-abhi check hua -> dobara read nahi

      const v = await check(user.uid);
      if (active) setIsOfficial(v);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return isOfficial;
}
