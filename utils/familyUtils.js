import {
  doc, getDoc, getDocs, setDoc, updateDoc, collection, query, where,
  serverTimestamp, deleteField,
} from "@react-native-firebase/firestore";
import { db } from "../app/firebaseConfig";
import { uploadImage } from "./uploadImage";

export const REVIEW_HOURS = 72;     // family request review time
export const MAX_MEMBERS = 100;     // ek family me max members
export const Y = "#FFE500";         // Tiki yellow
export const DEFAULT_AVATAR = "https://cdn-icons-png.flaticon.com/512/3135/3135715.png";

// ---- Family sirf Grey V (verifiedColor "yellow" = Grey V) ya Blue V bana sakta hai ----
// White tick wale family nahi bana sakte.
export const canCreateFamily = (u) => !!(u && u.verified === true && (u.verifiedColor === "yellow" || u.verifiedColor === "blue"));

export const toMs = (t) => (t?.toMillis ? t.toMillis() : typeof t === "number" ? t : 0);

export const remainingText = (deadlineMs) => {
  if (!deadlineMs) return "";
  const diff = deadlineMs - Date.now();
  if (diff <= 0) return "Review will be done soon";
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  return `${h}h ${m}m baki`;
};

export const fmtPoints = (n) => {
  n = Number(n) || 0;
  if (n >= 1e6) return (n / 1e6).toFixed(2) + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(1) + "K";
  return String(n);
};

// User ka apna data family ke sath sync karta hai (client-side, rules-safe):
//  - leader ki family approve ho gayi -> leader ko members me daalo + users doc update
//  - leader ne join request accept ki -> user ka users doc update
//  - family disable/delete hui -> user se family hata do
export async function syncMyFamily(uid) {
  if (!uid) return;
  const uRef = doc(db, "users", uid);
  const u = (await getDoc(uRef)).data() || {};

  const mine = await getDocs(query(collection(db, "families"), where("leaderId", "==", uid)));
  const approved = mine.docs.find((d) => d.data().status === "approved");

  if (approved && u.familyId !== approved.id) {
    const f = approved.data();
    await setDoc(doc(db, "families", approved.id, "members", uid), {
      uid, role: "leader",
      username: u.username || "", name: u.name || "",
      photoURL: u.profileImg || u.photoURL || "", verified: !!u.verified,
      points: 0, joinedAt: serverTimestamp(),
    }, { merge: true });
    await updateDoc(uRef, {
      familyId: approved.id, familyName: f.name, familyLogo: f.logo || "", familyRole: "leader",
    });
    return;
  }

  if (!u.familyId) {
    const rq = await getDocs(query(collection(db, "familyRequests"), where("userId", "==", uid)));
    const acc = rq.docs.find((d) => d.data().status === "accepted");
    if (acc) {
      const fs = await getDoc(doc(db, "families", acc.data().familyId));
      if (fs.exists() && fs.data().status === "approved") {
        await updateDoc(uRef, {
          familyId: fs.id, familyName: fs.data().name, familyLogo: fs.data().logo || "", familyRole: "member",
        });
      }
      await updateDoc(acc.ref, { status: "joined" });
    }
    return;
  }

  const fs = await getDoc(doc(db, "families", u.familyId));
  const mem = fs.exists() ? await getDoc(doc(db, "families", u.familyId, "members", uid)) : null;
  // family band/delete hui ya leader ne member se hata diya -> family hata do
  if (!fs.exists() || fs.data().status !== "approved" || !mem || !mem.exists()) {
    await updateDoc(uRef, {
      familyId: deleteField(), familyName: deleteField(), familyLogo: deleteField(), familyRole: deleteField(),
    });
  } else if ((u.familyLogo || "") !== (fs.data().logo || "") || (u.familyName || "") !== (fs.data().name || "")) {
    // leader ne logo / naam badla -> member ke users doc me bhi refresh
    await updateDoc(uRef, { familyLogo: fs.data().logo || "", familyName: fs.data().name || "" });
  }
}


// Logo upload -> apna server -> Cloudflare R2
export async function uploadFamilyLogo(uri) {
  return uploadImage(uri, "family");
}


// ===== FAMILY POINTS (Tiki jaisa) — server gift ke waqt jodta hai (backend/familyPoints.js) =====
// Member ko gift mile ya member gift bheje -> family points. Weekly (Monday se) / Monthly (1 tarikh se), India time.
const IST_MS = 5.5 * 60 * 60 * 1000;
export const famMonthKey = (ts = Date.now()) => {
  const d = new Date(ts + IST_MS);
  return `m${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};
export const famWeekKey = (ts = Date.now()) => {
  const d = new Date(ts + IST_MS);
  const day = (d.getUTCDay() + 6) % 7;
  const mon = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day));
  return `w${mon.getUTCFullYear()}${String(mon.getUTCMonth() + 1).padStart(2, "0")}${String(mon.getUTCDate()).padStart(2, "0")}`;
};
// period: "week" | "month". Purana mahina / hafta ka number kabhi nahi (0)
export const famPoints = (f, period = "month") => {
  if (!f) return 0;
  const v = period === "week"
    ? (f.wKey === famWeekKey() ? Number(f.wPoints) : 0)
    : (f.mKey === famMonthKey() ? Number(f.mPoints) : 0);
  return Number.isFinite(v) && v > 0 ? v : 0;
};
// member ka yogdaan (contribution) is hafte / mahine
export const memberPoints = (m, period = "month") => {
  if (!m) return 0;
  const v = period === "week" ? Number(m.wPts && m.wPts[famWeekKey()]) : Number(m.mPts && m.mPts[famMonthKey()]);
  return Number.isFinite(v) && v > 0 ? v : 0;
};
// hafta / mahina khatam hone me kitna time (ranking reset)
export const periodEndsIn = (period = "month") => {
  const now = Date.now();
  const d = new Date(now + IST_MS);
  let end;
  if (period === "week") {
    const day = (d.getUTCDay() + 6) % 7;
    end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 7) - IST_MS;
  } else {
    end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) - IST_MS;
  }
  const ms = Math.max(0, end - now);
  const days = Math.floor(ms / 86400000);
  const hrs = Math.floor((ms % 86400000) / 3600000);
  return days > 0 ? `${days}d ${hrs}h` : `${hrs}h ${Math.floor((ms % 3600000) / 60000)}m`;
};
