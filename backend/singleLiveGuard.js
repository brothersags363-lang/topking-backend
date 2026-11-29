// backend/singleLiveGuard.js
// =====================================================================
// EK ID = EK HI LIVE  (server guard)
//
// Server Firestore ki saari `rooms/{roomId}/audience/{uid}` docs sunta hai.
// Agar ek hi uid 2+ rooms ki audience me mile -> sirf SABSE NAYE room me rakho,
// baaki sab rooms se hatao (audience doc delete + uski seat / guest seat / request saaf).
//
// Kyun server par: purana app version, app crash, doosra phone, net gaya - kuch bhi ho,
// database me ek user ek hi live me dikhega. Server start hote hi jo naam pehle se
// 5-6 live me atke hain wo bhi saaf ho jate hain.
//
// Saath me: jis room ka doc hi nahi raha / live khatam ho gaya, uski audience me bache naam,
// aur 45 min se heartbeat (lastSeen) na bhejne wale naam bhi hata diye jate hain.
//
// server.js me:  require("./singleLiveGuard")({ admin, db });
// Firestore index: koi naya index nahi chahiye (bina filter wali collectionGroup query).
// =====================================================================

const STABLE_AVATAR = "https://cdn-icons-png.flaticon.com/512/149/149071.png";
const STALE_LASTSEEN_MS = 45 * 60 * 1000; // LiveRoom viewer 15 min me heartbeat likhta hai
const SWEEP_MS = 5 * 60 * 1000;
const CONCURRENCY = 5;

const ms = (v) => {
  if (!v) return 0;
  if (typeof v === "number") return v;
  if (typeof v.toMillis === "function") return v.toMillis();
  if (typeof v._seconds === "number") return v._seconds * 1000;
  if (typeof v.seconds === "number") return v.seconds * 1000;
  return 0;
};

// ---------------------------------------------------------------------
// Pure logic (bina Firestore ke test ho sakta hai)
// ---------------------------------------------------------------------
class AudienceIndex {
  constructor() {
    this.byUser = new Map(); // uid -> Map(roomId -> { t, lastSeen })
  }

  set(uid, roomId, t, lastSeen) {
    let m = this.byUser.get(uid);
    if (!m) { m = new Map(); this.byUser.set(uid, m); }
    m.set(roomId, { t: t || 0, lastSeen: lastSeen || 0 });
  }

  remove(uid, roomId) {
    const m = this.byUser.get(uid);
    if (!m) return;
    m.delete(roomId);
    if (!m.size) this.byUser.delete(uid);
  }

  // Ye user kin rooms se hatna chahiye: sabse naya (t) rakho, baaki sab.
  // Apna (roomId === uid) room kabhi count/delete nahi hota.
  extras(uid) {
    const m = this.byUser.get(uid);
    if (!m) return [];
    const rooms = [...m.entries()].filter(([roomId]) => roomId !== uid);
    if (rooms.length < 2) return [];
    rooms.sort((a, b) => b[1].t - a[1].t || b[1].lastSeen - a[1].lastSeen);
    return rooms.slice(1).map(([roomId]) => roomId);
  }

  stale(now, maxAge) {
    const out = [];
    this.byUser.forEach((m, uid) => {
      m.forEach((v, roomId) => {
        if (roomId !== uid && v.lastSeen && now - v.lastSeen > maxAge) out.push({ uid, roomId });
      });
    });
    return out;
  }

  rooms() {
    const s = new Set();
    this.byUser.forEach((m) => m.forEach((_v, roomId) => s.add(roomId)));
    return [...s];
  }

  usersIn(roomId) {
    const out = [];
    this.byUser.forEach((m, uid) => { if (m.has(roomId)) out.push(uid); });
    return out;
  }
}

