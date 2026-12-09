// Live rooms ke chhote helpers (video live + party rooms):
//  - makeSeen(): gift keys ka chhota set -> socket se aaya gift Firestore echo par dobara na chale
//  - makeRecent(ms): ek user ki entry ek hi baar dikhe (socket + Firestore dono se aaye tab bhi)
//  - pickStr(...): pehli SAAF (trim) value -> " " jaisa khaali naam / photo nahi likha jata
//  - my identity cache: apna naam / photo / level phone me -> live me ghuste hi entry turant (Firestore ka wait nahi)
import AsyncStorage from "@react-native-async-storage/async-storage";

export function makeSeen(max = 300) {
  const set = new Set();
  const order = [];
  return {
    // true = pehle dekh chuke (skip). false = naya (ab mark ho gaya)
    seen(key) {
      if (!key) return false;
      if (set.has(key)) return true;
      set.add(key);
      order.push(key);
      if (order.length > max) set.delete(order.shift());
      return false;
    },
  };
}

export function makeRecent(ms = 60000) {
  const m = new Map();
  return {
    // true = abhi haal me dikha chuke (skip)
    hit(key) {
      if (!key) return false;
      const now = Date.now();
      const t = m.get(key);
      if (t && now - t < ms) return true;
      m.set(key, now);
      if (m.size > 500) {
        m.forEach((v, k) => {
          if (now - v > ms) m.delete(k);
        });
      }
      return false;
    },
  };
}

export function pickStr(...vals) {
  for (const v of vals) {
    if (typeof v === "string") {
      const t = v.trim();
      if (t && t !== "null" && t !== "undefined") return t;
    }
  }
  return "";
}

// users doc (+ auth user) -> saaf naam / username / photo
export function cleanIdentity(data, authUser, fallbackImg) {
  const d = data || {};
  const a = authUser || {};
  const username = pickStr(d.username, d.name, a.displayName) || "User";
  const name = pickStr(d.name, d.username, a.displayName) || username;
  const img = pickStr(d.profileImg, d.photoURL, a.photoURL) || fallbackImg || "";
  return { name, username, img };
}

const KEY = (uid) => `liveMe:${uid}`;
const mem = new Map();

// cache se turant (memory -> phone). null = pehli baar
export async function loadMyLiveIdentity(uid) {
  if (!uid) return null;
  if (mem.has(uid)) return mem.get(uid);
  try {
    const raw = await AsyncStorage.getItem(KEY(uid));
    if (raw) {
      const v = JSON.parse(raw);
      if (v && v.name) {
        mem.set(uid, v);
        return v;
      }
    }
  } catch (e) {}
  return null;
}

// memory se turant (sync) - pehle render me hi naam/DP (live jaldi khule)
export function peekMyLiveIdentity(uid) {
  return uid ? mem.get(uid) || null : null;
}

export function saveMyLiveIdentity(uid, v) {
  if (!uid || !v || !v.name) return;
  mem.set(uid, v);
  AsyncStorage.setItem(KEY(uid), JSON.stringify(v)).catch(() => {});
}