function register({ admin, db }) {
  const FieldValue = admin.firestore.FieldValue;
  const idx = new AudienceIndex();
  const pending = new Set(); // "uid|roomId"
  const queue = [];
  let running = 0;

  async function removeFromRoom(uid, roomId, reason) {
    const roomRef = db.collection("rooms").doc(roomId);
    let room = null;
    try {
      const snap = await roomRef.get();
      room = snap.exists ? snap.data() || {} : null;
    } catch (_) {}
    // host ko apne hi room se kabhi mat hatao
    if (room && room.hostId === uid) return;
    try { await roomRef.collection("audience").doc(uid).delete(); } catch (_) {}
    if (!room) return;
    const upd = {};
    const seats = room.seatsData || {};
    Object.keys(seats).forEach((k) => {
      if (k !== "seat_1" && seats[k] && seats[k].userId === uid) {
        upd["seatsData." + k] = { userId: null, userName: "Open", userImg: STABLE_AVATAR, isMuted: false };
      }
    });
    if (room.speakerRequests && room.speakerRequests[uid]) upd["speakerRequests." + uid] = FieldValue.delete();
    if (room.seatInvites && room.seatInvites[uid]) upd["seatInvites." + uid] = FieldValue.delete();
    if (room.guests && room.guests[uid]) upd["guests." + uid] = FieldValue.delete();
    if (Object.keys(upd).length) {
      try { await roomRef.update(upd); } catch (_) {}
    }
    if (reason) console.log("SINGLE LIVE: removed", uid, "from", roomId, "(" + reason + ")");
  }

  function pump() {
    while (running < CONCURRENCY && queue.length) {
      const job = queue.shift();
      running += 1;
      removeFromRoom(job.uid, job.roomId, job.reason)
        .catch(() => {})
        .finally(() => {
          running -= 1;
          pending.delete(job.uid + "|" + job.roomId);
          pump();
        });
    }
  }

  function enqueue(uid, roomId, reason) {
    const k = uid + "|" + roomId;
    if (pending.has(k)) return;
    pending.add(k);
    queue.push({ uid, roomId, reason });
    pump();
  }

  function enforce(uid) {
    idx.extras(uid).forEach((roomId) => enqueue(uid, roomId, "doosre live me gaya"));
  }

  // Dead rooms (doc nahi / ended) ki audience saaf
  async function sweepDeadRooms() {
    const ids = idx.rooms();
    for (let i = 0; i < ids.length; i += 100) {
      const refs = ids.slice(i, i + 100).map((id) => db.collection("rooms").doc(id));
      let snaps = [];
      try { snaps = await db.getAll(...refs); } catch (_) { continue; }
      snaps.forEach((s) => {
        const d = s.exists ? s.data() || {} : null;
        const st = d && d.status ? String(d.status).toLowerCase().trim() : "";
        const dead = !d || st === "ended" || st === "inactive" || st === "closed";
        if (!dead) return;
        idx.usersIn(s.id).forEach((uid) => {
          if (uid !== s.id) enqueue(uid, s.id, "live khatam");
        });
      });
    }
  }

  function sweep() {
    idx.stale(Date.now(), STALE_LASTSEEN_MS).forEach(({ uid, roomId }) => enqueue(uid, roomId, "heartbeat band"));
    sweepDeadRooms().catch(() => {});
  }

  let first = true;
  let unsub = null;
  function subscribe() {
    try { unsub && unsub(); } catch (_) {}
    unsub = db.collectionGroup("audience").onSnapshot(
      (snap) => {
        const touched = new Set();
        snap.docChanges().forEach((c) => {
          const ref = c.doc.ref;
          const roomRef = ref.parent && ref.parent.parent;
          // sirf rooms/{id}/audience/{uid}
          if (!roomRef || !roomRef.parent || roomRef.parent.id !== "rooms") return;
          const roomId = roomRef.id;
          const uid = c.doc.id;
          if (c.type === "removed") {
            idx.remove(uid, roomId);
            return;
          }
          const d = c.doc.data() || {};
          // createTime = server ka time (phone ki galat ghadi se farak nahi)
          const t = ms(c.doc.createTime) || ms(d.joinedAt) || ms(d.lastSeen);
          idx.set(uid, roomId, t, ms(d.lastSeen));
          touched.add(uid);
        });
        touched.forEach(enforce);
        if (first) {
          first = false;
          console.log("SINGLE LIVE guard ready, users in live:", idx.byUser.size);
          setTimeout(sweep, 10 * 1000);
        }
      },
      (err) => {
        console.error("SINGLE LIVE listener error:", err && (err.code || err.message));
        first = true;
        idx.byUser.clear();
        setTimeout(subscribe, 15 * 1000);
      }
    );
  }

  subscribe();
  setInterval(sweep, SWEEP_MS).unref();
}

module.exports = register;
module.exports.AudienceIndex = AudienceIndex;
